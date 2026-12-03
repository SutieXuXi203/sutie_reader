import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { Bookmark } from '@/models/Bookmark';
import { NextRequest, NextResponse, after } from 'next/server';
import { ObjectId } from 'mongodb';
import { isAdmin, getAuthUser } from '@/lib/auth';
import { canViewPost, canViewChapter, type PostContext } from '@/lib/permissions';
import { getPostChapters, ensureScrambledImageUrl, type NormalizedPostChapter } from '@/lib/utils';
import { invalidateApiCache } from '@/lib/api-cache';
import { signImageUrls } from '@/lib/image-signing';
import { normalizeImages } from '@/lib/imageUrls';
import { collectImageIds } from '@/lib/imageIds';
import { sendTelegramMessage, formatters, logApiError } from '@/lib/telegram';
import { updatePostSchema } from '@/lib/validations';
import { revalidatePath } from 'next/cache';

export const maxDuration = 60;

type IncomingChapter = {
  _id?: unknown;
  title?: unknown;
  chapterNumber?: unknown;
  content?: unknown;
  images?: unknown;
  translator?: unknown;
  accessType?: unknown;
  sharedWith?: unknown;
};


const normalizeTags = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const rawTag of value) {
    if (typeof rawTag !== 'string') continue;
    const tag = rawTag.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!tag || tag.length > 30) continue;
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
};

const normalizeChapter = (
  raw: IncomingChapter,
  index: number
): NormalizedPostChapter | null => {
  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  const images = normalizeImages(raw.images);

  if (!content && images.length === 0) {
    return null;
  }

  const rawNumber =
    typeof raw.chapterNumber === 'number' && Number.isFinite(raw.chapterNumber)
      ? Math.floor(raw.chapterNumber)
      : index + 1;
  const chapterNumber = rawNumber > 0 ? rawNumber : index + 1;
  const fallbackTitle = `Chuong ${chapterNumber}`;
  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 120)
      : fallbackTitle;

  const translator =
    typeof raw.translator === 'string' && raw.translator.trim()
      ? raw.translator.trim().slice(0, 100)
      : '';

  const accessType =
    typeof raw.accessType === 'string' && ['inherit', 'restricted', 'public'].includes(raw.accessType)
      ? (raw.accessType as 'inherit' | 'restricted' | 'public')
      : 'inherit';

  const sharedWith = Array.isArray(raw.sharedWith)
    ? raw.sharedWith
        .filter((s): s is { email?: unknown; userId?: unknown; addedAt?: unknown } =>
          Boolean(s && typeof s === 'object' && typeof (s as { email?: unknown }).email === 'string' && (s as { email: string }).email.trim())
        )
        .map((s) => {
          const userId = typeof s.userId === 'string' && s.userId.trim() ? s.userId.trim() : undefined;
          const addedAt =
            s.addedAt instanceof Date
              ? s.addedAt
              : typeof s.addedAt === 'string' && s.addedAt.trim()
                ? new Date(s.addedAt)
                : undefined;
          return {
            email: String(s.email).trim().toLowerCase(),
            ...(userId ? { userId } : {}),
            role: 'viewer' as const,
            ...(addedAt && !Number.isNaN(addedAt.getTime()) ? { addedAt } : {}),
          };
        })
    : [];

  return {
    ...(raw._id ? { _id: String(raw._id) } : {}),
    title,
    chapterNumber,
    content,
    images,
    translator,
    accessType,
    sharedWith,
  };
};

const findMatchingChapter = (
  chapters: NormalizedPostChapter[],
  target: Pick<NormalizedPostChapter, '_id' | 'chapterNumber'>
): NormalizedPostChapter | undefined => {
  if (target._id) {
    const targetId = String(target._id);
    return chapters.find((c) => Boolean(c._id) && String(c._id) === targetId);
  }
  return chapters.find((c) => c.chapterNumber === target.chapterNumber);
};

const dedupeAndSortChapters = (
  chapters: NormalizedPostChapter[]
): NormalizedPostChapter[] => {
  const sorted = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  const usedNumbers = new Set<number>();
  return sorted.map((chapter) => {
    let chapterNumber = chapter.chapterNumber;
    while (usedNumbers.has(chapterNumber)) {
      chapterNumber += 1;
    }
    usedNumbers.add(chapterNumber);
    return {
      ...chapter,
      chapterNumber,
    };
  });
};

