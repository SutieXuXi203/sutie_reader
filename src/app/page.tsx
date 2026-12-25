import HomeClient from './HomeClient';
import { connectDB } from '@/lib/db';
import { Tag } from '@/models/Tag';
import { getCurrentUser, type AuthUser } from '@/lib/server-auth';
import { getApiCache, setApiCache } from '@/lib/api-cache';
import { getReadingBookmarks, type ReadingBookmark } from '@/lib/bookmarks';
import { getSharedPostsList, type CatalogPostItem } from '@/lib/postsCatalog';
import { signImageUrls } from '@/lib/image-signing';
import { pickAccessibleCoverImage, type ImageOwnerPost } from '@/lib/imageAccess';
import { filterPostsForUser, getAccessibleChapterInfo, type PostContext } from '@/lib/permissions';

export const maxDuration = 60;

const TAGS_LIST_CACHE_KEY = 'tags:list';
const TAGS_LIST_CACHE_TTL_MS = 60_000;

type InitialPost = {
  _id: string;
  title: string;
  description: string;
  tags: string[];
  author: string;
  translator?: string;
  accessType?: 'restricted' | 'public';
  createdAt: string;
  updatedAt: string;
  chapterCount: number;
  images: string[];
  accessibleChapterNumbers?: number[];
  accessibleChapterLabel?: string;
  isPartialAccess?: boolean;
};

type InitialTag = {
  _id: string;
  name: string;
};

type TagLean = {
  _id: string | { toString: () => string };
  name?: string;
};

function serializeDate(value: Date | string | undefined): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : '';
}

async function getCachedTags(): Promise<TagLean[]> {
  const cachedTags = await getApiCache<TagLean[]>(TAGS_LIST_CACHE_KEY);
  if (cachedTags) return cachedTags;

  await connectDB();
  const tags = await Tag.find({}).sort({ name: 1 }).lean<TagLean[]>();
  await setApiCache(TAGS_LIST_CACHE_KEY, tags, TAGS_LIST_CACHE_TTL_MS);
  return tags;
}

/**
 * "Đang đọc dở" được render ngay từ server để không đẩy danh sách truyện xuống sau khi trang đã hiện (CLS).
 * Lỗi truy vấn trả `undefined`: client tự gọi lại `GET /api/bookmarks`, trang chủ vẫn mở bình thường.
 */
async function getInitialBookmarks(user: AuthUser | null): Promise<ReadingBookmark[] | undefined> {
  if (!user) return undefined;
  try {
    return await getReadingBookmarks(user);
  } catch (error) {
    console.error('Error loading initial bookmarks:', error);
    return undefined;
  }
}

async function getInitialCatalog(user: AuthUser | null): Promise<{
  initialPosts: InitialPost[];
  initialTags: InitialTag[];
}> {
  const [{ posts }, tags] = await Promise.all([getSharedPostsList(), getCachedTags()]);

  const visiblePosts = filterPostsForUser(posts as unknown as PostContext[], user) as unknown as CatalogPostItem[];

  return {
    initialPosts: visiblePosts.map((post) => {
      const postId = post._id;
      const coverImage = pickAccessibleCoverImage(post as unknown as ImageOwnerPost, user);

      const chapterInfo = getAccessibleChapterInfo(post as unknown as PostContext, user);
      const rawImages = coverImage ? [coverImage] : [];
      const safeImages = user
        ? signImageUrls(rawImages, user.id, postId)
        : rawImages.length > 0
          ? [`/api/og-image/${postId}`]
          : [];

      return {
        _id: postId,
        title: post.title || '',
        description: post.description || '',
        tags: post.tags || [],
        author: post.author || 'Không rõ tác giả',
        translator: post.translator || '',
        accessType: post.accessType || 'restricted',
        createdAt: serializeDate(post.createdAt),
        updatedAt: serializeDate(post.updatedAt),
        chapterCount: post.chapterCount || 0,
        images: safeImages,
        accessibleChapterNumbers: chapterInfo.accessibleChapterNumbers,
        accessibleChapterLabel: chapterInfo.accessibleChapterLabel,
        isPartialAccess: chapterInfo.isPartialAccess,
      };
    }),
    initialTags: tags
      .filter((tag) => typeof tag.name === 'string' && tag.name.trim())
      .map((tag) => ({
        _id: String(tag._id),
        name: tag.name || '',
      })),
  };
}

export default async function HomePage() {
  const user = await getCurrentUser();
  const [catalog, initialBookmarks] = await Promise.all([getInitialCatalog(user), getInitialBookmarks(user)]);

  return <HomeClient {...catalog} initialBookmarks={initialBookmarks} />;
}
