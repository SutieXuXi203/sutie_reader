import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { getClientIp } from '@/lib/clientIp';
import { checkRateLimit } from '@/lib/memoryRateLimit';
import { consumeAttempt, resetAttempts } from '@/lib/rateLimit';
import { logApiError, sendTelegramMessage } from '@/lib/telegramLogger';
import {
  MIN_WEBHOOK_SECRET_LENGTH,
  formatDonateTelegramMessage,
  isDonationKeywordMatched,
  parseSepayWebhook,
  parseWebhookBody,
  verifySepaySignature,
} from '@/lib/donateWebhook';
import { Donation } from '@/models/Donation';
import { DonationInvoice } from '@/models/DonationInvoice';
import type { Types } from 'mongoose';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;

type SettledInvoice = { code: string; donorName: string; donorMessage: string; amount: number };

/**
 * Đối soát hóa đơn với một giao dịch tiền vào (idempotent):
 * - Chỉ chuyển pending → paid khi số tiền nhận ĐỦ (hoặc hóa đơn tự nhập amount = 0).
 *   Điều kiện nằm trong filter của findOneAndUpdate nên nhiều callback song song chỉ 1 lần thắng.
 * - Hóa đơn đã paid / chuyển thiếu: không thay đổi hóa đơn.
 * - Gắn thông tin người ủng hộ vào Donation khi mã hóa đơn tồn tại thật.
 */
async function settleInvoice(
  invoiceCode: string,
  donationId: Types.ObjectId,
  amount: number
): Promise<{ invoice: SettledInvoice | null; underpaid: boolean }> {
  const updated = await DonationInvoice.findOneAndUpdate(
    {
      code: invoiceCode,
      status: 'pending',
      $or: [{ amount: { $lte: 0 } }, { amount: { $lte: amount } }],
    },
    {
      $set: {
        status: 'paid',
        paidAmount: amount,
        paidAt: new Date(),
        donationId,
      },
      // Hóa đơn đã thanh toán là lịch sử: bỏ hạn TTL để không bị tự xóa
      $unset: { expiresAt: 1 },
    },
    { returnDocument: 'after' }
  )
    .select('code donorName donorMessage amount')
    .lean<SettledInvoice | null>();

  const invoice =
    updated ||
    (await DonationInvoice.findOne({ code: invoiceCode })
      .select('code donorName donorMessage amount status')
      .lean<(SettledInvoice & { status: string }) | null>());

  if (!invoice) return { invoice: null, underpaid: false };

  const underpaid =
    !updated && (invoice as { status?: string }).status === 'pending' && invoice.amount > amount;

  await Donation.updateOne(
    { _id: donationId },
    {
      $set: {
        invoiceCode: invoice.code,
        donorName: invoice.donorName,
        donorMessage: invoice.donorMessage,
        matchedKeyword: true,
      },
    }
  ).catch(() => {});

  return { invoice, underpaid };
}

