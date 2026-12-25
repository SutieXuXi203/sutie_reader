import type { Metadata } from 'next';
import { cache } from 'react';
import { getSiteUrl } from '@/lib/siteUrl';
import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { ObjectId } from 'mongodb';
import { protectedImageUrl, type NormalizedPostChapter } from '@/lib/utils';
import PostDetailClient from './PostDetailClient';
import { notFound } from 'next/navigation';
import { getCurrentUser } from '@/lib/server-auth';
import { canViewChapter, canViewPost, type PostContext } from '@/lib/permissions';
import { getPostBookmark } from '@/lib/bookmarks';
import { resolveResumeTarget } from '@/lib/readerResume';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const SITE_NAME = 'Sutie Reader';

type RawSummaryChapter = {
  _id?: { toString: () => string } | string;
  title?: string;
  chapterNumber?: number;
  content?: string;
  translator?: string;
  accessType?: 'inherit' | 'restricted' | 'public';
  sharedWith?: PostShareLike[];
  imageCount?: number;
};

type PostSummaryDoc = {
  _id?: { toString: () => string } | string;
  title?: string;
  description?: string;
  author?: string;
  translator?: string;
  tags?: string[];
  accessType?: 'restricted' | 'public';
  sharedWith?: PostShareLike[];
  accessedUsers?: PostAccessedLike[];
  content?: string;
  legacyImageCount?: number;
  chapters?: RawSummaryChapter[];
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

/**
 * Dùng chung 1 truy vấn nhẹ qua React.cache() giữa generateMetadata() và PostPage,
 * chỉ lấy `$size` của mảng ảnh từng chương (không kéo hàng trăm URL ảnh của các chương chưa mở).
 */
const getPostSummary = cache(async (id: string): Promise<PostSummaryDoc | null> => {
  if (!ObjectId.isValid(id)) return null;
  await connectDB();
  const rows = await Post.aggregate([
    { $match: { _id: new ObjectId(id) } },
    { $limit: 1 },
    {
      $project: {
        title: 1,
        description: 1,
        author: 1,
        translator: 1,
        tags: 1,
        accessType: 1,
        sharedWith: 1,
        accessedUsers: 1,
        content: 1,
        legacyImageCount: { $size: { $ifNull: ['$images', []] } },
        createdAt: 1,
        updatedAt: 1,
        chapters: {
          $map: {
            input: { $ifNull: ['$chapters', []] },
            as: 'c',
            in: {
              _id: '$$c._id',
              title: '$$c.title',
              chapterNumber: '$$c.chapterNumber',
              content: '$$c.content',
              translator: '$$c.translator',
              accessType: '$$c.accessType',
              sharedWith: '$$c.sharedWith',
              imageCount: { $size: { $ifNull: ['$$c.images', []] } },
            },
          },
        },
      },
    },
  ]);
  return (rows[0] as PostSummaryDoc | undefined) ?? null;
});

/**
 * Vị trí đọc đã lưu của chính người xem. Lỗi truy vấn trả `undefined` để client tự gọi lại `getBookmarkAction`,
 * không làm hỏng trang đọc.
 */
async function loadOwnBookmark(postId: string) {
  try {
    const user = await getCurrentUser();
    if (!user || !ObjectId.isValid(postId)) return undefined;
    return await getPostBookmark(user.id, postId);
  } catch (error) {
    console.error('Error loading reader bookmark:', error);
    return undefined;
  }
}

async function fetchInitialChapterImages(
  postId: string,
  hasStructuredChapters: boolean,
  chapter: { _id?: string; chapterNumber: number }
): Promise<string[]> {
  if (!hasStructuredChapters) {
    const doc = await Post.findById(postId).select('images').lean<{ images?: unknown } | null>();
    return Array.isArray(doc?.images) ? doc.images.filter((v): v is string => typeof v === 'string' && Boolean(v)) : [];
  }

  const chapterObjectId = chapter._id && ObjectId.isValid(chapter._id) ? new ObjectId(chapter._id) : null;
  const rows = await Post.aggregate<{ images?: unknown }>([
    { $match: { _id: new ObjectId(postId) } },
    { $limit: 1 },
    {
      $project: {
        matched: {
          $filter: {
            input: { $ifNull: ['$chapters', []] },
            as: 'c',
            cond: chapterObjectId
              ? { $eq: ['$$c._id', chapterObjectId] }
              : { $eq: ['$$c.chapterNumber', chapter.chapterNumber] },
          },
        },
      },
    },
    {
      $project: {
        images: { $ifNull: [{ $arrayElemAt: ['$matched.images', 0] }, []] },
      },
    },
  ]);
  const raw = rows[0]?.images;
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && Boolean(v)) : [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const post = await getPostSummary(id);

  if (!post) {
    return { title: SITE_NAME };
  }

  // Không lộ tiêu đề/mô tả của truyện hạn chế cho người chưa có quyền xem (thẻ <title>, OG, Twitter)
  const viewer = await getCurrentUser();
  if (!canViewPost(viewer, post as unknown as PostContext).allowed) {
    return { title: SITE_NAME, robots: { index: false, follow: false } };
  }

  const title = post.title || SITE_NAME;
  const description =
    post.description ||
    `Đọc ${title} theo từng chương trên ${SITE_NAME}.`;

  // Dùng route /api/og-image/[postId] — public, không cần auth
  const baseUrl = getSiteUrl();
  const ogImage = `${baseUrl}/api/og-image/${id}`;

  return {
    title: `${title} – ${SITE_NAME}`,
    description,
    openGraph: {
      type: 'article',
      siteName: SITE_NAME,
      title,
      description,
      images: [
        {
          url: ogImage,
          width: 600,
          height: 600,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}


type PostShareLike = {
  email: string;
  userId?: { toString: () => string } | string;
  role?: string;
  addedAt?: Date | string;
};

type PostAccessedLike = {
  userId?: { toString: () => string } | string;
  email: string;
  name?: string;
  avatar?: string;
  role?: string;
  lastAccessedAt?: Date | string;
};

type SummaryChapterNormalized = Omit<NormalizedPostChapter, 'images'> & {
  imageCount: number;
};

function serializePostSummary(post: PostSummaryDoc) {
  const rawChapters = Array.isArray(post.chapters) ? post.chapters : [];
  const hasStructuredChapters = rawChapters.length > 0;

  const chapters: SummaryChapterNormalized[] = hasStructuredChapters
    ? rawChapters
        .map((chapter, index) => {
          const rawNumber =
            typeof chapter.chapterNumber === 'number' && Number.isFinite(chapter.chapterNumber)
              ? Math.floor(chapter.chapterNumber)
              : index + 1;
          const chapterNumber = rawNumber > 0 ? rawNumber : index + 1;
          return {
            ...(chapter._id ? { _id: chapter._id.toString() } : {}),
            title:
              typeof chapter.title === 'string' && chapter.title.trim()
                ? chapter.title.trim()
                : `Chương ${chapterNumber}`,
            chapterNumber,
            content: typeof chapter.content === 'string' ? chapter.content : '',
            translator:
              typeof chapter.translator === 'string' && chapter.translator.trim()
                ? chapter.translator.trim()
                : typeof post.translator === 'string' && post.translator.trim()
                  ? post.translator.trim()
                  : '',
            accessType: chapter.accessType || 'inherit',
            sharedWith: Array.isArray(chapter.sharedWith)
              ? chapter.sharedWith.map((s) => ({
                  email: typeof s?.email === 'string' ? s.email.trim() : '',
                  userId: s?.userId ? String(s.userId) : undefined,
                  role: 'viewer' as const,
                  addedAt: s?.addedAt instanceof Date ? s.addedAt : undefined,
                }))
              : [],
            imageCount: typeof chapter.imageCount === 'number' ? chapter.imageCount : 0,
          };
        })
        .sort((a, b) => a.chapterNumber - b.chapterNumber)
    : [
        {
          title: 'Truyện một chương',
          chapterNumber: 1,
          content: typeof post.content === 'string' ? post.content : '',
          translator: typeof post.translator === 'string' ? post.translator.trim() : '',
          accessType: 'inherit' as const,
          sharedWith: [],
          imageCount: typeof post.legacyImageCount === 'number' ? post.legacyImageCount : 0,
        },
      ];

  const firstChapter = chapters[0];

  return {
    _id: post._id?.toString() || '',
    title: post.title || '',
    description: post.description || '',
    author: post.author || '',
    translator: post.translator || '',
    tags: post.tags || [],
    accessType: post.accessType || 'restricted',
    sharedWith: Array.isArray(post.sharedWith)
      ? post.sharedWith.map((s) => ({
          email: s.email,
          userId: s.userId ? s.userId.toString() : undefined,
          role: s.role || 'viewer',
        }))
      : [],
    accessedUsers: Array.isArray(post.accessedUsers)
      ? post.accessedUsers.map((u) => ({
          userId: u.userId ? u.userId.toString() : undefined,
          email: u.email,
          name: u.name || u.email.split('@')[0],
          avatar: u.avatar || '',
          role: u.role || 'guest',
          lastAccessedAt: u.lastAccessedAt instanceof Date ? u.lastAccessedAt.toISOString() : u.lastAccessedAt,
        }))
      : [],
    hasStructuredChapters,
    chapters,
    chapterCount: chapters.length,
    content: firstChapter?.content || '',
    createdAt: post.createdAt instanceof Date ? post.createdAt.toISOString() : post.createdAt || '',
    updatedAt: post.updatedAt instanceof Date ? post.updatedAt.toISOString() : post.updatedAt || '',
  };
}

export default async function PostPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ chapter?: string }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const requestedChapterNum = resolvedSearchParams?.chapter ? parseInt(resolvedSearchParams.chapter, 10) : undefined;

  const [post, ownBookmark] = await Promise.all([getPostSummary(id), loadOwnBookmark(id)]);
  if (!post) {
    return notFound();
  }

  const serialized = serializePostSummary(post);
  const user = await getCurrentUser();

  // Khớp với GET /api/posts/[id]: người chưa có quyền xem truyện không nhận bất kỳ thông tin nào về truyện
  // (tiêu đề, mô tả, thẻ, dịch giả, danh sách chương). Chỉ trả khung "bị khóa" để giao diện hiện màn hình đăng nhập/xin quyền.
  const postDecision = canViewPost(user, serialized as unknown as PostContext);
  if (!postDecision.allowed) {
    const lockedPost = {
      _id: id,
      title: 'Nội dung bị hạn chế',
      description: '',
      tags: [],
      author: '',
      translator: '',
      accessType: 'restricted' as const,
      sharedWith: [],
      accessedUsers: [],
      content: '',
      images: [],
      createdAt: '',
      updatedAt: '',
      chapterCount: 1,
      chapters: [
        {
          chapterNumber: 1,
          title: 'Nội dung bị hạn chế',
          translator: '',
          accessType: 'restricted' as const,
          isLocked: true,
          lockReason: postDecision.reason,
          lockMessage: postDecision.message,
          sharedWith: [],
          content: '',
          images: [],
        },
      ],
    };
    return <PostDetailClient initialPost={lockedPost} initialChapterNumber={undefined} />;
  }

  const userEmail = user?.email?.toLowerCase().trim();
  const userId = user?.id ? String(user.id) : '';

  const isSharedInPost = Boolean(
    user &&
    Array.isArray(serialized.sharedWith) &&
    serialized.sharedWith.some(
      (s) =>
        s.email?.toLowerCase().trim() === userEmail ||
        (s.userId && String(s.userId) === userId)
    )
  );

  const isSharedInAnyChapter = Boolean(
    user &&
    Array.isArray(serialized.chapters) &&
    serialized.chapters.some(
      (ch) =>
        Array.isArray(ch.sharedWith) &&
        ch.sharedWith.some(
          (s) =>
            s.email?.toLowerCase().trim() === userEmail ||
            (s.userId && String(s.userId) === userId)
        )
    )
  );

  const isShared = isSharedInPost || isSharedInAnyChapter;

  // Chỉ chương đang mở đầu tiên được gửi kèm danh sách ảnh; các chương khác được client tải theo từng chương
  // (/api/posts/[id]/chapters/[n]) để payload không phình theo tổng số ảnh của cả bộ truyện. Quy tắc chọn chương khớp với client.
  const allChapters = serialized.chapters || [];
  const requestedIndex =
    typeof requestedChapterNum === 'number' && !isNaN(requestedChapterNum)
      ? allChapters.findIndex((c, i) => (c.chapterNumber ?? i + 1) === requestedChapterNum)
      : -1;
  const firstUnlockedIndex = allChapters.findIndex((c) => canViewChapter(user, serialized, c).allowed);
  // Có vị trí đọc đã lưu thì mở thẳng chương đó, khớp với cách client ưu tiên bookmark
  const resumeTarget = resolveResumeTarget(
    ownBookmark,
    allChapters.map((c) => ({
      isLocked: !canViewChapter(user, serialized as unknown as PostContext, c).allowed,
      imageCount: c.imageCount,
      imagesLoaded: false,
    }))
  );
  const initialChapterIdx =
    resumeTarget?.chapterIndex ?? (requestedIndex >= 0 ? requestedIndex : Math.max(firstUnlockedIndex, 0));

  // Chỉ nạp danh sách ảnh của đúng chương mở đầu tiên từ MongoDB
  const initialChapter = allChapters[initialChapterIdx];
  const initialChapterAllowed = initialChapter
    ? canViewChapter(user, serialized as unknown as PostContext, initialChapter).allowed
    : false;
  const initialChapterRawImages =
    initialChapter && initialChapterAllowed && initialChapter.imageCount > 0
      ? await fetchInitialChapterImages(id, serialized.hasStructuredChapters, initialChapter)
      : [];
  const initialChapterImages = initialChapterRawImages.map((img: string) => protectedImageUrl(img, id));

  // Lọc dữ liệu chương an toàn theo từng chương (Phương án 2)
  const safeChapters = allChapters.map((ch, idx) => {
    const chDecision = canViewChapter(user, serialized as unknown as PostContext, ch);
    const translator = ch.translator || serialized.translator || '';

    if (!chDecision.allowed) {
      return {
        _id: ch._id ? String(ch._id) : undefined,
        chapterNumber: ch.chapterNumber ?? idx + 1,
        title: ch.title || `Chương ${ch.chapterNumber ?? idx + 1}`,
        translator,
        accessType: ch.accessType || 'inherit',
        isLocked: true,
        lockReason: chDecision.reason,
        lockMessage: chDecision.message,
        sharedWith: [],
        content: '',
        images: [],
        imageCount: 0,
        imagesLoaded: true,
      };
    }

    const sanitizedSharedWith = Array.isArray(ch.sharedWith)
      ? ch.sharedWith
          .filter((s) => user?.role === 'admin' || s.email?.toLowerCase().trim() === userEmail)
          .map((s) => ({
            email: String(s.email || ''),
            userId: s.userId ? String(s.userId) : undefined,
            role: String(s.role || 'viewer'),
            addedAt: s.addedAt instanceof Date
              ? s.addedAt.toISOString()
              : (typeof s.addedAt === 'string' ? s.addedAt : undefined),
          }))
      : [];

    return {
      _id: ch._id ? String(ch._id) : undefined,
      chapterNumber: ch.chapterNumber ?? idx + 1,
      title: ch.title || `Chương ${ch.chapterNumber ?? idx + 1}`,
      translator,
      accessType: ch.accessType || 'inherit',
      isLocked: false,
      sharedWith: sanitizedSharedWith,
      content: ch.content || '',
      ...(idx === initialChapterIdx
        ? {
            images: initialChapterImages,
            imageCount: initialChapterImages.length,
            imagesLoaded: true,
          }
        : {
            images: [] as string[],
            imageCount: ch.imageCount,
            imagesLoaded: ch.imageCount === 0,
          }),
    };
  });

  const firstUnlocked = safeChapters.find((c) => !c.isLocked);

  const postForClient = {
    ...serialized,
    chapters: safeChapters,
    content: firstUnlocked?.content || '',
    images: firstUnlocked?.images || [],
    sharedWith: user?.role === 'admin'
      ? serialized.sharedWith
      : (isShared && Array.isArray(serialized.sharedWith)
          ? serialized.sharedWith.filter((s) => s.email?.toLowerCase().trim() === userEmail)
          : []),
    accessedUsers: user?.role === 'admin' ? serialized.accessedUsers : [],
  };

  const plainPostForClient = JSON.parse(JSON.stringify(postForClient));

  return (
    <PostDetailClient
      initialPost={plainPostForClient}
      initialChapterNumber={typeof requestedChapterNum === 'number' && !isNaN(requestedChapterNum) ? requestedChapterNum : undefined}
      initialBookmark={ownBookmark}
    />
  );
}
