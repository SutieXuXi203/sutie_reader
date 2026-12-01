'use client';

import { useState, useMemo, memo } from 'react';
import Image from 'next/image';
import { Pagination } from '@/components/Pagination';
import { FileText, Pencil, Trash2, Loader2, Tag, Globe, Lock, Share2 } from 'lucide-react';
import { getOptimizedImageUrl } from '@/lib/utils';
import { useIsDesktop } from '@/hooks/use-media-query';
import { Post } from '../types';

const DATE_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
});

function formatShortDate(value: string): string {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : DATE_FORMATTER.format(d);
}

interface PostsTabProps {
    isActive: boolean;
    posts: Post[];
    isLoading: boolean;
    searchQuery: string;
    onSearchTagClick: (tag: string) => void;
    availablePostTags: string[];
    onEditPost: (post: Post) => void;
    onDeletePost: (post: Post) => void;
    onOpenShareDialog: (post: { id: string; title: string }) => void;
    page?: number;
    onPageChange?: (page: number) => void;
    perPage?: number | 'all';
    onPerPageChange?: (perPage: number | 'all') => void;
}

export const PostsTab = memo(
    function PostsTab({
        isActive,
        posts,
        isLoading,
        searchQuery,
        onSearchTagClick,
        availablePostTags,
        onEditPost,
        onDeletePost,
        onOpenShareDialog,
        page: controlledPage,
        onPageChange,
        perPage: controlledPerPage,
        onPerPageChange,
    }: PostsTabProps) {
        const isDesktop = useIsDesktop();
        const [internalPage, setInternalPage] = useState(1);
        const [internalPerPage, setInternalPerPage] = useState<number | 'all'>(15);

        const postsPage = controlledPage ?? internalPage;
        const setPostsPage = onPageChange ?? setInternalPage;
        const postsPerPage = controlledPerPage ?? internalPerPage;
        const setPostsPerPage = onPerPageChange ?? setInternalPerPage;

        const lowercaseSearch = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery]);

        const indexedPosts = useMemo(
            () =>
                posts.map((post) => ({
                    post,
                    formattedDate: formatShortDate(post.createdAt),
                    searchText: [
                        post.title,
                        post.author,
                        post.translator || '',
                        ...(post.tags || []),
                    ]
                        .join(' ')
                        .toLowerCase(),
                })),
            [posts]
        );

        const filteredPosts = useMemo(() => {
            if (!lowercaseSearch) return indexedPosts;
            return indexedPosts.filter((item) => item.searchText.includes(lowercaseSearch));
        }, [indexedPosts, lowercaseSearch]);

        const totalPostsPages = useMemo(() => {
            if (postsPerPage === 'all') return 1;
            return Math.max(1, Math.ceil(filteredPosts.length / postsPerPage));
        }, [filteredPosts.length, postsPerPage]);

        const activePage = Math.min(postsPage, totalPostsPages);

        const paginatedPosts = useMemo(() => {
            if (postsPerPage === 'all') return filteredPosts;
            return filteredPosts.slice((activePage - 1) * postsPerPage, activePage * postsPerPage);
        }, [filteredPosts, activePage, postsPerPage]);

        const isLargeList = paginatedPosts.length > 20;

        return (
            <div className={isActive ? 'space-y-4 sm:space-y-6' : 'hidden'} aria-hidden={!isActive}>
                {/* Tag List Banner */}
                {availablePostTags.length > 0 && (
                    <div className="bg-card p-3 sm:p-5 rounded-[8px] border border-border shadow-sm">
                        <h3 className="text-sm font-semibold text-neutral-800 dark:text-neutral-200 mb-3 flex items-center gap-2">
                            <Tag className="w-4 h-4 text-primary" />
                            Danh sách Tag đã sử dụng ({availablePostTags.length})
                        </h3>
                        <div className="flex flex-wrap gap-2 mt-3">
                            {availablePostTags.map((tag) => (
                                <button
                                    key={tag}
                                    type="button"
                                    onClick={() => onSearchTagClick(tag)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium bg-card text-primary border border-border hover:border-primary/60 dark:hover:border-primary/75 hover:text-primary transition-colors cursor-pointer"
                                    title={`Lọc bài viết theo thẻ: ${tag}`}
                                >
                                    #{tag}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Posts Content */}
                <div className="min-h-[360px] lg:min-h-[680px]">
                    {!isDesktop ? (
                        /* Mobile card view */
                        <div className="p-3 space-y-3">
                            {isLoading ? (
                                <div className="flex flex-col items-center justify-center rounded-[8px] border border-border/60 bg-card/40 px-4 py-12 text-center text-neutral-500">
                                    <Loader2 className="w-8 h-8 animate-spin mb-3 text-primary" />
                                    <p className="text-sm">Đang tải...</p>
                                </div>
                            ) : filteredPosts.length === 0 ? (
                                <div className="flex flex-col items-center justify-center rounded-[8px] border border-border/60 bg-card/40 px-4 py-12 text-center">
                                    <FileText className="w-10 h-10 mb-3 text-primary/80" />
                                    <p className="text-sm font-medium text-foreground/90">
                                        {searchQuery ? 'Không tìm thấy' : 'Chưa có bài viết'}
                                    </p>
                                </div>
                            ) : (
                                paginatedPosts.map(({ post, formattedDate }) => (
                                    <article
                                        key={post._id}
                                        style={isLargeList ? { contentVisibility: 'auto', containIntrinsicSize: '180px' } : undefined}
                                        className="rounded-[8px] border border-border/70 bg-card/75 p-3 shadow-sm"
                                    >
                                        <div className="flex gap-3">
                                            <div className="relative flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-card">
                                                {post.images[0] ? (
                                                    <Image
                                                        src={getOptimizedImageUrl(post.images[0])}
                                                        alt={post.title}
                                                        fill
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="object-cover object-top"
                                                        unoptimized
                                                    />
                                                ) : (
                                                    <FileText className="w-7 h-7 text-primary/80" />
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="mb-1 flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenShareDialog({ id: post._id, title: post.title })}
                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[10px] font-medium cursor-pointer transition-opacity hover:opacity-85 ${
                                                            post.accessType === 'public'
                                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                                                        }`}
                                                        title="Nhấn để thay đổi quyền truy cập & chia sẻ"
                                                    >
                                                        {post.accessType === 'public' ? (
                                                            <>
                                                                <Globe className="w-2.5 h-2.5" />
                                                                Công khai
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Lock className="w-2.5 h-2.5" />
                                                                Hạn chế
                                                            </>
                                                        )}
                                                    </button>
                                                </div>
                                                <p className="line-clamp-2 text-sm font-semibold leading-tight text-foreground">
                                                    {post.title}
                                                </p>
                                                {post.tags && post.tags.length > 0 ? (
                                                    <div className="mt-2 flex flex-wrap gap-1">
                                                        {post.tags.slice(0, 3).map((tag) => (
                                                            <span
                                                                key={`${post._id}-${tag}`}
                                                                className="inline-flex rounded-[8px] border border-border px-1.5 py-0.5 text-[10px] text-primary"
                                                            >
                                                                #{tag.toLowerCase()}
                                                            </span>
                                                        ))}
                                                        {post.tags.length > 3 && (
                                                            <span className="inline-flex rounded-[8px] border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground/80">
                                                                +{post.tags.length - 3}
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <p className="mt-1 text-xs text-muted-foreground/80">
                                                        Chưa gắn tag
                                                    </p>
                                                )}
                                                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
                                                    <span className="truncate">{post.author}</span>
                                                    <span className="text-right whitespace-nowrap">
                                                        {formattedDate}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="mt-3 grid grid-cols-3 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => onOpenShareDialog({ id: post._id, title: post.title })}
                                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[8px] border border-border bg-background/70 text-xs font-medium text-foreground/85 transition-colors hover:bg-secondary hover:text-primary cursor-pointer"
                                            >
                                                <Share2 className="w-4 h-4" />
                                                Chia sẻ
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onEditPost(post)}
                                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[8px] border border-border bg-background/70 text-xs font-medium text-foreground/85 transition-colors hover:bg-secondary hover:text-primary cursor-pointer"
                                            >
                                                <Pencil className="w-4 h-4" />
                                                Sửa
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeletePost(post)}
                                                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[8px] border border-border bg-background/70 text-xs font-medium text-foreground/85 transition-colors hover:bg-secondary hover:text-primary cursor-pointer"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                                Xóa
                                            </button>
                                        </div>
                                    </article>
                                ))
                            )}
                        </div>
                    ) : (
                        /* Desktop table view */
                        <div className="overflow-x-auto">
                            <table className="w-full text-center">
                                <thead>
                                    <tr className="text-xs font-medium text-muted-foreground border-b border-border">
                                        <th className="px-5 py-4 text-left border-r border-border/60 last:border-r-0">
                                            Bài viết
                                        </th>
                                        <th className="px-5 py-4 text-center border-r border-border/60 last:border-r-0">
                                            Hiển thị
                                        </th>
                                        <th className="px-5 py-4 text-center border-r border-border/60 last:border-r-0">
                                            Tác giả
                                        </th>
                                        <th className="px-5 py-4 text-center border-r border-border/60 last:border-r-0">
                                            Ngày tạo
                                        </th>
                                        <th className="px-5 py-4 text-center border-r border-border/60 last:border-r-0">
                                            Thao tác
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {isLoading ? (
                                        <tr>
                                            <td colSpan={5} className="px-5 py-16 text-center text-neutral-500">
                                                <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-primary" />
                                                <p className="text-sm">Đang tải...</p>
                                            </td>
                                        </tr>
                                    ) : filteredPosts.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="px-5 py-16 text-center">
                                                <div className="mx-auto flex w-fit flex-col items-center px-6 py-5">
                                                    <FileText className="w-10 h-10 mx-auto mb-3 text-primary/80" />
                                                    <p className="text-sm font-medium text-foreground/90">
                                                        {searchQuery ? 'Không tìm thấy' : 'Chưa có bài viết'}
                                                    </p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        paginatedPosts.map(({ post, formattedDate }) => (
                                            <tr
                                                key={post._id}
                                                style={isLargeList ? { contentVisibility: 'auto', containIntrinsicSize: '76px' } : undefined}
                                                className="group hover:bg-secondary/70 dark:hover:bg-primary/10 transition-colors"
                                            >
                                                <td className="px-5 py-4 text-left border-r border-border/40 last:border-r-0">
                                                    <div className="flex items-center justify-start gap-4">
                                                        <div className="relative w-12 h-12 rounded-[8px] overflow-hidden bg-card shrink-0">
                                                            {post.images[0] ? (
                                                                <Image
                                                                    src={getOptimizedImageUrl(post.images[0])}
                                                                    alt={post.title}
                                                                    fill
                                                                    loading="lazy"
                                                                    decoding="async"
                                                                    className="object-cover"
                                                                    unoptimized
                                                                />
                                                            ) : (
                                                                <FileText className="w-6 h-6 m-3 text-primary/80" />
                                                            )}
                                                        </div>
                                                        <div className="min-w-0 max-w-xs text-left">
                                                            <p className="text-sm font-medium text-foreground truncate">
                                                                {post.title}
                                                            </p>
                                                            {post.tags && post.tags.length > 0 ? (
                                                                <div className="mt-1 flex flex-wrap gap-1">
                                                                    {post.tags.slice(0, 3).map((tag) => (
                                                                        <span
                                                                            key={`${post._id}-${tag}`}
                                                                            className="inline-flex rounded-[8px] border border-border px-1.5 py-0.5 text-[10px] text-primary"
                                                                        >
                                                                            #{tag.toLowerCase()}
                                                                        </span>
                                                                    ))}
                                                                    {post.tags.length > 3 && (
                                                                        <span className="inline-flex rounded-[8px] border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground/80">
                                                                            +{post.tags.length - 3}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <p className="text-xs text-muted-foreground/80 mt-0.5">
                                                                    Chưa gắn tag
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-5 py-4 text-center border-r border-border/40 last:border-r-0 whitespace-nowrap">
                                                    <button
                                                        type="button"
                                                        onClick={() => onOpenShareDialog({ id: post._id, title: post.title })}
                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs font-medium cursor-pointer transition-opacity hover:opacity-85 ${
                                                            post.accessType === 'public'
                                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                                                        }`}
                                                        title="Nhấn để thay đổi quyền truy cập & chia sẻ"
                                                    >
                                                        {post.accessType === 'public' ? (
                                                            <>
                                                                <Globe className="w-3 h-3" />
                                                                Công khai
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Lock className="w-3 h-3" />
                                                                Hạn chế
                                                            </>
                                                        )}
                                                    </button>
                                                </td>
                                                <td className="px-5 py-4 text-sm text-foreground/90 text-center border-r border-border/40 last:border-r-0">
                                                    {post.author}
                                                </td>
                                                <td className="px-5 py-4 text-sm text-muted-foreground text-center whitespace-nowrap border-r border-border/40 last:border-r-0">
                                                    {formattedDate}
                                                </td>
                                                <td className="px-5 py-4 border-r border-border/40 last:border-r-0">
                                                    <div className="flex justify-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => onOpenShareDialog({ id: post._id, title: post.title })}
                                                            className="p-2 text-foreground/85 hover:text-primary dark:hover:text-primary/80 hover:bg-secondary/80 rounded-[8px] transition-colors cursor-pointer"
                                                            title="Chia sẻ & công khai"
                                                        >
                                                            <Share2 className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => onEditPost(post)}
                                                            className="p-2 text-foreground/85 hover:text-primary dark:hover:text-primary/80 hover:bg-secondary/80 rounded-[8px] transition-colors cursor-pointer"
                                                            title="Chỉnh sửa"
                                                        >
                                                            <Pencil className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => onDeletePost(post)}
                                                            className="p-2 text-foreground/85 hover:text-primary hover:bg-secondary/80 rounded-[8px] transition-colors cursor-pointer"
                                                            title="Xóa"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {/* Pagination */}
                    {filteredPosts.length > 0 && (
                        <div className="px-3 sm:px-5 py-3 border-t border-border/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                            <p className="text-xs text-muted-foreground">
                                {postsPerPage === 'all'
                                    ? `Hiển thị tất cả ${filteredPosts.length} bài viết`
                                    : `Trang ${activePage}/${totalPostsPages} • Hiển thị ${paginatedPosts.length}/${filteredPosts.length} bài viết`}
                            </p>
                            <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-end">
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <span>Số lượng:</span>
                                    <select
                                        value={postsPerPage}
                                        onChange={(e) => {
                                            const val = e.target.value === 'all' ? 'all' : Number(e.target.value);
                                            setPostsPerPage(val);
                                            setPostsPage(1);
                                        }}
                                        className="h-8 px-2 text-xs rounded-[8px] bg-secondary/80 border border-border text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
                                    >
                                        <option value={10}>10 / trang</option>
                                        <option value={15}>15 / trang</option>
                                        <option value={30}>30 / trang</option>
                                        <option value="all">Tất cả ({filteredPosts.length})</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    )}
                    {filteredPosts.length > 0 && postsPerPage !== 'all' && totalPostsPages > 1 && (
                        <div className="px-3 sm:px-5 pb-4">
                            <Pagination
                                page={activePage}
                                totalPages={totalPostsPages}
                                onPageChange={setPostsPage}
                            />
                        </div>
                    )}
                </div>
            </div>
        );
    },
    (prev, next) => {
        if (!prev.isActive && !next.isActive) return true;
        return (
            prev.isActive === next.isActive &&
            prev.posts === next.posts &&
            prev.isLoading === next.isLoading &&
            prev.searchQuery === next.searchQuery &&
            prev.availablePostTags === next.availablePostTags &&
            prev.page === next.page &&
            prev.perPage === next.perPage &&
            prev.onEditPost === next.onEditPost &&
            prev.onDeletePost === next.onDeletePost &&
            prev.onOpenShareDialog === next.onOpenShareDialog &&
            prev.onSearchTagClick === next.onSearchTagClick
        );
    }
);
