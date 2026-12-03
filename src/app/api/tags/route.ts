import { connectDB } from '@/lib/db';
import { Post } from '@/models/Post';
import { Tag } from '@/models/Tag';
import { NextRequest, NextResponse } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { tagSchema, updateTagSchema } from '@/lib/validations';
import { getApiCache, invalidateApiCache, setApiCache } from '@/lib/api-cache';
import { logApiError, logApiAction } from '@/lib/telegramLogger';
export const maxDuration = 60;
const TAGS_LIST_CACHE_KEY = 'tags:list';
const TAGS_LIST_CACHE_TTL_MS = 60_000;
const normalizeTag = (value: string): string => value.trim().replace(/\s+/g, ' ').toLowerCase();
const escapeRegExp = (str: string): string => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
type MongoDuplicateKeyError = Error & { code?: number };

export async function GET() {
    try {
        const cachedTags = await getApiCache<unknown[]>(TAGS_LIST_CACHE_KEY);
        if (cachedTags) {
            return NextResponse.json(cachedTags, {
                headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300', 'X-Sutie-Cache': 'HIT' },
            });
        }

        await connectDB();
        const tags = await Tag.find({}).sort({ name: 1 }).lean();
        await setApiCache(TAGS_LIST_CACHE_KEY, tags, TAGS_LIST_CACHE_TTL_MS);
        return NextResponse.json(tags, {
            headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300', 'X-Sutie-Cache': 'MISS' },
        });
    } catch (error) {
        console.error('Lỗi khi lấy danh sách tag:', error);
        void logApiError({
            module: '[GET] /api/tags',
            error,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Không thể lấy danh sách tag' }, { status: 500 });
    }
}
export async function POST(request: NextRequest) {
    try {
        if (!(await isAdmin(request))) {
            return NextResponse.json({ error: 'Bạn không có quyền thực hiện hành động này' }, { status: 403 });
        }
        await connectDB();
        let body;
        try {
          body = await request.json();
        } catch {
          // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
          return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
        }
        const parseResult = tagSchema.safeParse(body);
        if (!parseResult.success) {
            return NextResponse.json({ error: JSON.parse(parseResult.error.message)[0].message }, { status: 400 });
        }
        const { name } = parseResult.data;
        const normalizedName = normalizeTag(name);
        if (!normalizedName) {
            return NextResponse.json({ error: 'Tên tag không hợp lệ' }, { status: 400 });
        }
        if (normalizedName.length > 30) {
            return NextResponse.json({ error: 'Tag không được dài quá 30 ký tự.' }, { status: 400 });
        }
        const existingTag = await Tag.findOne({ name: normalizedName });
        if (existingTag) {
            return NextResponse.json({ error: 'Tag này đã tồn tại.' }, { status: 409 });
        }
        const newTag = await Tag.create({ name: normalizedName });
        await Promise.all([
            invalidateApiCache('tags:'),
            invalidateApiCache('posts:catalog'),
        ]);

        // Ghi nhận log tạo tag mới lên Telegram
        void logApiAction({
            module: 'Quản lý Thể loại (Tags)',
            action: 'Tạo thể loại / tag mới',
            request,
            details: { 'Tên thể loại': normalizedName },
            level: 'info',
        });

        return NextResponse.json({ message: 'Tạo tag thành công', tag: newTag }, { status: 201 });
    } catch (error) {
        const mongoError = error as MongoDuplicateKeyError;
        if (mongoError.code === 11000) {
            return NextResponse.json({ error: 'Tag này đã tồn tại.' }, { status: 409 });
        }
        console.error('Lỗi khi tạo tag:', error);
        void logApiError({
            module: '[POST] /api/tags',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Tạo tag không thành công' }, { status: 500 });
    }
}
export async function PUT(request: NextRequest) {
    try {
        if (!(await isAdmin(request))) {
            return NextResponse.json({ error: 'Bạn không có quyền thực hiện hành động này' }, { status: 403 });
        }
        await connectDB();
        let body;
        try {
          body = await request.json();
        } catch {
          // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
          return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
        }
        const parseResult = updateTagSchema.safeParse(body);
        if (!parseResult.success) {
            return NextResponse.json({ error: JSON.parse(parseResult.error.message)[0].message }, { status: 400 });
        }
        const { oldTag, newTag } = parseResult.data;
        const nOldTag = normalizeTag(oldTag);
        const nNewTag = normalizeTag(newTag);
        if (!nOldTag || !nNewTag) {
            return NextResponse.json(
                { error: 'Tên tag không hợp lệ.' },
                { status: 400 }
            );
        }
        if (nOldTag === nNewTag) {
            return NextResponse.json(
                { error: 'Tag mới không được giống tag cũ.' },
                { status: 400 }
            );
        }
        if (nNewTag.length > 30) {
            return NextResponse.json(
                { error: 'Tag không được dài quá 30 ký tự.' },
                { status: 400 }
            );
        }
        const currentTag = await Tag.findOne({ name: nOldTag });
        if (currentTag) {
            currentTag.name = nNewTag;
            await currentTag.save();
        } else {
            await Tag.updateOne({ name: nNewTag }, { $set: { name: nNewTag } }, { upsert: true });
        }
        // Một lệnh updateMany (pipeline) thay vì tải từng bài đầy đủ (kèm mọi chương/ảnh) rồi save() lần lượt:
        // bỏ tag cũ (không phân biệt hoa thường), thêm tag mới nếu bài chưa có, giữ nguyên thứ tự còn lại.
        const renameResult = await Post.collection.updateMany(
            { tags: { $regex: new RegExp(`^${escapeRegExp(nOldTag)}$`, 'i') } },
            [
                {
                    $set: {
                        tags: {
                            $let: {
                                vars: {
                                    kept: {
                                        $filter: { input: '$tags', as: 't', cond: { $ne: [{ $toLower: '$$t' }, nOldTag] } },
                                    },
                                },
                                in: {
                                    $cond: [
                                        { $in: [nNewTag, { $map: { input: '$$kept', as: 'k', in: { $toLower: '$$k' } } }] },
                                        '$$kept',
                                        { $concatArrays: ['$$kept', [nNewTag]] },
                                    ],
                                },
                            },
                        },
                        updatedAt: '$$NOW',
                    },
                },
            ]
        );
        const updatedCount = renameResult.modifiedCount;
        await Promise.all([
            invalidateApiCache('tags:'),
            invalidateApiCache('posts:'),
            invalidateApiCache('posts:catalog'),
        ]);

        // Ghi nhận log sửa tag lên Telegram
        void logApiAction({
            module: 'Quản lý Thể loại (Tags)',
            action: 'Đổi tên thể loại / tag',
            request,
            details: {
                'Tag cũ': nOldTag,
                'Tag mới': nNewTag,
                'Số bài viết bị ảnh hưởng': updatedCount,
            },
            level: 'info',
        });

        return NextResponse.json({ message: `Đã cập nhật tên tag đổi thành ${nNewTag}, và sửa trên ${updatedCount} bài viết.` });
    } catch (error) {
        const mongoError = error as MongoDuplicateKeyError;
        if (mongoError.code === 11000) {
            return NextResponse.json({ error: 'Tag mới đã tồn tại.' }, { status: 409 });
        }
        console.error('Lỗi khi sửa tag:', error);
        void logApiError({
            module: '[PUT] /api/tags',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Cập nhật tag không thành công' }, { status: 500 });
    }
}
export async function DELETE(request: NextRequest) {
    try {
        if (!(await isAdmin(request))) {
            return NextResponse.json({ error: 'Bạn không có quyền thực hiện hành động này' }, { status: 403 });
        }
        await connectDB();
        const url = new URL(request.url);
        const tagToRemove = url.searchParams.get('tag');
        if (!tagToRemove || typeof tagToRemove !== 'string') {
            return NextResponse.json(
                { error: 'Yêu cầu không hợp lệ. Cần cung cấp tag để xóa.' },
                { status: 400 }
            );
        }
        const nTag = normalizeTag(tagToRemove);
        if (!nTag) {
            return NextResponse.json(
                { error: 'Yêu cầu không hợp lệ. Cần cung cấp tag để xóa.' },
                { status: 400 }
            );
        }
        await Tag.deleteOne({ name: nTag });
        // Một lệnh updateMany với $pull thay vì tải từng bài đầy đủ rồi save() lần lượt
        const removeResult = await Post.collection.updateMany(
            { tags: { $regex: new RegExp(`^${escapeRegExp(nTag)}$`, 'i') } },
            {
                $pull: { tags: { $regex: new RegExp(`^${escapeRegExp(nTag)}$`, 'i') } },
                $currentDate: { updatedAt: true },
            } as never
        );
        const updatedCount = removeResult.modifiedCount;
        await Promise.all([
            invalidateApiCache('tags:'),
            invalidateApiCache('posts:'),
            invalidateApiCache('posts:catalog'),
        ]);

        // Ghi nhận log xóa tag lên Telegram
        void logApiAction({
            module: 'Quản lý Thể loại (Tags)',
            action: 'Xóa thể loại / tag',
            request,
            details: {
                'Tag đã xóa': nTag,
                'Số bài viết bị gỡ tag': updatedCount,
            },
            level: 'warn',
        });

        return NextResponse.json({ message: `Đã xóa tag và gỡ khỏi ${updatedCount} bài viết.` });
    } catch (error) {
        console.error('Lỗi khi xóa tag:', error);
        void logApiError({
            module: '[DELETE] /api/tags',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Xóa tag không thành công' }, { status: 500 });
    }
}
