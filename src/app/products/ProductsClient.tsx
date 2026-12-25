'use client';
import { useState, useEffect, useDeferredValue, useMemo, useCallback, useRef, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Lock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/Pagination';
import { PostCard } from '@/components/PostCard';
import type { UpdatedPostPayload } from '@/components/EditPostForm';
import { useAuth } from '@/providers/AuthContext';
import dynamic from 'next/dynamic';
import { Input } from '@/components/ui/input';
import { normalizeSearchText } from '@/lib/utils';
import { motion } from 'motion/react';

const APPLE_EASE = [0.16, 1, 0.3, 1] as const;
const TACTILE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

const subscribeNoop = () => () => {};

function readSavedProductsPage(): number {
    if (typeof window === 'undefined') return 1;
    const saved = sessionStorage.getItem('productsPage');
    const parsed = saved ? parseInt(saved, 10) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function readUrlTag(): string {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('tag') || '';
}


const AuthDialog = dynamic(() => import('@/components/AuthDialog').then(m => ({ default: m.AuthDialog })), { ssr: false });
const CreatePostForm = dynamic(() => import('@/components/CreatePostForm').then(m => ({ default: m.CreatePostForm })), { ssr: false });

interface Post {
    _id: string;
    title: string;
    description?: string;
    tags?: string[];
    content?: string;
    images: string[];
    chapters?: Array<{
        title?: string;
        chapterNumber?: number;
        translator?: string;
    }>;
    chapterCount?: number;
    author: string;
    translator?: string;
    accessType?: 'restricted' | 'public';
    createdAt: string;
    updatedAt: string;
    accessibleChapterNumbers?: number[];
    accessibleChapterLabel?: string;
    isPartialAccess?: boolean;
}

export default function ProductsClient() {
    const [posts, setPosts] = useState<Post[]>([]);
    const urlTag = useSyncExternalStore(subscribeNoop, readUrlTag, () => '');
    const [searchTermOverride, setSearchTermOverride] = useState<string | null>(null);
    const searchTerm = searchTermOverride ?? urlTag;
    const setSearchTerm = useCallback((value: string) => {
        setSearchTermOverride(value);
    }, []);
    const savedPage = useSyncExternalStore(subscribeNoop, readSavedProductsPage, () => 1);
    const [pageOverride, setPageOverride] = useState<number | null>(null);
    const currentPage = pageOverride ?? savedPage;
    // Nút phân trang phản hồi ngay, 12 thẻ mới được dựng ở lượt render ưu tiên thấp để không giữ luồng chính
    const deferredPage = useDeferredValue(currentPage);

    const setCurrentPage = useCallback((page: number | ((prev: number) => number)) => {
        setPageOverride(prev => {
            const current = prev ?? readSavedProductsPage();
            const next = typeof page === 'function' ? page(current) : page;
            if (typeof window !== 'undefined') {
                sessionStorage.setItem('productsPage', next.toString());
            }
            return next;
        });
    }, []);

    const isFirstPageMount = useRef(true);
    useEffect(() => {
        if (isFirstPageMount.current) {
            isFirstPageMount.current = false;
            return;
        }
        if (typeof window !== 'undefined') {
            try {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch {
                window.scrollTo(0, 0);
            }
        }
    }, [deferredPage]);

    const itemsPerPage = 12;
    const [isSearchComposing, setIsSearchComposing] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    const { user, isLoading: isAuthLoading, isAdmin } = useAuth();
    const router = useRouter();

    useEffect(() => {
        if (!isAuthLoading && !isAdmin) {
            router.replace('/');
        }
    }, [isAuthLoading, isAdmin, router]);



    const [standaloneTags, setStandaloneTags] = useState<{ _id: string, name: string }[]>([]);

    const fetchPosts = useCallback(async () => {
        try {
            setIsLoading(true);
            const response = await fetch('/api/posts', { credentials: 'same-origin' });
            if (response.ok) {
                const data = await response.json();
                setPosts(data);
            }
        } catch (error) {
            console.error('Lỗi khi tải bài viết:', error);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isAuthLoading || !isAdmin) return;
        let cancelled = false;

        const loadInitialData = async () => {
            const loadPosts = async () => {
                try {
                    const response = await fetch('/api/posts', { credentials: 'same-origin' });
                    if (response.ok && !cancelled) {
                        const data = await response.json();
                        if (!cancelled) setPosts(data);
                    }
                } catch (error) {
                    console.error('Lỗi khi tải bài viết:', error);
                } finally {
                    if (!cancelled) setIsLoading(false);
                }
            };

            const loadTags = async () => {
                try {
                    const response = await fetch('/api/tags', { credentials: 'same-origin' });
                    if (response.ok && !cancelled) {
                        const data = await response.json();
                        if (!cancelled) setStandaloneTags(data);
                    }
                } catch (error) {
                    console.error('Lỗi khi tải tags:', error);
                }
            };

            await Promise.all([loadPosts(), loadTags()]);
        };

        void loadInitialData();
        return () => {
            cancelled = true;
        };
    }, [isAuthLoading, isAdmin]);

    const isFirstRender = useRef(true);
    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        setCurrentPage(1);
    }, [searchTerm, setCurrentPage]);

    const handlePostDeleted = useCallback((postId: string) => {
        setPosts((prev) => prev.filter((post) => post._id !== postId));
    }, []);

    const handlePostUpdated = useCallback((updatedPost?: UpdatedPostPayload | null) => {
        if (updatedPost && updatedPost._id) {
            setPosts((prev) =>
                prev.map((p) =>
                    p._id === updatedPost._id
                        ? {
                              ...p,
                              title: updatedPost.title ?? p.title,
                              description: updatedPost.description ?? p.description,
                              tags: updatedPost.tags ?? p.tags,
                              author: updatedPost.author ?? p.author,
                              translator: updatedPost.translator ?? p.translator,
                              accessType: updatedPost.accessType ?? p.accessType,
                              chapterCount: updatedPost.chapterCount ?? p.chapterCount,
                              chapters: updatedPost.chapters ?? p.chapters,
                              updatedAt: updatedPost.updatedAt ?? p.updatedAt,
                          }
                        : p
                )
            );
        }
        void fetchPosts();
    }, [fetchPosts]);

    const deferredSearchTerm = useDeferredValue(searchTerm);
    const normalizedSearch = normalizeSearchText(isSearchComposing ? '' : deferredSearchTerm);

    const searchablePosts = useMemo(
        () => posts.map((post) => ({
            post,
            searchText: normalizeSearchText(
                [post.title, post.description || '', post.author, post.translator || '', ...(post.tags || [])].join(' ')
            ),
        })),
        [posts]
    );

    const filteredPosts = useMemo(() => normalizedSearch
        ? searchablePosts
            .filter((item) => item.searchText.includes(normalizedSearch))
            .map((item) => item.post)
        : posts,
        [normalizedSearch, posts, searchablePosts]
    );

    const totalPages = Math.ceil(filteredPosts.length / itemsPerPage);
    const clampedPage = Math.max(1, Math.min(currentPage, Math.max(1, totalPages)));
    const listPage = Math.max(1, Math.min(deferredPage, Math.max(1, totalPages)));
    const paginatedPosts = filteredPosts.slice(
        (listPage - 1) * itemsPerPage,
        listPage * itemsPerPage
    );

    const availableTags = useMemo(() => {
        const postTags = posts.flatMap((post) => post.tags || []);
        const standaloneNames = standaloneTags.map(t => t.name);
        return Array.from(new Set([...postTags, ...standaloneNames])).filter(Boolean);
    }, [posts, standaloneTags]);
    
    const availableAuthors = useMemo(() => {
        const authors = posts.map(post => post.author?.trim()).filter(Boolean);
        return Array.from(new Set(authors)).sort((a, b) => a.localeCompare(b, 'vi'));
    }, [posts]);

    const availableTranslators = useMemo(() => {
        const translators = posts.map(post => post.translator?.trim()).filter(Boolean) as string[];
        return Array.from(new Set(translators)).sort((a, b) => a.localeCompare(b, 'vi'));
    }, [posts]);

    if (isAuthLoading || !isAdmin) {
        return (
            <div className="min-h-screen text-foreground flex items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
        );
    }

    return (
        <main id="main-content" className="min-h-screen text-foreground transition-colors pt-20 pb-0 flex flex-col justify-between">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex-1">

                {/* Posts Card Wrapper */}
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.26, ease: APPLE_EASE }}
                    className="border border-border rounded-[8px] bg-card/40 p-5 md:p-6 shadow-sm mt-8"
                >

                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-6 gap-4 border-b border-border/50 pb-4">
                        <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.24, ease: APPLE_EASE }}
                        >
                            <p className="text-xs font-bold uppercase tracking-wider text-primary mb-1">Danh mục</p>
                            <h1 className="text-base sm:text-lg font-extrabold text-foreground">Quản lý truyện</h1>
                        </motion.div>

                        <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.24, delay: 0.04, ease: APPLE_EASE }}
                            className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto"
                        >
                            {user && (
                                <div className="w-full sm:w-[240px] shrink-0">
                                    <div className="relative group">
                                        <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-primary/90 transition-colors group-focus-within:text-primary">
                                            <Search className="w-4 h-4" />
                                        </span>
                                        <Input
                                            id="post-search"
                                            type="text"
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            onCompositionStart={() => setIsSearchComposing(true)}
                                            onCompositionEnd={() => setIsSearchComposing(false)}
                                            spellCheck={false}
                                            autoCorrect="off"
                                            autoCapitalize="none"
                                            autoComplete="off"
                                            placeholder="Tìm theo tên truyện, tác giả…"
                                            className="h-8 rounded-[8px] pl-10 pr-3 text-xs border border-border/80 bg-secondary/60 hover:bg-secondary/80 text-foreground placeholder:text-muted-foreground/70 focus-visible:border-primary focus-visible:ring-primary/20 shadow-xs transition-all"
                                        />
                                    </div>
                                </div>
                            )}

                            {isAdmin && (
                                <motion.div
                                    whileHover={{ y: -1 }}
                                    whileTap={{ scale: 0.96 }}
                                    transition={TACTILE_SPRING}
                                    className="w-full sm:w-auto"
                                >
                                    <Button
                                        onClick={() => setIsCreateDialogOpen(true)}
                                        size="sm"
                                        className="rounded-[8px] flex items-center gap-1 bg-primary text-primary-foreground hover:bg-primary/90 border border-primary/20 text-[10px] h-8 font-bold w-full sm:w-auto justify-center"
                                    >
                                        <Plus className="w-3 h-3" />
                                        Tạo truyện
                                    </Button>
                                </motion.div>
                            )}
                        </motion.div>
                    </div>

                    {isLoading || isAuthLoading ? (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 sm:gap-4 animate-pulse">
                            {[1, 2, 3, 4, 5, 6].map((i) => (
                                <div key={i} className="bg-card border border-border rounded-[8px] h-56 sm:h-64 animate-pulse shadow-sm" />
                            ))}
                        </div>
                    ) : !user ? (
                        <motion.div
                            initial={{ opacity: 0, y: 10, scale: 0.985 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ duration: 0.26, ease: APPLE_EASE }}
                            className="flex flex-col items-center justify-center py-20 px-6 bg-card border border-border rounded-[8px] text-center shadow-lg group relative overflow-hidden"
                        >
                            <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent pointer-events-none" />
                            <div className="relative z-10 w-16 h-16 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-500">
                                <Lock className="w-8 h-8 text-primary group-hover:brightness-110 transition-colors group-hover:animate-bounce" />
                            </div>
                            <h3 className="relative z-10 text-xl font-bold text-foreground mb-2">Đăng nhập để xem danh sách</h3>
                            <p className="relative z-10 text-muted-foreground max-w-sm mb-8">
                                Hãy dùng tài khoản quản trị viên để quản lý truyện.
                            </p>
                            <motion.div whileTap={{ scale: 0.96 }} transition={TACTILE_SPRING} className="relative z-10">
                                <Button
                                    onClick={() => setIsAuthDialogOpen(true)}
                                    className="rounded-[8px] px-8 py-5 bg-primary text-primary-foreground hover:bg-primary/90 shadow-xl shadow-primary/20 text-base font-bold transition-all cursor-pointer"
                                >
                                    Đăng nhập
                                </Button>
                            </motion.div>
                        </motion.div>
                    ) : filteredPosts.length === 0 ? (
                        <motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.24, ease: APPLE_EASE }}
                            className="text-center py-20 px-6 bg-card border border-border rounded-[8px]"
                        >
                            <p className="text-muted-foreground text-sm">
                                Không tìm thấy truyện. Hãy thử từ khóa khác hoặc xóa bộ lọc.
                            </p>
                        </motion.div>
                    ) : (
                        <>
                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 sm:gap-4 auto-rows-max content-start">
                                {paginatedPosts.map((post, index) => (
                                    <div
                                        key={post._id}
                                        className="enter-up enter-up-10 h-full"
                                        style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }}
                                    >
                                        <PostCard
                                            post={post}
                                            onDelete={handlePostDeleted}
                                            onUpdate={handlePostUpdated}
                                            availableTags={availableTags}
                                            compact
                                            priority={index < 4}
                                        />
                                    </div>
                                ))}
                            </div>

                            <Pagination
                                className="mt-8"
                                page={clampedPage}
                                totalPages={totalPages}
                                onPageChange={setCurrentPage}
                            />
                        </>
                    )}
                </motion.div>
            </div>

            {isAuthDialogOpen && (
                <AuthDialog
                    open={isAuthDialogOpen}
                    onOpenChange={setIsAuthDialogOpen}
                />
            )}

            {isCreateDialogOpen && (
                <CreatePostForm
                    open={isCreateDialogOpen}
                    onOpenChange={setIsCreateDialogOpen}
                    onPostCreated={fetchPosts}
                    availableTags={availableTags}
                    availableAuthors={availableAuthors}
                    availableTranslators={availableTranslators}
                />
            )}


        </main>
    );
}
