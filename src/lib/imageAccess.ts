import { extractDriveImageId } from '@/lib/utils';
import {
  canViewChapter,
  canViewPost,
  type AuthUserContext,
  type ChapterContext,
  type PostContext,
} from '@/lib/permissions';

export interface ImageChapter extends ChapterContext {
  images?: unknown;
}

export interface ImageOwnerPost extends PostContext {
  images?: unknown;
  chapters?: ImageChapter[];
}

export interface ImageLocation {
  found: boolean;
  chapter: ImageChapter | null;
  isCover: boolean;
}

function toIds(images: unknown): string[] {
  if (!Array.isArray(images)) return [];
  return images
    .filter((img): img is string => typeof img === 'string')
    .map((img) => extractDriveImageId(img))
    .filter((id): id is string => Boolean(id));
}

/** Xác định ảnh `imageId` thuộc chương nào của bài (so khớp chính xác theo file id, không so chuỗi con). */
export function locateImageInPost(post: ImageOwnerPost, imageId: string): ImageLocation {
  const chapters = Array.isArray(post.chapters) ? post.chapters : [];
  const chapter = chapters.find((ch) => toIds(ch.images).includes(imageId)) ?? null;
  const topLevelIds = toIds(post.images);

  const coverId = topLevelIds[0] ?? toIds(chapters[0]?.images)[0];

  return {
    found: Boolean(chapter) || topLevelIds.includes(imageId),
    chapter,
    isCover: coverId === imageId,
  };
}

/**
 * Kiểm tra quyền nhận ảnh thumbnail không xáo trộn (`?thumb=1` / `?type=thumb`).
 * - Chỉ ảnh bìa thật sự của truyện (`location.isCover`) mới được phục vụ dưới dạng thumbnail không xáo trộn.
 * - Phải có quyền xem truyện (`canViewPost`).
 * - Nếu ảnh bìa thuộc một chương (`location.chapter !== null`, kể cả khi bìa rơi về `chapters[0].images[0]`),
 *   bắt buộc phải có quyền xem đúng chương đó (`canViewChapter`) để tránh lộ ảnh đầu chương bị khóa.
 */
export function authorizeThumbnailImage(
  user: AuthUserContext,
  post: ImageOwnerPost | null,
  imageId: string
): boolean {
  if (!post) return false;
  if (user.role === 'admin') return true;

  const location = locateImageInPost(post, imageId);
  if (!location.found || !location.isCover) return false;

  if (!canViewPost(user, post).allowed) return false;

  if (location.chapter) {
    return canViewChapter(user, post, location.chapter).allowed;
  }

  return true;
}

/**
 * Quyết định tài khoản non-admin (`guest` hoặc `user`) có được xem ảnh hay không.
 * - Ảnh bắt buộc phải thuộc bài đã chọn (không tin `pid` từ client): nếu không tìm thấy thì từ chối.
 * - Khi xin thumbnail (`thumb: true`): ủy quyền cho `authorizeThumbnailImage` (chỉ cho phép ảnh bìa hợp lệ).
 * - Khi đọc ảnh thường: kiểm quyền theo chương nếu ảnh thuộc chương (`canViewChapter` chặn chương `restricted` với cả `user`),
 *   ngược lại kiểm quyền xem bài (`canViewPost`).
 */
export function authorizeGuestImage(
  user: AuthUserContext,
  post: ImageOwnerPost | null,
  imageId: string,
  { thumb }: { thumb: boolean }
): boolean {
  if (!post) return false;

  if (thumb) {
    return authorizeThumbnailImage(user, post, imageId);
  }

  const location = locateImageInPost(post, imageId);
  if (!location.found) return false;

  if (location.chapter) {
    return canViewChapter(user, post, location.chapter).allowed;
  }

  return canViewPost(user, post).allowed;
}

/** Alias ngữ nghĩa rõ ràng cho mọi tài khoản không phải admin (`guest` và `user`). */
export const authorizeReaderImage = authorizeGuestImage;
