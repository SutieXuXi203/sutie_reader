import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { isAdmin } from '@/lib/auth';
import { logApiError } from '@/lib/telegramLogger';
import { Donation } from '@/models/Donation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    if (!(await isAdmin(request))) {
      return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
    }

    const requestedLimit = Number(request.nextUrl.searchParams.get('limit') ?? '50');
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.floor(requestedLimit), 1), 500)
      : 50;

    await connectDB();

    const [donations, stats] = await Promise.all([
      Donation.find()
        .select('-dedupeHash')
        .sort({ receivedAt: -1, createdAt: -1 })
        .limit(limit)
        .lean(),
      Donation.aggregate<{
        totalCount: number;
        totalAmount: number;
        donateCount: number;
        donateAmount: number;
      }>([
        {
          $group: {
            _id: null,
            totalCount: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
            donateCount: {
              $sum: { $cond: [{ $eq: ['$matchedKeyword', true] }, 1, 0] },
            },
            donateAmount: {
              $sum: { $cond: [{ $eq: ['$matchedKeyword', true] }, '$amount', 0] },
            },
          },
        },
      ]),
    ]);

    const summary = stats[0] || {
      totalCount: 0,
      totalAmount: 0,
      donateCount: 0,
      donateAmount: 0,
    };

    return NextResponse.json({
      donations,
      summary: {
        totalCount: summary.totalCount,
        totalAmount: summary.totalAmount,
        donateCount: summary.donateCount,
        donateAmount: summary.donateAmount,
      },
    });
  } catch (error) {
    console.error('Lỗi lấy danh sách donate:', error);
    void logApiError({
      module: '[GET] /api/admin/donations',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json(
      { error: 'Không thể lấy dữ liệu donate' },
      { status: 500 }
    );
  }
}
