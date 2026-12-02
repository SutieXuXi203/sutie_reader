import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { getClientIp } from '@/lib/clientIp';
import { checkRateLimit } from '@/lib/memoryRateLimit';
import { logApiError } from '@/lib/telegramLogger';
import {
  buildInvoiceTransferContent,
  createDonationInvoiceSchema,
  generateInvoiceCode,
  generateInvoiceToken,
  hashInvoiceToken,
} from '@/lib/donateInvoice';
import { DONATION_INVOICE_TTL_MS, DonationInvoice } from '@/models/DonationInvoice';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 4 * 1024;

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request.headers);
    const rate = await checkRateLimit(`donate-invoice:${ip}`, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Bạn thao tác hơi nhanh, vui lòng thử lại sau ít giây.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      );
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Dữ liệu quá lớn' }, { status: 413 });
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }

    const parsed = createDonationInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Thông tin hóa đơn không hợp lệ';
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const user = await getAuthUser(request);
    const donorName =
      parsed.data.donorName || user?.name?.trim() || 'Độc giả ẩn danh';
    const donorMessage = parsed.data.donorMessage;
    const amount = parsed.data.amount;
    const token = generateInvoiceToken();
    const accessTokenHash = hashInvoiceToken(token);

    await connectDB();

    let createdInvoice = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = generateInvoiceCode();
      const transferContent = buildInvoiceTransferContent(code);
      try {
        createdInvoice = await DonationInvoice.create({
          code,
          accessTokenHash,
          donorName,
          donorMessage,
          userId: user?.id || '',
          amount,
          transferContent,
          status: 'pending',
          expiresAt: new Date(Date.now() + DONATION_INVOICE_TTL_MS),
        });
        break;
      } catch (err) {
        const mongoCode = (err as { code?: number }).code;
        if (mongoCode === 11000 && attempt < 3) continue;
        throw err;
      }
    }

    if (!createdInvoice) {
      throw new Error('Could not generate unique donation invoice code');
    }

    return NextResponse.json(
      {
        code: createdInvoice.code,
        token,
        donorName: createdInvoice.donorName,
        donorMessage: createdInvoice.donorMessage,
        amount: createdInvoice.amount,
        transferContent: createdInvoice.transferContent,
        status: createdInvoice.status,
        createdAt: createdInvoice.createdAt,
        expiresAt: createdInvoice.expiresAt,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Lỗi tạo hóa đơn donate:', error);
    void logApiError({
      module: '[POST] /api/donate/invoices',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json(
      { error: 'Không thể tạo hóa đơn lúc này, vui lòng thử lại sau.' },
      { status: 500 }
    );
  }
}
