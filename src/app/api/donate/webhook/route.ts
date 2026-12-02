import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { getClientIp } from '@/lib/clientIp';
import { checkRateLimit } from '@/lib/memoryRateLimit';
import { consumeAttempt, resetAttempts } from '@/lib/rateLimit';
import { logApiError, sendTelegramMessage } from '@/lib/telegramLogger';
import {
  MIN_WEBHOOK_SECRET_LENGTH,
  formatDonateTelegramMessage,
  parseBidvNotification,
  parseWebhookBody,
  verifyDonateWebhookSecret,
} from '@/lib/donateWebhook';
import { Donation } from '@/models/Donation';
import { DonationInvoice } from '@/models/DonationInvoice';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;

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

    // Đếm lượt nguyên tử trước khi so khớp secret để chống brute-force song song
    const authKey = `donate-webhook-auth:${ip}`;
    const attempt = await consumeAttempt(authKey, { max: 10, lockMs: 15 * 60 * 1000 });
    if (!attempt.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Tạm khóa xác thực do sai khóa nhiều lần.' },
        { status: 429 }
      );
    }

    const auth = verifyDonateWebhookSecret(request.headers, envSecret);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }
    await resetAttempts(authKey);

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: 'Payload quá lớn' }, { status: 413 });
    }

    const payload = parseWebhookBody(rawBody, request.headers.get('content-type'));
    if (!payload) {
      return NextResponse.json({ ok: false, error: 'Payload không hợp lệ' }, { status: 400 });
    }

    const parsedNotification = parseBidvNotification(payload);
    if (parsedNotification.kind === 'ignored') {
      return NextResponse.json({
        ok: true,
        success: true,
        ignored: true,
        reason: parsedNotification.reason,
      });
    }

    let createdDonation;
    try {
      createdDonation = await Donation.create({
        dedupeHash: parsedNotification.dedupeHash,
        amount: parsedNotification.amount,
        note: parsedNotification.note,
        description: parsedNotification.description,
        matchedKeyword: parsedNotification.matchedKeyword,
        gateway: parsedNotification.gateway,
        accountNumber: parsedNotification.accountNumber,
        source: parsedNotification.source,
        transactionTimeText: parsedNotification.transactionTimeText,
        receivedAt: new Date(),
      });
    } catch (err) {
      const code = (err as { code?: number }).code;
      if (code === 11000) {
        return NextResponse.json({ ok: true, success: true, duplicate: true });
      }
      throw err;
    }

    let matchedInvoice = null as {
      code: string;
      donorName: string;
      donorMessage: string;
    } | null;

    if (parsedNotification.invoiceCode) {
      const updated = await DonationInvoice.findOneAndUpdate(
        { code: parsedNotification.invoiceCode, status: 'pending' },
        {
          $set: {
            status: 'paid',
            paidAmount: parsedNotification.amount,
            paidAt: new Date(),
            donationId: createdDonation._id,
          },
        },
        { new: true }
      )
        .select('code donorName donorMessage')
        .lean();

      matchedInvoice =
        updated ||
        (await DonationInvoice.findOne({ code: parsedNotification.invoiceCode })
          .select('code donorName donorMessage')
          .lean());

      if (matchedInvoice) {
        await Donation.updateOne(
          { _id: createdDonation._id },
          {
            $set: {
              invoiceCode: matchedInvoice.code,
              donorName: matchedInvoice.donorName,
              donorMessage: matchedInvoice.donorMessage,
            },
          }
        ).catch(() => {});
      }
    }

    const telegramText = formatDonateTelegramMessage({
      ...parsedNotification,
      invoiceCode: matchedInvoice?.code ?? parsedNotification.invoiceCode,
      donorName: matchedInvoice?.donorName,
      donorMessage: matchedInvoice?.donorMessage,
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
      matchedKeyword: parsedNotification.matchedKeyword,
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
