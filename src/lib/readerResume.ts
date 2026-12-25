export interface ReaderBookmark {
  chapterIndex?: number;
  currentPage: number;
  totalPages: number;
}

export interface ResumeChapter {
  isLocked?: boolean;
  imageCount?: number;
  images?: unknown[];
  imagesLoaded?: boolean;
}

export interface ResumeTarget {
  chapterIndex: number;
  page: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export const getChapterPageCount = (chapter: ResumeChapter | undefined): number =>
  !chapter ? 0 : chapter.imagesLoaded === false ? chapter.imageCount ?? 0 : chapter.images?.length ?? 0;

/**
 * Đổi bookmark đã lưu thành vị trí đọc hợp lệ trong danh sách chương hiện tại.
 * Dùng chung cho SSR (chọn chương cần gửi kèm ảnh) và client (chọn trang cần tải trước) để hai phía luôn khớp nhau.
 * Trả `null` khi không có bookmark hoặc chương đã lưu đang bị khóa với người đọc.
 */
export function resolveResumeTarget(
  bookmark: ReaderBookmark | null | undefined,
  chapters: ResumeChapter[]
): ResumeTarget | null {
  if (!bookmark || chapters.length === 0) return null;
  const chapterIndex = clamp(bookmark.chapterIndex ?? 0, 0, chapters.length - 1);
  const chapter = chapters[chapterIndex];
  if (!chapter || chapter.isLocked) return null;
  const maxPage = Math.max(getChapterPageCount(chapter) - 1, 0);
  return { chapterIndex, page: clamp(bookmark.currentPage ?? 0, 0, maxPage) };
}
