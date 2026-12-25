import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Bookmark } from '@/models/Bookmark';
import { getReadingBookmarks } from '@/lib/bookmarks';
import { canViewPost, type PostContext, type ChapterContext } from '@/lib/permissions';
import { logApiError } from '@/lib/telegramLogger';

export async function POST(request: NextRequest) {
    try {
        const user = await getAuthUser(request);
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        let jsonBody;
        try {
          jsonBody = await request.json();
        } catch {
          // Body không phải JSON hợp lệ là lỗi của client (400), không phải lỗi hệ thống (500)
          return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
        }
        const { postId, chapterIndex = 0, currentPage, totalPages } = jsonBody;
        const { ObjectId } = await import('mongodb');
        if (
            !postId ||
            typeof postId !== 'string' ||
            !ObjectId.isValid(postId) ||
            typeof currentPage !== 'number' ||
            !Number.isInteger(currentPage) ||
            currentPage < 0 ||
            currentPage > 100_000 ||
            typeof totalPages !== 'number' ||
            !Number.isInteger(totalPages) ||
            totalPages < 0 ||
            totalPages > 100_000 ||
            typeof chapterIndex !== 'number' ||
            !Number.isInteger(chapterIndex) ||
            chapterIndex < 0 ||
            chapterIndex > 10_000
        ) {
            return NextResponse.json({ error: 'Missing or invalid required fields' }, { status: 400 });
        }
        const normalizedChapterIndex = chapterIndex;
        await connectDB();
        const { Post } = await import('@/models/Post');
        const post = await Post.findById(postId).select('accessType sharedWith chapters').lean();
        if (!post) {
            return NextResponse.json({ error: 'Post not found' }, { status: 404 });
        }
        const decision = canViewPost(user, post as PostContext);
        if (!decision.allowed) {
            return NextResponse.json({ error: decision.message || 'Forbidden' }, { status: 403 });
        }
        if (Array.isArray(post.chapters) && post.chapters.length > 0) {
            const targetChapter = post.chapters[normalizedChapterIndex];
            if (!targetChapter) {
                return NextResponse.json({ error: 'Invalid chapter index' }, { status: 400 });
            }
            const { canViewChapter } = await import('@/lib/permissions');
            const chapDecision = canViewChapter(user, post as PostContext, targetChapter as ChapterContext);
            if (!chapDecision.allowed) {
                return NextResponse.json({ error: chapDecision.message || 'Forbidden' }, { status: 403 });
            }
        }
        const bookmark = await Bookmark.findOneAndUpdate(
            { userId: user.id, postId },
            { chapterIndex: normalizedChapterIndex, currentPage, totalPages },
            { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );
        return NextResponse.json(bookmark);
    } catch (error) {
        console.error('Error saving bookmark:', error);
        void logApiError({
            module: '[POST] /api/bookmarks',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
export async function GET(request: NextRequest) {
    try {
        const user = await getAuthUser(request);
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        return NextResponse.json(await getReadingBookmarks(user));
    } catch (error) {
        console.error('Error fetching bookmarks:', error);
        void logApiError({
            module: '[GET] /api/bookmarks',
            error,
            request,
            statusCode: 500,
        });
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
