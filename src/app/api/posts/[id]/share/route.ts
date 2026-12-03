import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { ObjectId } from 'mongodb';
import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { User } from '@/models/User';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { canViewChapter, type ChapterContext, type PostContext } from '@/lib/permissions';
import { invalidateApiCache } from '@/lib/api-cache';
import { logApiError, logApiAction } from '@/lib/telegramLogger';
import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().email('Email không hợp lệ').max(254, 'Email quá dài');

function parseOptionalPositiveChapterNumber(
  value: unknown
): { provided: boolean; valid: boolean; value: number | null } {
  if (value === undefined || value === null) {
    return { provided: false, valid: true, value: null };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) {
      return { provided: true, valid: false, value: null };
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return { provided: true, valid: false, value: null };
    }
    return { provided: true, valid: true, value: parsed };
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 1) {
      return { provided: true, valid: false, value: null };
    }
    return { provided: true, valid: true, value: value };
  }
  return { provided: true, valid: false, value: null };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Vui lòng đăng nhập' }, { status: 401 });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID truyện không hợp lệ' }, { status: 400 });
    }

    await connectDB();
    const post = await Post.findById(id).select('title accessType sharedWith accessedUsers author translator chapters').lean();
    if (!post) {
      return NextResponse.json({ error: 'Không tìm thấy truyện' }, { status: 404 });
    }

    const isUserAdmin = user.role === 'admin';
    const normalizedUserEmail = user.email.toLowerCase();
    const isShared = (post.sharedWith || []).some(
      (s) => s.email === normalizedUserEmail || (s.userId && s.userId.toString() === user.id)
    );

    if (!isUserAdmin && post.accessType === 'restricted' && !isShared) {
      return NextResponse.json({ error: 'Bạn không có quyền truy cập thông tin chia sẻ truyện này' }, { status: 403 });
    }

    // Populate user profile info for shared users (cả cấp post lẫn từng chapter)
    const allSharedEmails = new Set<string>((post.sharedWith || []).map((s) => s.email));
    (post.chapters || []).forEach((ch) => {
      (ch.sharedWith || []).forEach((s) => allSharedEmails.add(s.email));
    });

    const existingUsers = await User.find({ email: { $in: Array.from(allSharedEmails) } })
      .select('name email avatar')
      .lean();

    const userMap = new Map<string, { name: string; avatar?: string }>();
    for (const u of existingUsers) {
      userMap.set(u.email.toLowerCase(), { name: u.name, avatar: u.avatar || '' });
    }

    const mappedSharedWith = (post.sharedWith || []).map((s) => {
      const uInfo = userMap.get(s.email.toLowerCase());
      return {
        email: s.email,
        role: s.role || 'viewer',
        addedAt: s.addedAt instanceof Date ? s.addedAt.toISOString() : s.addedAt,
        name: uInfo?.name || s.email.split('@')[0],
        avatar: uInfo?.avatar || '',
        isRegistered: Boolean(uInfo),
        scope: 'all',
      };
    });

    const visibleChapters = isUserAdmin
      ? (post.chapters || [])
      : (post.chapters || []).filter(
          (ch) => canViewChapter(user, post as PostContext, ch as ChapterContext).allowed
        );

    const mappedChapters = visibleChapters.map((ch) => {
      const chShared = (ch.sharedWith || []).map((s) => {
        const uInfo = userMap.get(s.email.toLowerCase());
        return {
          email: s.email,
          role: s.role || 'viewer',
          addedAt: s.addedAt instanceof Date ? s.addedAt.toISOString() : s.addedAt,
          name: uInfo?.name || s.email.split('@')[0],
          avatar: uInfo?.avatar || '',
          isRegistered: Boolean(uInfo),
          scope: `chap_${ch.chapterNumber}`,
          chapterNumber: ch.chapterNumber,
          chapterTitle: ch.title,
        };
      });

      return {
        _id: ch._id?.toString(),
        chapterNumber: ch.chapterNumber,
        title: ch.title,
        translator: ch.translator || post.translator || '',
        accessType: ch.accessType || 'inherit',
        sharedWith: isUserAdmin
          ? chShared
          : chShared.filter((s) => s.email.toLowerCase() === normalizedUserEmail),
      };
    });

    const mappedAccessedUsers = (post.accessedUsers || []).map((u) => ({
      userId: u.userId ? u.userId.toString() : undefined,
      email: u.email,
      role: u.role || 'guest',
      lastAccessedAt: u.lastAccessedAt instanceof Date ? u.lastAccessedAt.toISOString() : u.lastAccessedAt,
      name: u.name || u.email.split('@')[0],
      avatar: u.avatar || '',
    }));

    let ownerInfo = {
      name: user.name || 'Quản trị viên',
      email: user.email,
      avatar: user.avatar || '',
      isCurrent: true,
    };

    if (!isUserAdmin) {
      const adminUser = await User.findOne({ role: 'admin' })
        .select('name avatar')
        .lean();
      ownerInfo = {
        name: adminUser?.name || 'Quản trị viên',
        email: '', // Bảo vệ quyền riêng tư: không làm lộ email của Admin
        avatar: adminUser?.avatar || '',
        isCurrent: false,
      };
    }

    return NextResponse.json({
      postId: post._id.toString(),
      title: post.title,
      accessType: post.accessType || 'restricted',
      translator: post.translator || '',
      isOwner: isUserAdmin,
      owner: ownerInfo,
      sharedWith: isUserAdmin
        ? mappedSharedWith
        : mappedSharedWith.filter((s) => s.email.toLowerCase() === normalizedUserEmail),
      chapters: mappedChapters,
      accessedUsers: isUserAdmin ? mappedAccessedUsers : [],
    });
  } catch (error) {
    console.error('Lỗi khi lấy thông tin chia sẻ:', error);
    void logApiError({
      module: '[GET] /api/posts/[id]/share',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Lỗi máy chủ' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdmin(request))) {
      return NextResponse.json({ error: 'Chỉ Quản trị viên mới có quyền quản lý chia sẻ truyện' }, { status: 403 });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID truyện không hợp lệ' }, { status: 400 });
    }

    let body: Record<string, unknown>;
    try {
      const parsedBody: unknown = await request.json();
      if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
        return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
      }
      body = parsedBody as Record<string, unknown>;
    } catch {
      // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
      return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
    }
    const { action } = body;

    await connectDB();

    if (action === 'update_access') {
      const accessType = body.accessType;
      if (accessType !== 'restricted' && accessType !== 'public') {
        return NextResponse.json({ error: 'Quyền truy cập không hợp lệ' }, { status: 400 });
      }

      const updated = await Post.findByIdAndUpdate(id, { accessType }, { new: true }).select('title accessType');
      if (!updated) {
        return NextResponse.json({ error: 'Không tìm thấy truyện' }, { status: 404 });
      }
      await invalidateApiCache('posts:');
      await invalidateApiCache('img_access:');
      await invalidateApiCache('admin:shares');
      try {
        revalidatePath('/');
        revalidatePath('/products');
        revalidatePath(`/posts/${id}`);
      } catch {
        // ignore outside Next request cache context (e.g. unit/integration tests)
      }

      const authUser = await getAuthUser(request);
      void logApiAction({
        module: 'Phân quyền truyện (Share)',
        action: accessType === 'public' ? 'Công khai truyện cho mọi người' : 'Chuyển truyện về chế độ Hạn chế',
        request,
        user: authUser,
        details: {
          'Mã truyện': id,
          'Tên truyện': updated.title || id,
          'Chế độ hiển thị': accessType === 'public' ? 'Công khai (Hiện trên trang chủ cho cả Khách)' : 'Hạn chế',
        },
        level: 'info',
      });

      return NextResponse.json({
        message:
          accessType === 'public'
            ? 'Đã công khai truyện cho mọi người đọc'
            : 'Đã chuyển truyện sang chế độ Hạn chế',
        accessType: updated.accessType,
      });
    }

    if (action === 'add_user') {
      const emailParse = emailSchema.safeParse(body.email);
      if (!emailParse.success) {
        return NextResponse.json({ error: 'Địa chỉ email không đúng định dạng' }, { status: 400 });
      }
      const targetEmail = emailParse.data;
      const chapterParse = parseOptionalPositiveChapterNumber(body.chapterNumber);
      if (!chapterParse.valid) {
        return NextResponse.json({ error: 'Số chương không hợp lệ' }, { status: 400 });
      }
      const chapterNumber = chapterParse.value;

      const existingUser = await User.findOne({ email: targetEmail }).select('_id name avatar').lean();
      const shareItem = {
        ...(existingUser?._id ? { userId: existingUser._id } : {}),
        email: targetEmail,
        role: 'viewer' as const,
        addedAt: new Date(),
      };

      if (chapterNumber !== null) {
        // Cấp quyền nguyên tử cho chương cụ thể ($elemMatch đảm bảo $ne kiểm tra đúng chương mục tiêu)
        const updateResult = await Post.updateOne(
          {
            _id: id,
            chapters: {
              $elemMatch: {
                chapterNumber,
                'sharedWith.email': { $ne: targetEmail },
              },
            },
          },
          { $addToSet: { 'chapters.$.sharedWith': shareItem } }
        );

        if (updateResult.matchedCount === 0) {
          const hasChapter = await Post.exists({ _id: id, 'chapters.chapterNumber': chapterNumber });
          if (hasChapter) {
            return NextResponse.json({ error: `Email này đã có quyền đọc Chương ${chapterNumber}` }, { status: 400 });
          }
          const hasPost = await Post.exists({ _id: id });
          return NextResponse.json(
            { error: hasPost ? `Không tìm thấy chương ${chapterNumber}` : 'Không tìm thấy truyện' },
            { status: 404 }
          );
        }
      } else {
        // Cấp quyền nguyên tử cho toàn bộ truyện
        const updateResult = await Post.updateOne(
          { _id: id, 'sharedWith.email': { $ne: targetEmail } },
          { $addToSet: { sharedWith: shareItem } }
        );

        if (updateResult.matchedCount === 0) {
          const hasPost = await Post.exists({ _id: id });
          if (!hasPost) {
            return NextResponse.json({ error: 'Không tìm thấy truyện' }, { status: 404 });
          }
          return NextResponse.json(
            { error: 'Email này đã có trong danh sách được cấp quyền toàn bộ truyện' },
            { status: 400 }
          );
        }
      }

      await Promise.all([
        invalidateApiCache('posts:'),
        invalidateApiCache('img_access:'),
        invalidateApiCache('admin:shares'),
      ]);

      // Ghi nhận log chia sẻ quyền đọc lên Telegram
      const authUser = await getAuthUser(request);
      void logApiAction({
        module: 'Phân quyền truyện (Share)',
        action: chapterNumber ? `Cấp quyền đọc Chương ${chapterNumber}` : 'Cấp quyền đọc toàn bộ truyện',
        request,
        user: authUser,
        details: {
          'Mã truyện': id,
          'Phạm vi': chapterNumber ? `Chương ${chapterNumber}` : 'Toàn bộ truyện',
          'Email được cấp quyền': targetEmail,
          'Vai trò': 'viewer',
        },
        level: 'info',
      });

      return NextResponse.json({
        message: chapterNumber ? `Đã cấp quyền đọc Chương ${chapterNumber}` : 'Đã thêm quyền truy cập thành công',
        user: {
          email: targetEmail,
          role: 'viewer',
          name: existingUser?.name || targetEmail.split('@')[0],
          avatar: existingUser?.avatar || '',
          isRegistered: Boolean(existingUser),
          addedAt: new Date().toISOString(),
          scope: chapterNumber ? `chap_${chapterNumber}` : 'all',
          chapterNumber: chapterNumber || undefined,
        },
      });
    }

    return NextResponse.json({ error: 'Hành động không được hỗ trợ' }, { status: 400 });
  } catch (error) {
    console.error('Lỗi khi cập nhật chia sẻ:', error);
    void logApiError({
      module: '[POST] /api/posts/[id]/share',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Không thể cập nhật quyền chia sẻ' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdmin(request))) {
      return NextResponse.json({ error: 'Chỉ Quản trị viên mới có quyền quản lý chia sẻ truyện' }, { status: 403 });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'ID truyện không hợp lệ' }, { status: 400 });
    }

    const searchEmail = request.nextUrl.searchParams.get('email');
    const searchChapterNum = request.nextUrl.searchParams.get('chapterNumber');
    let rawEmail: unknown = searchEmail;
    let rawChapterNum: unknown = searchChapterNum;

    if (searchEmail === null) {
      let body: Record<string, unknown>;
      try {
        const parsedBody: unknown = await request.json();
        if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
          return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
        }
        body = parsedBody as Record<string, unknown>;
      } catch {
        // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
        return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
      }
      rawEmail = body.email;
      if (rawChapterNum === null) {
        rawChapterNum = body.chapterNumber;
      }
    }

    const emailParse = emailSchema.safeParse(rawEmail);
    if (!emailParse.success) {
      return NextResponse.json({ error: 'Email cần xóa không hợp lệ' }, { status: 400 });
    }
    const normalizedEmail = emailParse.data;

    const chapterParse = parseOptionalPositiveChapterNumber(rawChapterNum);
    if (!chapterParse.valid) {
      return NextResponse.json({ error: 'Số chương không hợp lệ' }, { status: 400 });
    }
    const targetChapterNumber = chapterParse.value;

    await connectDB();

    let updateResult;
    if (targetChapterNumber !== null) {
      updateResult = await Post.updateOne(
        { _id: id, 'chapters.chapterNumber': targetChapterNumber },
        {
          $pull: {
            'chapters.$.sharedWith': { email: normalizedEmail },
          },
        }
      );
    } else {
      updateResult = await Post.updateOne(
        { _id: id },
        {
          $pull: {
            sharedWith: { email: normalizedEmail },
            accessedUsers: { email: normalizedEmail },
            'chapters.$[].sharedWith': { email: normalizedEmail },
          },
        }
      );
    }

    if (updateResult.matchedCount === 0) {
      return NextResponse.json(
        {
          error:
            targetChapterNumber !== null
              ? `Không tìm thấy truyện hoặc chương ${targetChapterNumber}`
              : 'Không tìm thấy truyện',
        },
        { status: 404 }
      );
    }

    await Promise.all([
      invalidateApiCache('posts:'),
      invalidateApiCache('img_access:'),
      invalidateApiCache('admin:shares'),
    ]);

    // Ghi nhận log gỡ quyền đọc lên Telegram
    const authUser = await getAuthUser(request);
    void logApiAction({
      module: 'Phân quyền truyện (Share)',
      action: targetChapterNumber ? `Thu hồi quyền đọc Chương ${targetChapterNumber}` : 'Thu hồi quyền đọc toàn bộ truyện',
      request,
      user: authUser,
      details: {
        'Mã truyện': id,
        'Phạm vi': targetChapterNumber ? `Chương ${targetChapterNumber}` : 'Toàn bộ truyện',
        'Email bị thu hồi': normalizedEmail,
      },
      level: 'warn',
    });

    return NextResponse.json({
      message: 'Đã xóa quyền truy cập của tài khoản',
      email: normalizedEmail,
      chapterNumber: targetChapterNumber,
    });
  } catch (error) {
    console.error('Lỗi khi xóa quyền chia sẻ:', error);
    void logApiError({
      module: '[DELETE] /api/posts/[id]/share',
      error,
      request,
      statusCode: 500,
    });
    return NextResponse.json({ error: 'Không thể xóa quyền truy cập' }, { status: 500 });
  }
}
