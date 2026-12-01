import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { Tag } from '@/models/Tag';
import { getApiCache, setApiCache } from '@/lib/api-cache';
import { signImageUrls } from '@/lib/image-signing';
import type { Post as AdminPost } from '@/app/admin/types';

export const POSTS_CATALOG_CACHE_KEY = 'posts:catalog';
export const TAGS_LIST_CACHE_KEY = 'tags:list';
const TAGS_LIST_CACHE_TTL_MS = 60_000;

export type AdminAggregatePost = {
  _id: string | { toString: () => string };
  title?: string;
  description?: string;
  tags?: string[];
  author?: string;
  translator?: string;
  accessType?: 'restricted' | 'public';
  createdAt?: Date | string;
  coverImage?: string;
  images?: string[];
};

export type AdminTagLean = {
  _id: { toString: () => string } | string;
  name?: string;
};

function serializeDate(value: Date | string | undefined): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : '';
}

export function mapAdminAggregatePosts(
  rawPosts: readonly AdminAggregatePost[],
  userId: string
): AdminPost[] {
  return rawPosts.map((post) => {
    const postId = typeof post._id === 'string' ? post._id : post._id?.toString?.() || '';
    const coverImage =
      typeof post.coverImage === 'string' && post.coverImage.trim()
        ? post.coverImage
        : Array.isArray(post.images) && typeof post.images[0] === 'string'
          ? post.images[0]
          : '';

    return {
      _id: postId,
      title: post.title || '',
      description: post.description || '',
      tags: Array.isArray(post.tags) ? post.tags : [],
      content: '',
      images: coverImage ? signImageUrls([coverImage], userId, postId) : [],
      author: post.author || 'Không rõ tác giả',
      translator: post.translator || '',
      accessType: post.accessType || 'restricted',
      createdAt: serializeDate(post.createdAt),
    };
  });
}

export function mapAdminTags(
  rawTags: readonly AdminTagLean[]
): { _id: string; name: string }[] {
  return rawTags
    .filter((tag) => typeof tag.name === 'string' && tag.name.trim())
    .map((tag) => ({
      _id: typeof tag._id === 'string' ? tag._id : tag._id.toString(),
      name: tag.name || '',
    }));
}

/**
 * Tải dữ liệu ban đầu cho trang quản trị (/admin) trên server.
 * Tái sử dụng cache `posts:catalog` và `tags:list` nếu có, không tải toàn bộ chapters.
 */
export async function getInitialAdminData(userId: string): Promise<{
  initialPosts: AdminPost[];
  initialTags: { _id: string; name: string }[];
}> {
  const [cachedCatalog, cachedTags] = await Promise.all([
    getApiCache<{ posts: AdminAggregatePost[]; tags: AdminTagLean[] }>(POSTS_CATALOG_CACHE_KEY),
    getApiCache<AdminTagLean[]>(TAGS_LIST_CACHE_KEY),
  ]);

  let rawPosts: AdminAggregatePost[];
  let rawTags: AdminTagLean[];

  if (cachedCatalog) {
    rawPosts = cachedCatalog.posts;
    rawTags = cachedTags ?? cachedCatalog.tags;
  } else {
    await connectDB();
    [rawPosts, rawTags] = await Promise.all([
      Post.aggregate<AdminAggregatePost>([
        { $sort: { createdAt: -1 } },
        {
          $project: {
            title: 1,
            description: 1,
            tags: 1,
            author: 1,
            translator: 1,
            accessType: 1,
            createdAt: 1,
            coverImage: {
              $ifNull: [
                { $arrayElemAt: ['$images', 0] },
                { $arrayElemAt: [{ $arrayElemAt: ['$chapters.images', 0] }, 0] },
              ],
            },
          },
        },
      ]),
      cachedTags
        ? Promise.resolve(cachedTags)
        : Tag.find({}).sort({ name: 1 }).lean<AdminTagLean[]>(),
    ]);

    if (!cachedTags) {
      await setApiCache(TAGS_LIST_CACHE_KEY, rawTags, TAGS_LIST_CACHE_TTL_MS);
    }
  }

  return {
    initialPosts: mapAdminAggregatePosts(rawPosts, userId),
    initialTags: mapAdminTags(rawTags),
  };
}