const toPlainPost = (postDoc: unknown): Record<string, unknown> => {
  if (postDoc && typeof postDoc === 'object') {
    const maybeDocument = postDoc as { toObject?: unknown };
    if (typeof maybeDocument.toObject === 'function') {
      return (maybeDocument.toObject as () => Record<string, unknown>)();
    }
    return postDoc as Record<string, unknown>;
  }
  return {};
};

type SerializedPost = PostContext & {
  chapters: NormalizedPostChapter[];
  chapterCount: number;
  content: string;
  images: string[];
  accessedUsers?: unknown;
};

const serializePost = (postDoc: unknown): SerializedPost => {
  const post = toPlainPost(postDoc);
  const chapters = getPostChapters(post);
  const firstChapter = chapters[0];

  return {
    ...post,
    chapters,
    chapterCount: chapters.length,
    content: firstChapter?.content || '',
    images: firstChapter?.images || [],
  };
};

async function getDriveService() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) return null;
  const { google } = await import('googleapis');
  const oAuth2Client = new google.auth.OAuth2(clientId, clientSecret, 'https://developers.google.com/oauthplayground');
  oAuth2Client.setCredentials({ refresh_token: refreshToken });
  return google.drive({ version: 'v3', auth: oAuth2Client });
}

function getDriveFolderId(): string | null {
  const rawId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!rawId) return null;
  const match = rawId.match(/(?:folders\/|id=)([a-zA-Z0-9_-]+)/);
  return match ? match[1] : rawId.trim();
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findDriveFolder(
  drive: NonNullable<Awaited<ReturnType<typeof getDriveService>>>,
  parentFolderId: string,
  postId: string,
  title: string
): Promise<string | null> {
  if (postId) {
    const byPostId = await drive.files.list({
      q: [
        "mimeType='application/vnd.google-apps.folder'",
        `'${escapeDriveQueryValue(parentFolderId)}' in parents`,
        `appProperties has { key='sutiePostId' and value='${escapeDriveQueryValue(postId)}' }`,
        'trashed=false',
      ].join(' and '),
      fields: 'files(id, name)',
      spaces: 'drive',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const foundByPostId = byPostId.data.files?.[0]?.id;
    if (foundByPostId) return foundByPostId;
    return null;
  }

  const byTitle = await drive.files.list({
    q: [
      "mimeType='application/vnd.google-apps.folder'",
      `name='${escapeDriveQueryValue(title)}'`,
      `'${escapeDriveQueryValue(parentFolderId)}' in parents`,
      'trashed=false',
    ].join(' and '),
    fields: 'files(id, name)',
    spaces: 'drive',
    pageSize: 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  return byTitle.data.files?.[0]?.id || null;
}

async function deleteDriveFolder(postId: string, postTitle: string) {
  try {
    const drive = await getDriveService();
    if (!drive) return;
    const folderId = getDriveFolderId();
    if (!folderId) return;

    const targetFolderId = await findDriveFolder(drive, folderId, postId, postTitle);
    if (targetFolderId) {
      await drive.files.delete({
        fileId: targetFolderId,
        supportsAllDrives: true,
      });
      console.log(`Deleted Drive folder for post ${postId || postTitle} (${targetFolderId})`);
    }
  } catch (err: unknown) {
    const errorObj = err as { code?: number; status?: number };
    if (errorObj?.code === 404 || errorObj?.status === 404) {
      console.log(`Drive folder for post ${postId || postTitle} was already deleted.`);
    } else {
      console.warn(`Could not delete Drive folder for post ${postId || postTitle}:`, err);
    }
  }
}

async function renameDriveFolder(postId: string, oldTitle: string, newTitle: string) {
  try {
    const drive = await getDriveService();
    if (!drive) return;
    const folderId = getDriveFolderId();
    if (!folderId) return;

    const targetFolderId = await findDriveFolder(drive, folderId, postId, oldTitle);
    if (targetFolderId) {
      await drive.files.update({
        fileId: targetFolderId,
        requestBody: {
          name: newTitle,
          ...(postId ? { appProperties: { sutiePostId: postId } } : {}),
        },
        supportsAllDrives: true,
      });
      console.log(`Renamed Drive folder for post ${postId || oldTitle} (${targetFolderId})`);
    } else {
      console.log(`Could not find Drive folder for post ${postId || oldTitle}`);
    }
  } catch (err) {
    console.warn(`Could not rename Drive folder for post ${postId || oldTitle}:`, err);
  }
}

async function renameDriveChapterFolder(postId: string, postTitle: string, oldChapterTitle: string, newChapterTitle: string, chapterNumber: number) {
  try {
    const drive = await getDriveService();
    if (!drive) return;
    const folderId = getDriveFolderId();
    if (!folderId) return;

    const postFolderId = await findDriveFolder(drive, folderId, postId, postTitle);
    if (!postFolderId) {
      console.log(`Could not find Drive folder for post ${postTitle} to rename chapter`);
      return;
    }

    let byTitle = await drive.files.list({
      q: [
        "mimeType='application/vnd.google-apps.folder'",
        `name='${escapeDriveQueryValue(oldChapterTitle)}'`,
        `'${escapeDriveQueryValue(postFolderId)}' in parents`,
        'trashed=false',
      ].join(' and '),
      fields: 'files(id, name)',
      spaces: 'drive',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    let targetFolderId = byTitle.data.files?.[0]?.id;

    if (!targetFolderId) {
      const fallbackTitle = `Chương ${chapterNumber}`;
      console.log(`Could not find Drive chapter folder ${oldChapterTitle}, falling back to ${fallbackTitle}`);
      byTitle = await drive.files.list({
        q: [
          "mimeType='application/vnd.google-apps.folder'",
          `name='${escapeDriveQueryValue(fallbackTitle)}'`,
          `'${escapeDriveQueryValue(postFolderId)}' in parents`,
          'trashed=false',
        ].join(' and '),
        fields: 'files(id, name)',
        spaces: 'drive',
        pageSize: 1,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      targetFolderId = byTitle.data.files?.[0]?.id;
    }

    if (targetFolderId) {
      await drive.files.update({
        fileId: targetFolderId,
        requestBody: {
          name: newChapterTitle,
        },
        supportsAllDrives: true,
      });
      console.log(`Renamed Drive chapter folder to ${newChapterTitle}`);
    } else {
      console.log(`Could not find Drive chapter folder ${oldChapterTitle} or Chương ${chapterNumber}`);
    }
  } catch (err) {
    console.warn(`Could not rename Drive chapter folder ${oldChapterTitle}:`, err);
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID bài viết không hợp lệ' }, { status: 400 });
    }

    await connectDB();
    const post = await Post.findById(id).lean();
    if (!post) {
      return NextResponse.json({ error: 'Không tìm thấy bài viết' }, { status: 404 });
    }
    const serialized = serializePost(post);


    const user = await getAuthUser(request);
    const decision = canViewPost(user, serialized);

    if (!decision.allowed) {
      return NextResponse.json(
        {
          error: decision.reason === 'REQUIRE_LOGIN' ? 'unauthorized' : 'forbidden',
          code: decision.reason,
          message: decision.message,
        },
        { status: decision.reason === 'REQUIRE_LOGIN' ? 401 : 403 }
      );
    }

    const lite = request.nextUrl.searchParams.get('lite') === '1';

    const userEmail = user?.email?.toLowerCase().trim();
    const isSharedInPost = Boolean(
      user &&
      Array.isArray(serialized.sharedWith) &&
      serialized.sharedWith.some(
        (s) =>
          s.email?.toLowerCase().trim() === userEmail ||
          (s.userId && String(s.userId) === user.id)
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
              (s.userId && String(s.userId) === user.id)
          )
      )
    );

    const isShared = isSharedInPost || isSharedInAnyChapter;

    let result = {
      ...serialized,
      // Bảo vệ quyền riêng tư: Chỉ admin mới xem được toàn bộ sharedWith và accessedUsers
      sharedWith: user?.role === 'admin'
        ? serialized.sharedWith
        : (isShared && Array.isArray(serialized.sharedWith)
            ? serialized.sharedWith.filter((s) => s.email?.toLowerCase().trim() === userEmail)
            : undefined),
      accessedUsers: user?.role === 'admin' ? serialized.accessedUsers : undefined,
    };

    const safeChapters = Array.isArray(serialized.chapters)
      ? serialized.chapters.map((chapter: NormalizedPostChapter) => {
          const chDecision = canViewChapter(user, serialized, chapter);
          return {
            ...chapter,
            isLocked: !chDecision.allowed,
            lockReason: chDecision.reason,
            lockMessage: chDecision.message,
            content: chDecision.allowed ? chapter.content : '',
            // lite=1 (trình đọc): không gửi danh sách ảnh của mọi chương; client tải theo từng chương qua /api/posts/[id]/chapters/[n]
            ...(lite
              ? {
                  images: [],
                  imageCount: chDecision.allowed ? (chapter.images || []).length : 0,
                  imagesLoaded: !chDecision.allowed || (chapter.images || []).length === 0,
                }
              : {
                  images: chDecision.allowed
                    ? (user ? signImageUrls(chapter.images || [], user.id, id) : (chapter.images || []).map(ensureScrambledImageUrl))
                    : [],
                }),
            sharedWith: user?.role === 'admin'
              ? chapter.sharedWith
              : (Array.isArray(chapter.sharedWith) && userEmail
                  ? chapter.sharedWith.filter((s) => s.email?.toLowerCase().trim() === userEmail)
                  : []),
          };
        })
      : [];

    const firstUnlocked = safeChapters.find((c) => !c.isLocked);

    result = {
      ...result,
      content: firstUnlocked ? firstUnlocked.content : '',
      images: firstUnlocked ? firstUnlocked.images : [],
      chapters: safeChapters,
    };
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'private, no-cache, stale-while-revalidate=60',
      },
    });
  } catch (error) {
    console.error('Lỗi khi tải bài viết:', error);
    void logApiError({
      module: '[GET] /api/posts/[id]',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Tải bài viết không thành công' }, { status: 500 });
  }
}

function computeStoryUpdateDiff(
  existingPost: {
    title: string;
    author?: string;
    translator?: string;
    description?: string;
    tags?: string[];
  },
  currentChapters: NormalizedPostChapter[],
  updatePayload: {
    title: string;
    author: string;
    translator?: string;
    description?: string;
    tags: string[];
  },
  nextChapters: NormalizedPostChapter[]
): string[] {
  const changes: string[] = [];

  // Title change
  if (existingPost.title !== updatePayload.title) {
    changes.push(`Đổi tiêu đề: "${existingPost.title}" -> "${updatePayload.title}"`);
  }

  // Author change
  const oldAuthor = (existingPost.author || '').trim();
  const newAuthor = (updatePayload.author || '').trim();
  if (oldAuthor !== newAuthor) {
    changes.push(`Đổi tác giả: "${oldAuthor || 'Chưa có'}" -> "${newAuthor || 'Chưa có'}"`);
  }

  // Translator change
  const oldTranslator = (existingPost.translator || '').trim();
  const newTranslator = (updatePayload.translator || '').trim();
  if (oldTranslator !== newTranslator) {
    changes.push(`Đổi nhóm dịch: "${oldTranslator || 'Chưa có'}" -> "${newTranslator || 'Chưa có'}"`);
  }

  // Description change
  if (typeof updatePayload.description === 'string') {
    const oldDesc = (existingPost.description || '').trim();
    const newDesc = updatePayload.description.trim();
    if (oldDesc !== newDesc) {
      changes.push('Cập nhật mô tả truyện');
    }
  }

  // Tags change
  const oldTagsSorted = Array.isArray(existingPost.tags)
    ? [...existingPost.tags]
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.toLowerCase())
        .sort()
        .join(',')
    : '';
  const newTagsSorted = Array.isArray(updatePayload.tags)
    ? [...updatePayload.tags]
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.toLowerCase())
        .sort()
        .join(',')
    : '';
  if (oldTagsSorted !== newTagsSorted) {
    changes.push(`Cập nhật thể loại: ${updatePayload.tags.join(', ') || 'Không có'}`);
  }

  // Chapter count change
  if (currentChapters.length !== nextChapters.length) {
    const diff = nextChapters.length - currentChapters.length;
    if (diff > 0) {
      changes.push(`Thêm mới ${diff} chương (tổng ${nextChapters.length} chương)`);
    } else {
      changes.push(`Xóa ${Math.abs(diff)} chương (còn ${nextChapters.length} chương)`);
    }
  }

  // Detailed chapter changes
  for (const nextChap of nextChapters) {
    const currChap = findMatchingChapter(currentChapters, nextChap);
    if (!currChap) continue;

    const currTitle = (currChap.title || '').trim();
    const nextTitle = (nextChap.title || '').trim();
    if (currTitle !== nextTitle) {
      changes.push(`Đổi tên Chương ${currChap.chapterNumber}: "${currTitle}" -> "${nextTitle}"`);
    }

    if ((currChap.content || '').trim() !== (nextChap.content || '').trim()) {
      changes.push(`Cập nhật nội dung chữ Chương ${currChap.chapterNumber}`);
    }

    const currTrans = (currChap.translator || '').trim();
    const nextTrans = (nextChap.translator || '').trim();
    if (currTrans !== nextTrans) {
      changes.push(`Đổi dịch giả Chương ${currChap.chapterNumber}: "${currTrans || 'Chưa có'}" -> "${nextTrans || 'Chưa có'}"`);
    }

    const currImgs = Array.isArray(currChap.images) ? currChap.images : [];
    const nextImgs = Array.isArray(nextChap.images) ? nextChap.images : [];
    if (currImgs.length !== nextImgs.length || JSON.stringify(currImgs) !== JSON.stringify(nextImgs)) {
      const imgDiff = nextImgs.length - currImgs.length;
      if (imgDiff > 0) {
        changes.push(`Thêm ${imgDiff} ảnh vào Chương ${currChap.chapterNumber} (tổng ${nextImgs.length} ảnh)`);
      } else if (imgDiff < 0) {
        changes.push(`Xóa ${Math.abs(imgDiff)} ảnh khỏi Chương ${currChap.chapterNumber} (còn ${nextImgs.length} ảnh)`);
      } else {
        changes.push(`Sắp xếp lại ảnh Chương ${currChap.chapterNumber}`);
      }
    }
  }

  if (changes.length === 0) {
    changes.push('Cập nhật thông tin truyện');
  }

  if (changes.length > 8) {
    const trimmed = changes.slice(0, 8);
    trimmed.push(`... và ${changes.length - 8} thay đổi khác`);
    return trimmed;
  }

  return changes;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdmin(request))) {
      return NextResponse.json({ error: 'Bạn không có quyền thực hiện hành động này' }, { status: 403 });
    }

    await connectDB();
    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID bài viết không hợp lệ' }, { status: 400 });
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }

    const parseResult = updatePostSchema.safeParse(payload);
    if (!parseResult.success) {
      const firstError = parseResult.error.issues[0]?.message || 'Dữ liệu bài viết không hợp lệ';
      return NextResponse.json({ error: firstError }, { status: 400 });
    }
    const data = parseResult.data;
    const title = data.title;

    const existingPost = await Post.findById(id);
    if (!existingPost) {
      return NextResponse.json({ error: 'Không tìm thấy bài viết' }, { status: 404 });
    }

    // Phát hiện ghi đè: nếu client gửi `expectedUpdatedAt` mà bài đã bị sửa bởi người/tiến trình khác -> 409
    if (typeof data.expectedUpdatedAt === 'string' && existingPost.updatedAt) {
      const expected = new Date(data.expectedUpdatedAt).getTime();
      if (!Number.isNaN(expected) && expected !== existingPost.updatedAt.getTime()) {
        return NextResponse.json(
          { error: 'Bài viết đã được người khác cập nhật. Vui lòng tải lại trang rồi thử lại.' },
          { status: 409 }
        );
      }
    }

    const normalizedTags = normalizeTags(data.tags);
    const normalizedAuthor =
      typeof data.author === 'string' && data.author
        ? data.author
        : 'Không rõ tác giả';
    const normalizedTranslator =
      typeof data.translator === 'string'
        ? data.translator
        : (typeof existingPost.translator === 'string' ? existingPost.translator : '');
    const currentChapters = getPostChapters(existingPost.toObject());
    let nextChapters = [...currentChapters];

    const hasLegacyPayload =
      (!Array.isArray(data.chapters) || data.chapters.length === 0) &&
      (typeof data.content === 'string' || Array.isArray(data.images));

    if (Array.isArray(data.chapters) && !(data.chapters.length === 0 && hasLegacyPayload)) {
      const normalizedIncoming = data.chapters
        .map((chapter, index: number) =>
          normalizeChapter(chapter, index)
        )
        .filter((chapter: NormalizedPostChapter | null): chapter is NormalizedPostChapter => chapter !== null);

      if (normalizedIncoming.length === 0) {
        return NextResponse.json(
          { error: 'Danh sách chương không hợp lệ hoặc không có nội dung.' },
          { status: 400 }
        );
      }

      nextChapters = dedupeAndSortChapters(normalizedIncoming).map((nextChap) => {
        const currChap = findMatchingChapter(currentChapters, nextChap);
        const sharedWith =
          Array.isArray(nextChap.sharedWith) && nextChap.sharedWith.length > 0
            ? nextChap.sharedWith
            : currChap?.sharedWith || [];
        return {
          ...nextChap,
          _id: nextChap._id || (currChap?._id ? String(currChap._id) : undefined),
          sharedWith,
        };
      });
    }

    if (hasLegacyPayload) {
      const existingFirstChapter = nextChapters[0];
      const firstChapterNumber = existingFirstChapter?.chapterNumber || 1;
      const firstChapterTitle = existingFirstChapter?.title || `Chuong ${firstChapterNumber}`;
      const mergedFirstChapter = normalizeChapter(
        {
          ...(existingFirstChapter?._id ? { _id: existingFirstChapter._id } : {}),
          title: firstChapterTitle,
          chapterNumber: firstChapterNumber,
          content: data.content,
          images: data.images,
          translator:
            typeof data.translator === 'string'
              ? data.translator
              : existingFirstChapter?.translator || '',
          accessType:
            typeof data.accessType === 'string'
              ? data.accessType
              : existingFirstChapter?.accessType || 'inherit',
          sharedWith:
            Array.isArray(data.sharedWith) && data.sharedWith.length > 0
              ? data.sharedWith
              : existingFirstChapter?.sharedWith || [],
        },
        0
      );

      if (!mergedFirstChapter) {
        return NextResponse.json(
          { error: 'Nội dung chương đầu và ảnh là bắt buộc.' },
          { status: 400 }
        );
      }

      if (nextChapters.length === 0) {
        nextChapters = [mergedFirstChapter];
      } else {
        nextChapters = [mergedFirstChapter, ...nextChapters.slice(1)];
      }
    }

    nextChapters = dedupeAndSortChapters(nextChapters);
    const firstChapter = nextChapters[0];
    const titleChanged = existingPost.title !== title;

    const chapterTitleChanges: { chapterNumber: number; oldTitle: string; newTitle: string }[] = [];
    for (const nextChap of nextChapters) {
      const currChap = findMatchingChapter(currentChapters, nextChap);
      if (currChap && currChap.title !== nextChap.title) {
        chapterTitleChanges.push({ chapterNumber: currChap.chapterNumber, oldTitle: currChap.title, newTitle: nextChap.title });
      }
    }

    const updatePayload: {
      title: string;
      tags: string[];
      author: string;
      translator: string;
      chapters: NormalizedPostChapter[];
      content: string;
      images: string[];
      imageIds: string[];
      description?: string;
    } = {
      title,
      tags: normalizedTags,
      author: normalizedAuthor,
      translator: normalizedTranslator,
      chapters: nextChapters,
      content: firstChapter?.content || '',
      images: firstChapter?.images || [],
      imageIds: collectImageIds(firstChapter?.images, nextChapters),
    };

    if (typeof data.description === 'string') {
      updatePayload.description = data.description;
    }

    // So sánh-và-ghi theo updatedAt đã đọc: nếu có tiến trình khác ghi xen giữa (vd. thêm chương) thì không ghi đè mất dữ liệu
    const updated = await Post.findOneAndUpdate({ _id: id, updatedAt: existingPost.updatedAt }, updatePayload, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!updated) {
      const stillExists = await Post.exists({ _id: id });
      return stillExists
        ? NextResponse.json(
            { error: 'Bài viết vừa được cập nhật bởi thao tác khác. Vui lòng thử lại.' },
            { status: 409 }
          )
        : NextResponse.json({ error: 'Không tìm thấy bài viết' }, { status: 404 });
    }

    // Gửi thông báo Telegram trực tiếp nếu không có tác vụ upload ảnh từ client (đảm bảo hoàn thành trước khi response kết thúc trên serverless)
    const hasUploadTask = data.hasUploadTask === true;
    if (!hasUploadTask) {
      try {
        const changes = computeStoryUpdateDiff(
          existingPost,
          currentChapters,
          updatePayload,
          nextChapters
        );
        const tgRes = await sendTelegramMessage(
          formatters.update(updated.title, changes, updated.author)
        );
        if (!tgRes.success) {
          console.warn('Gửi thông báo Telegram cập nhật truyện không thành công:', tgRes.error);
        }
      } catch (telegramErr) {
        console.warn('Lỗi khi gửi thông báo cập nhật truyện qua Telegram:', telegramErr);
      }
    }

    // Các tác vụ Google Drive chạy nền qua after() của Next.js
    if (titleChanged || chapterTitleChanges.length > 0) {
      try {
        after(async () => {
          if (titleChanged) {
            console.log(`Bắt đầu đổi tên folder Drive từ "${existingPost.title}" sang "${title}"...`);
            try {
              await renameDriveFolder(id, existingPost.title, title);
            } catch (err) {
              console.warn('Lỗi khi đổi tên folder Drive:', err);
            }
          }

          for (const change of chapterTitleChanges) {
            console.log(`Bắt đầu đổi tên thư mục chương từ "${change.oldTitle}" sang "${change.newTitle}"...`);
            try {
              await renameDriveChapterFolder(id, title, change.oldTitle, change.newTitle, change.chapterNumber);
            } catch (err) {
              console.warn('Lỗi khi đổi tên thư mục chương Drive:', err);
            }
          }
        });
      } catch {
        // ignore outside Next request cache/after context (e.g. unit/integration tests)
      }
    }

    await Promise.all([
      invalidateApiCache('posts:'),
      invalidateApiCache('img_access:'),
      invalidateApiCache('admin:shares'),
    ]);
    try {
      revalidatePath(`/posts/${id}`);
      revalidatePath('/');
      revalidatePath('/products');
    } catch {
      // ignore
    }
    return NextResponse.json(serializePost(updated));
  } catch (error) {
    console.error('Lỗi khi cập nhật bài viết:', error);
    void logApiError({
      module: '[PUT] /api/posts/[id]',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Cập nhật bài viết không thành công' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdmin(request))) {
      return NextResponse.json({ error: 'Bạn không có quyền thực hiện hành động này' }, { status: 403 });
    }

    await connectDB();
    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID bài viết không hợp lệ' }, { status: 400 });
    }
    const deletedPost = await Post.findByIdAndDelete(id);
    if (!deletedPost) {
      return NextResponse.json({ error: 'Không tìm thấy bài viết' }, { status: 404 });
    }
    
    try {
      await Bookmark.deleteMany({ postId: id });
    } catch (err) {
      console.error('Lỗi khi xóa bookmark liên quan:', err);
    }

    const isDraft = request.nextUrl.searchParams.get('isDraft') === 'true';

    if (!isDraft) {
      try {
        const chapterCount = Array.isArray(deletedPost.chapters) ? deletedPost.chapters.length : 0;
        const tgRes = await sendTelegramMessage(
          formatters.delete(deletedPost.title, deletedPost.author, chapterCount)
        );
        if (!tgRes.success) {
          console.warn('Gửi thông báo Telegram xóa truyện không thành công:', tgRes.error);
        }
      } catch (telegramErr) {
        console.warn('Lỗi khi gửi thông báo xóa truyện qua Telegram:', telegramErr);
      }
    }

    // Chạy xóa folder Google Drive trong background qua after()
    try {
      after(async () => {
        try {
          await deleteDriveFolder(id, deletedPost.title);
        } catch (err) {
          console.warn('Lỗi khi xóa folder Drive:', err);
        }
      });
    } catch {
      // ignore outside Next request cache/after context (e.g. unit/integration tests)
    }

    await Promise.all([
      invalidateApiCache('posts:'),
      invalidateApiCache('img_access:'),
      invalidateApiCache('admin:shares'),
    ]);
    try {
      revalidatePath(`/posts/${id}`);
      revalidatePath('/');
      revalidatePath('/products');
    } catch {
      // ignore
    }
    return NextResponse.json({ message: 'Đã xóa bài viết thành công' });
  } catch (error) {
    console.error('Lỗi khi xóa bài viết:', error);
    void logApiError({
      module: '[DELETE] /api/posts/[id]',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Xóa bài viết không thành công' }, { status: 500 });
  }
}