export async function POST(request: NextRequest) {
  try {
    const envSecret = process.env.DONATE_WEBHOOK_SECRET?.trim() || '';
    if (envSecret.length < MIN_WEBHOOK_SECRET_LENGTH) {
      return NextResponse.json(
        { ok: false, error: 'Webhook chưa được cấu hình' },
        { status: 503 }
      );
    }

    const ip = getClientIp(request.headers);
    const rate = await checkRateLimit(`donate-webhook:${ip}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Quá nhiều yêu cầu, vui lòng thử lại sau.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      );
    }

    await connectDB();

    const declaredLength = Number(request.headers.get('content-length') || '0');
    if (declaredLength > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: 'Payload quá lớn' }, { status: 413 });
    }
    // Giữ nguyên byte gốc: chữ ký SePay được tính trên raw body
    const rawBuffer = Buffer.from(await request.arrayBuffer());
    if (rawBuffer.byteLength > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: 'Payload quá lớn' }, { status: 413 });
    }

    // Đếm lượt nguyên tử trước khi kiểm tra chữ ký để chống dò/brute-force song song
    const authKey = `donate-webhook-auth:${ip}`;
    const attempt = await consumeAttempt(authKey, { max: 10, lockMs: 15 * 60 * 1000 });
    if (!attempt.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Tạm khóa xác thực do sai chữ ký nhiều lần.' },
        { status: 429 }
      );
    }

    const auth = verifySepaySignature(request.headers, rawBuffer, envSecret);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }
    await resetAttempts(authKey);

    const rawBody = rawBuffer.toString('utf8');
    const payload = parseWebhookBody(rawBody);
    if (!payload) {
      return NextResponse.json({ ok: false, error: 'Payload không hợp lệ' }, { status: 400 });
    }

    const parsedNotification = parseSepayWebhook(payload);
    if (parsedNotification.kind === 'ignored') {
      return NextResponse.json({
        ok: true,
        success: true,
        ignored: true,
        reason: parsedNotification.reason,
      });
    }

    // Mã STxxxxxx chỉ được tính là donate khi khớp hóa đơn thật (xem settleInvoice)
    const keywordMatched = isDonationKeywordMatched(
      parsedNotification.note || parsedNotification.description
    );

    let createdDonation;
    try {
      createdDonation = await Donation.create({
        dedupeHash: parsedNotification.dedupeHash,
        amount: parsedNotification.amount,
        note: parsedNotification.note,
        description: parsedNotification.description,
        matchedKeyword: keywordMatched,
        gateway: parsedNotification.gateway,
        accountNumber: parsedNotification.accountNumber,
        source: parsedNotification.source,
        transactionTimeText: parsedNotification.transactionTimeText,
        receivedAt: new Date(),
      });
    } catch (err) {
      const code = (err as { code?: number }).code;
      if (code === 11000) {
        // Callback gửi lại (retry/replay): không ghi trùng, không gửi Telegram lại.
        // Nhưng nếu lần trước chết giữa chừng (đã ghi Donation, chưa đối soát hóa đơn) thì đối soát tiếp
        // bằng dữ liệu ĐÃ LƯU (số tiền gốc), không dùng số tiền trong request lặp lại.
        if (parsedNotification.invoiceCode) {
          const existing = await Donation.findOne({ dedupeHash: parsedNotification.dedupeHash })
            .select('_id amount invoiceCode')
            .lean();
          if (existing && !existing.invoiceCode) {
            await settleInvoice(parsedNotification.invoiceCode, existing._id, existing.amount);
          }
        }
        return NextResponse.json({ ok: true, success: true, duplicate: true });
      }
      throw err;
    }

    const settlement = parsedNotification.invoiceCode
      ? await settleInvoice(
          parsedNotification.invoiceCode,
          createdDonation._id,
          parsedNotification.amount
        )
      : null;
    const matchedInvoice = settlement?.invoice ?? null;

    const telegramText = formatDonateTelegramMessage({
      ...parsedNotification,
      matchedKeyword: keywordMatched || Boolean(matchedInvoice),
      invoiceCode: matchedInvoice?.code ?? parsedNotification.invoiceCode,
      donorName: matchedInvoice?.donorName,
      donorMessage: matchedInvoice?.donorMessage,
      underpaidInvoiceAmount: settlement?.underpaid ? matchedInvoice?.amount : undefined,
    });
    const tgResult = await sendTelegramMessage(telegramText);
    if (tgResult.success) {
      await Donation.updateOne(
        { _id: createdDonation._id },
        { $set: { telegramSent: true } }
      ).catch(() => {});
    } else if (tgResult.error && tgResult.error !== 'Telegram credentials missing') {
      console.warn('[DONATE WEBHOOK] Không gửi được thông báo Telegram:', tgResult.error);
    }

    return NextResponse.json({
      ok: true,
      success: true,
      id: createdDonation._id.toString(),
      amount: parsedNotification.amount,
      matchedKeyword: keywordMatched || Boolean(matchedInvoice),
      invoiceStatus: settlement ? (settlement.underpaid ? 'underpaid' : settlement.invoice ? 'paid' : 'not_found') : undefined,
      telegramSent: tgResult.success,
    });
  } catch (error) {
    console.error('Lỗi xử lý /api/donate/webhook:', error);
    void logApiError({
      module: '[POST] /api/donate/webhook',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json(
      { ok: false, error: 'Đã xảy ra lỗi hệ thống' },
      { status: 500 }
    );
  }
}
