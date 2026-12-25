import { connectDB } from '@/lib/db';
import { signImageUrls } from '@/lib/image-signing';
import { pickAccessibleCoverImage, type ImageOwnerPost } from '@/lib/imageAccess';
import { canViewPost, type PostContext } from '@/lib/permissions';
import type { AuthUser } from '@/lib/server-auth';
import { Bookmark } from '@/models/Bookmark';
import { Post } from '@/models/Post';

type BookmarkLean = {
  _id: unknown;
  postId: { toString: () => string } | string;
  chapterIndex?: number;
  currentPage: number;
  totalPages: number;
  updatedAt: unknown;
};

type PostLean = {
  _id: { toString: () => string } | string;
  title?: string;
  coverImage?: string;
  author?: string;
  translator?: string;
  tags?: string[];
  accessType?: 'restricted' | 'public';
  sharedWith?: Array<{ email: string; userId?: string }>;
  chapters?: Array<{
    chapterNumber?: number;
    accessType?: 'inherit' | 'restricted' | 'public';
    sharedWith?: Array<{ email?: string; userId?: string }>;
    coverImage?: string | null;
  }>;
};

export interface ReadingBookmark {
  _id: string;
  postId: string;
  chapterIndex: number;
  currentPage: number;
  totalPages: number;
  updatedAt: string;
  post: {
    _id: string;
    title: string;
    images: string[];
    author: string;
    translator?: string;
    tags?: string[];
  };
}

/**
 * Danh sách "Đang đọc dở" của một tài khoản, dùng chung cho SSR trang chủ và `GET /api/bookmarks`.
 * Quyền xem truyện và quyền xem ảnh bìa được kiểm tra lại trên từng truyện ở mỗi lần gọi.
 */
export async function getReadingBookmarks(user: AuthUser): Promise<ReadingBookmark[]> {
  await connectDB();
  const bookmarks = (await Bookmark.find({ userId: user.id })
    .sort({ updatedAt: -1 })
    .lean()) as BookmarkLean[];
  if (bookmarks.length === 0) return [];

  const posts = (await Post.aggregate([
    { $match: { _id: { $in: bookmarks.map((b) => b.postId) } } },
    {
      $project: {
        title: 1,
        author: 1,
        translator: 1,
        tags: 1,
        accessType: 1,
        sharedWith: 1,
        // Chỉ giữ trường kiểm tra quyền và ảnh đầu mỗi chương để chọn bìa hợp lệ (KHÔNG tải toàn bộ ảnh)
        chapters: {
          $map: {
            input: { $ifNull: ['$chapters', []] },
            as: 'c',
            in: {
              chapterNumber: '$$c.chapterNumber',
              accessType: '$$c.accessType',
              sharedWith: '$$c.sharedWith',
              coverImage: { $arrayElemAt: ['$$c.images', 0] },
            },
          },
        },
        coverImage: { $arrayElemAt: ['$images', 0] },
      },
    },
  ])) as PostLean[];
  const postMap = new Map(posts.map((p) => [p._id.toString(), p]));

  return bookmarks.flatMap((b): ReadingBookmark[] => {
    const post = postMap.get(b.postId.toString());
    if (!post || !canViewPost(user, post as PostContext).allowed) return [];
    const coverImage = pickAccessibleCoverImage(post as unknown as ImageOwnerPost, user);
    return [
      {
        _id: String(b._id),
        postId: b.postId.toString(),
        chapterIndex: b.chapterIndex ?? 0,
        currentPage: b.currentPage,
        totalPages: b.totalPages,
        updatedAt: b.updatedAt instanceof Date ? b.updatedAt.toISOString() : String(b.updatedAt ?? ''),
        post: {
          _id: String(post._id),
          title: post.title ?? '',
          images: signImageUrls(coverImage ? [coverImage] : [], user.id, String(post._id)),
          author: post.author ?? '',
          translator: post.translator || '',
          tags: post.tags,
        },
      },
    ];
  });
}

/** Vị trí đọc đã lưu của một tài khoản trong một truyện. Nơi gọi phải tự kiểm tra quyền xem truyện trước. */
export async function getPostBookmark(userId: string, postId: string) {
  await connectDB();
  const bookmark = await Bookmark.findOne({ userId, postId }).lean();
  if (!bookmark) return null;
  return {
    _id: String(bookmark._id),
    postId: String(bookmark.postId),
    chapterIndex: typeof bookmark.chapterIndex === 'number' ? bookmark.chapterIndex : 0,
    currentPage: bookmark.currentPage,
    totalPages: bookmark.totalPages,
  };
}
