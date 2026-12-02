import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { getClientIp } from '@/lib/clientIp';
import { checkRateLimit } from '@/lib/memoryRateLimit';
import { safeEqual } from '@/lib/password';
import { logApiError } from '@/lib/telegramLogger';
import { hashInvoiceToken } from '@/lib/donateInvoice';
import { DonationInvoice } from '@/models/DonationInvoice';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const ip = getClientIp(request.headers);
    const rate = await checkRateLimit(`donate-invoice-poll:${ip}`, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Quá nhiều yêu cầu kiểm tra' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      );
    }

    const { code } = await params;
    const normalizedCode = (code || '').trim().toUpperCase();
    const token = request.nextUrl.searchParams.get('token')?.trim() || '';

    if (!/^ST[A-Z0-9]{6}$/.test(normalizedCode) || !token) {
      return NextResponse.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 });
    }

    await connectDB();

    const invoice = await DonationInvoice.findOne({ code: normalizedCode })
      .select(
        'code accessTokenHash status amount paidAmount paidAt donorName donorMessage transferContent createdAt expiresAt'
      )
      .lean();

    if (!invoice || !safeEqual(hashInvoiceToken(token), invoice.accessTokenHash)) {
      return NextResponse.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 });
    }

    // TTL của MongoDB có thể trễ tới ~60 giây: coi hóa đơn pending đã quá hạn như đã bị xóa
    if (invoice.status === 'pending' && invoice.expiresAt && invoice.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: 'Không tìm thấy hóa đơn' }, { status: 404 });
    }

    return NextResponse.json(
      {
        code: invoice.code,
        status: invoice.status,
        amount: invoice.amount,
        paidAmount: invoice.paidAmount,
        paidAt: invoice.paidAt,
        donorName: invoice.donorName,
        donorMessage: invoice.donorMessage,
        transferContent: invoice.transferContent,
        createdAt: invoice.createdAt,
        expiresAt: invoice.expiresAt ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Lỗi kiểm tra trạng thái hóa đơn donate:', error);
    void logApiError({
      module: '[GET] /api/donate/invoices/[code]',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json(
      { error: 'Không thể kiểm tra trạng thái hóa đơn' },
      { status: 500 }
    );
  }
}
