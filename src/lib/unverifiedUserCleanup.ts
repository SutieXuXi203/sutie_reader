import { archiveAndDeleteExpiredUnverifiedUser } from '@/lib/archiveDeletedAccount';
import { type AutoDeletionTrigger } from '@/models/DeletedAccount';
import { type IUser, User } from '@/models/User';
import { logApiAction } from '@/lib/telegramLogger';

const UNVERIFIED_USER_TTL_MS = 24 * 60 * 60 * 1000;

interface HandleExpiredResult {
  deleted: boolean;
  expiryBackfilled: boolean;
}

function getEffectiveVerificationExpiry(
  user: Pick<IUser, 'verificationExpiresAt' | 'createdAt'>
): Date {
  if (user.verificationExpiresAt instanceof Date) {
    return user.verificationExpiresAt;
  }

  return new Date(user.createdAt.getTime() + UNVERIFIED_USER_TTL_MS);
}

export async function handleExpiredUnverifiedUser(
  user: IUser,
  trigger: AutoDeletionTrigger
): Promise<HandleExpiredResult> {
  if (user.isVerified || user.role === 'admin') {
    return { deleted: false, expiryBackfilled: false };
  }

  const effectiveVerificationExpiry = getEffectiveVerificationExpiry(user);
  const shouldBackfillExpiry = !user.verificationExpiresAt;

  if (effectiveVerificationExpiry.getTime() <= Date.now()) {
    if (shouldBackfillExpiry) {
      user.verificationExpiresAt = effectiveVerificationExpiry;
    }

    await archiveAndDeleteExpiredUnverifiedUser(user, trigger);
    return { deleted: true, expiryBackfilled: false };
  }

  if (shouldBackfillExpiry) {
    user.verificationExpiresAt = effectiveVerificationExpiry;
    await user.save();
    return { deleted: false, expiryBackfilled: true };
  }

  return { deleted: false, expiryBackfilled: false };
}

export async function cleanupExpiredUnverifiedUsers(
  trigger: AutoDeletionTrigger = 'system'
): Promise<{ deletedCount: number; backfilledCount: number }> {
  // Chỉ lấy tài khoản đã hết hạn hoặc chưa có hạn (cần backfill), loại trừ admin; duyệt bằng cursor để không nạp toàn bộ vào RAM
  const unverifiedUsers = User.find({
    isVerified: false,
    role: { $ne: 'admin' },
    $or: [{ verificationExpiresAt: { $lte: new Date() } }, { verificationExpiresAt: { $exists: false } }],
  }).cursor();
  let deletedCount = 0;
  let backfilledCount = 0;

  for await (const user of unverifiedUsers) {
    const result = await handleExpiredUnverifiedUser(user, trigger);

    if (result.deleted) {
      deletedCount += 1;
    } else if (result.expiryBackfilled) {
      backfilledCount += 1;
    }
  }

  if (deletedCount > 0) {
    void logApiAction({
      module: 'Dọn dẹp hệ thống (Cleanup)',
      action: `Dọn dẹp tự động ${deletedCount} tài khoản chưa xác thực quá hạn`,
      details: {
        'Kích hoạt bởi': trigger,
        'Số tài khoản đã xóa': deletedCount,
      },
      level: 'info',
    });
  }

  return { deletedCount, backfilledCount };
}
