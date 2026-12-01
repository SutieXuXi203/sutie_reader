export const STATUS_TAGS = ['ongoing', 'complete'] as const;

export type PostTranslationStatus = (typeof STATUS_TAGS)[number];

export interface PostStatusBadgeInfo {
  status: PostTranslationStatus;
  label: 'Đang dịch' | 'Hoàn thành';
  tag: PostTranslationStatus;
}

export interface ThumbnailLeftBadge {
  kind: 'partial' | PostTranslationStatus;
  label: string;
  title: string;
}

export interface ThumbnailBadgePostLike {
  tags?: readonly string[] | null;
  accessibleChapterLabel?: string;
  isPartialAccess?: boolean;
}

const normalizeTagKey = (tag: string): string => tag.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Suy ra trạng thái dịch của bộ truyện từ danh sách tag (`ongoing` -> Đang dịch, `complete` -> Hoàn thành).
 * Nếu cả hai cùng tồn tại, `complete` được ưu tiên.
 */
export function getPostTranslationStatus(
  tags?: readonly string[] | null
): PostStatusBadgeInfo | null {
  if (!Array.isArray(tags) || tags.length === 0) return null;

  let hasOngoing = false;
  for (const rawTag of tags) {
    if (typeof rawTag !== 'string') continue;
    const normalized = normalizeTagKey(rawTag);
    if (normalized === 'complete') {
      return {
        status: 'complete',
        label: 'Hoàn thành',
        tag: 'complete',
      };
    }
    if (normalized === 'ongoing') {
      hasOngoing = true;
    }
  }

  if (hasOngoing) {
    return {
      status: 'ongoing',
      label: 'Đang dịch',
      tag: 'ongoing',
    };
  }

  return null;
}

/**
 * Xác định nội dung badge góc trên bên trái ảnh bìa trên thẻ truyện (`PostCard`).
 * - Khách chỉ được cấp quyền theo từng chương (`isPartialAccess`): giữ nguyên nhãn phạm vi chương (`Chương 2`, `Chương 2, 4`).
 * - Khi gắn tag `Ongoing` / `Complete`: hiển thị badge `Đang dịch` / `Hoàn thành`.
 * - Bình thường (chưa gắn `Ongoing` / `Complete`): không hiển thị badge trên ảnh bìa.
 */
export function resolveThumbnailLeftBadge(
  post: ThumbnailBadgePostLike
): ThumbnailLeftBadge | null {
  if (post.isPartialAccess && post.accessibleChapterLabel) {
    return {
      kind: 'partial',
      label: post.accessibleChapterLabel,
      title: `Bạn được cấp quyền: ${post.accessibleChapterLabel}`,
    };
  }

  const statusInfo = getPostTranslationStatus(post.tags);
  if (statusInfo) {
    return {
      kind: statusInfo.status,
      label: statusInfo.label,
      title: `Trạng thái: ${statusInfo.label}`,
    };
  }

  return null;
}

/**
 * Bảo đảm hai tag trạng thái `ongoing` và `complete` luôn sẵn có trong danh sách gợi ý chọn tag.
 */
export function mergeStatusTags(availableTags?: readonly string[] | null): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushTag = (raw: string) => {
    const normalized = normalizeTagKey(raw);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    result.push(normalized);
  };

  if (Array.isArray(availableTags)) {
    for (const tag of availableTags) {
      if (typeof tag === 'string') pushTag(tag);
    }
  }

  for (const statusTag of STATUS_TAGS) {
    pushTag(statusTag);
  }

  return result;
}
