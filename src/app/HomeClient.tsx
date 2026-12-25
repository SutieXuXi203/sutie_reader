'use client';
import { useState, useEffect, useCallback, useDeferredValue, useMemo, Suspense, useRef, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import {
  AnimatedBookOpen, AnimatedBookmarkCheck
} from '@/components/animate-ui/icons/AnimateIcon';
import { 
  ChevronRight, 
  Search, 
  X, 
  Sparkles, 
  Calendar, 
  Clock, 
  ArrowDownAZ, 
  ArrowUpAZ 
} from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { motion, AnimatePresence } from 'motion/react';
import { usePreloader } from '@/providers/PreloaderContext';
import { useThumbnailBlur } from '@/providers/ThumbnailBlurProvider';
import { ThumbnailBlurToggle } from '@/components/ThumbnailBlurToggle';
import Link from 'next/link';
import Image from 'next/image';
import { cn, getOptimizedImageUrl, normalizeSearchText } from '@/lib/utils';
import { PostCard } from '@/components/PostCard';
import type { UpdatedPostPayload } from '@/components/EditPostForm';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/Pagination';
import { TypewriterPlaceholder } from '@/components/TypewriterPlaceholder';
import { useSearchParams } from 'next/navigation';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const AuthDialog = dynamic(() => import('@/components/AuthDialog').then(m => ({ default: m.AuthDialog })), { ssr: false });

type SortOption = 'newest' | 'oldest' | 'recently' | 'a-z' | 'z-a';

const APPLE_EASE = [0.16, 1, 0.3, 1] as const;
const TACTILE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

const SORT_CONFIG: Record<SortOption, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  'newest': { label: 'Mới nhất', icon: Sparkles },
  'recently': { label: 'Mới cập nhật', icon: Clock },
  'oldest': { label: 'Cũ nhất', icon: Calendar },
  'a-z': { label: 'Tên A–Z', icon: ArrowDownAZ },
  'z-a': { label: 'Tên Z–A', icon: ArrowUpAZ },
};

interface Post {
  _id: string;
  title: string;
  description?: string;
  tags?: string[];
  content?: string;
  images: string[];
  chapters?: Array<{
    title: string;
    chapterNumber: number;
    content: string;
    images: string[];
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

interface BookmarkItem {
  _id: string;
  postId: string;
  chapterIndex?: number;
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

let cachedPosts: Post[] = [];
let cachedPostsKey = '';
let cachedBookmarks: BookmarkItem[] = [];
let cachedBookmarksKey = '';
let cachedTags: { _id: string; name: string }[] = [];
let lastFetchTime = 0;
// Payload SSR đã dùng: khi quay lại bằng nút Back, router trả đúng object cũ nên bookmark trong đó có thể đã lỗi thời
const consumedBookmarkPayloads = new WeakSet<BookmarkItem[]>();

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 10_000
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Request failed with ${response.status}`);
    }

    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

const subscribeNoop = () => () => {};

function readSavedHomePage(): number {
  if (typeof window === 'undefined') return 1;
  const saved = sessionStorage.getItem('homePage');
  const parsed = saved ? parseInt(saved, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

async function loadPostsFromApi(): Promise<Post[]> {
  const requestOptions: RequestInit = {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  };
  try {
    return await fetchJsonWithTimeout<Post[]>('/api/posts', requestOptions);
  } catch (firstError) {
    console.warn('Retrying posts fetch:', firstError);
    return await fetchJsonWithTimeout<Post[]>('/api/posts?retry=1', requestOptions);
  }
}

async function loadTagsFromApi(): Promise<{ _id: string; name: string }[]> {
  return fetchJsonWithTimeout<{ _id: string; name: string }[]>('/api/tags', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
}

interface HomeContentProps {
  initialPosts?: Post[];
  initialTags?: { _id: string; name: string }[];
  /** `undefined` khi server chưa lấy được: client sẽ tự tải qua `GET /api/bookmarks`. */
  initialBookmarks?: BookmarkItem[];
}

function HomeContent({ initialPosts = [], initialTags = [], initialBookmarks }: HomeContentProps) {
  const { user, isLoading: isAuthLoading, isAdmin } = useAuth();
  const { isPreloading } = usePreloader();
  const shouldAutoOpenAuth = !isPreloading && !isAuthLoading && !user;
  const [prevAuthSync, setPrevAuthSync] = useState({ user, shouldAutoOpenAuth });
  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(shouldAutoOpenAuth);

  if (prevAuthSync.user !== user || prevAuthSync.shouldAutoOpenAuth !== shouldAutoOpenAuth) {
    setPrevAuthSync({ user, shouldAutoOpenAuth });
    if (user) {
      setIsAuthDialogOpen(false);
    } else if (shouldAutoOpenAuth) {
      setIsAuthDialogOpen(true);
    }
  }

  const { blurMode } = useThumbnailBlur();
  const currentCacheKey = user ? `${user.id}:${user.role}` : ':guest';
  const initialPostState =
    cachedPosts.length > 0 && cachedPostsKey === currentCacheKey
      ? cachedPosts
      : initialPosts;
  const initialTagState = cachedTags.length > 0 ? cachedTags : initialTags;
  const [freshBookmarks] = useState(() =>
    user?.id && initialBookmarks && !consumedBookmarkPayloads.has(initialBookmarks) ? initialBookmarks : undefined
  );
  const initialBookmarkState =
    freshBookmarks ?? (user?.id && cachedBookmarksKey === currentCacheKey ? cachedBookmarks : []);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(initialBookmarkState);
  const [posts, setPosts] = useState<Post[]>(initialPostState);
  const [standaloneTags, setStandaloneTags] = useState<{ _id: string; name: string }[]>(initialTagState);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('newest');
  const savedPage = useSyncExternalStore(subscribeNoop, readSavedHomePage, () => 1);
  const [pageOverride, setPageOverride] = useState<number | null>(null);
  const currentPage = pageOverride ?? savedPage;
  // Nút phân trang và ô sắp xếp phản hồi ngay, 12 thẻ mới được dựng ở lượt render ưu tiên thấp để không giữ luồng chính
  const deferredPage = useDeferredValue(currentPage);
  const deferredSortOption = useDeferredValue(sortOption);

  const setCurrentPage = useCallback((page: number | ((prev: number) => number)) => {
    setPageOverride(prev => {
      const current = prev ?? readSavedHomePage();
      const next = typeof page === 'function' ? page(current) : page;
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('homePage', next.toString());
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
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(initialPostState.length === 0);

  const searchParams = useSearchParams();
  const tagParam = searchParams.get('tag');
  const userId = user?.id;

  useEffect(() => {
    if (initialPosts.length > 0 && cachedPosts.length === 0) {
      cachedPosts = initialPosts;
      cachedPostsKey = currentCacheKey;
      lastFetchTime = Date.now();
    }
    if (initialTags.length > 0 && cachedTags.length === 0) {
      cachedTags = initialTags;
    }
  }, [initialPosts, initialTags, currentCacheKey]);

  const removeBookmark = useCallback(async (postId: string) => {
    try {
      await fetch(`/api/bookmarks/${postId}`, { method: 'DELETE' });
      setBookmarks((prev) => {
        const next = prev.filter((b) => b.postId !== postId);
        cachedBookmarks = next;
        return next;
      });
    } catch (error) {
      console.error('Lỗi khi xóa bookmark:', error);
    }
  }, []);

  const fetchPosts = useCallback(async (force = false, forCacheKey?: string) => {
    const resolvedKey = forCacheKey ?? currentCacheKey;
    if (!force && cachedPosts.length > 0 && cachedPostsKey === resolvedKey && Date.now() - lastFetchTime < 60000) {
      setPosts(cachedPosts);
      setIsLoading(false);
      return;
    }
    try {
      if (force || cachedPosts.length === 0) {
        setIsLoading(true);
      }

      const data = await loadPostsFromApi();
      cachedPosts = data;
      cachedPostsKey = resolvedKey;
      lastFetchTime = Date.now();
      setPosts(data);
    } catch (error) {
      console.error('Lỗi khi tải bài viết:', error);
    } finally {
      setIsLoading(false);
    }
  }, [currentCacheKey]);

  const prevUserIdRef = useRef<string | undefined>(userId);
  const userRole = user?.role;
  const prevUserRoleRef = useRef<string | undefined>(userRole);
  const isInitialMount = useRef(true);

  const [prevUserSync, setPrevUserSync] = useState({ userId, userRole });
  if (prevUserSync.userId !== userId || prevUserSync.userRole !== userRole) {
    setPrevUserSync({ userId, userRole });
    setBookmarks([]);
    if (userId) {
      setIsLoading(true);
    } else {
      if (initialPosts.length > 0) {
        setPosts(initialPosts);
        setStandaloneTags(initialTags);
        setIsLoading(false);
      } else {
        setIsLoading(true);
      }
    }
  }

  useEffect(() => {
    let cancelled = false;

    const loadBookmarks = async (expectedKey: string) => {
      try {
        const res = await fetch('/api/bookmarks');
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (!cancelled) {
            cachedBookmarks = data;
            cachedBookmarksKey = expectedKey;
            setBookmarks(data);
          }
        }
      } catch (error) {
        console.error('Lỗi khi tải bookmarks:', error);
      }
    };

    const loadPosts = async (resolvedKey: string) => {
      try {
        const data = await loadPostsFromApi();
        cachedPosts = data;
        cachedPostsKey = resolvedKey;
        lastFetchTime = Date.now();
        if (!cancelled) setPosts(data);
      } catch (error) {
        console.error('Lỗi khi tải bài viết:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    const loadTags = async () => {
      try {
        const data = await loadTagsFromApi();
        cachedTags = data;
        if (!cancelled) setStandaloneTags(data);
      } catch (error) {
        console.error('Lỗi khi tải tags:', error);
      }
    };

    if (isInitialMount.current) {
      isInitialMount.current = false;
      prevUserIdRef.current = userId;
      prevUserRoleRef.current = userRole;
      if (userId && freshBookmarks) {
        consumedBookmarkPayloads.add(freshBookmarks);
        cachedBookmarks = freshBookmarks;
        cachedBookmarksKey = currentCacheKey;
      } else if (userId) {
        void loadBookmarks(currentCacheKey);
      } else {
        cachedBookmarks = [];
        cachedBookmarksKey = '';
      }
      if (initialPostState.length === 0) {
        void loadPosts(currentCacheKey);
        void loadTags();
      }
      return () => {
        cancelled = true;
      };
    }

    const userChanged = prevUserIdRef.current !== userId;
    const roleChanged = prevUserRoleRef.current !== userRole;

    if (userChanged || roleChanged) {
      prevUserIdRef.current = userId;
      prevUserRoleRef.current = userRole;
      cachedPosts = [];
      cachedPostsKey = '';
      cachedBookmarks = [];
      cachedBookmarksKey = '';
      lastFetchTime = 0;
      if (userId) {
        void loadBookmarks(currentCacheKey);
        void loadPosts(currentCacheKey);
      } else {
        if (initialPosts.length === 0) {
          void loadPosts(currentCacheKey);
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [userId, userRole, initialPosts.length, initialPostState.length, currentCacheKey, freshBookmarks]);

  const [prevInitialPosts, setPrevInitialPosts] = useState(initialPosts);
  if (prevInitialPosts !== initialPosts) {
    setPrevInitialPosts(initialPosts);
    if (initialPosts.length > 0) {
      setPosts(initialPosts);
      setIsLoading(false);
    }
  }

  const [prevTagParam, setPrevTagParam] = useState(tagParam);
  if (prevTagParam !== tagParam) {
    setPrevTagParam(tagParam);
    setSearchTerm(tagParam || '');
  }

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setCurrentPage(1);
  }, [searchTerm, setCurrentPage]);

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

  const filteredPosts = useMemo(() => {
    const basePosts = normalizedSearch
      ? searchablePosts
          .filter((item) => item.searchText.includes(normalizedSearch))
          .map((item) => item.post)
      : [...posts];

    return basePosts.sort((a, b) => {
      switch (deferredSortOption) {
        case 'newest':
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'oldest':
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'recently':
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        case 'a-z':
          return a.title.localeCompare(b.title);
        case 'z-a':
          return b.title.localeCompare(a.title);
        default:
          return 0;
      }
    });
  }, [normalizedSearch, posts, searchablePosts, deferredSortOption]);

  const totalPages = Math.ceil(filteredPosts.length / itemsPerPage);
  const clampedPage = Math.max(1, Math.min(currentPage, Math.max(1, totalPages)));
  const listPage = Math.max(1, Math.min(deferredPage, Math.max(1, totalPages)));
  const paginatedPosts = filteredPosts.slice(
    (listPage - 1) * itemsPerPage,
    listPage * itemsPerPage
  );

  const availableTags = useMemo(() => {
    const postTags = posts.flatMap((post) => post.tags || []);
    const standaloneNames = standaloneTags.map((tag) => tag.name);
    return Array.from(new Set([...postTags, ...standaloneNames])).filter(Boolean);
  }, [posts, standaloneTags]);

  const handlePostDeleted = useCallback((postId: string) => {
    const newPosts = posts.filter((post) => post._id !== postId);
    cachedPosts = newPosts;
    setPosts(newPosts);
  }, [posts]);

  const handlePostUpdated = useCallback((updatedPost?: UpdatedPostPayload | null) => {
    if (updatedPost && updatedPost._id) {
      setPosts((prev) => {
        const next = prev.map((p) => {
          if (p._id !== updatedPost._id) return p;
          return {
            ...p,
            title: updatedPost.title ?? p.title,
            description: updatedPost.description ?? p.description,
            tags: updatedPost.tags ?? p.tags,
            author: updatedPost.author ?? p.author,
            translator: updatedPost.translator ?? p.translator,
            accessType: updatedPost.accessType ?? p.accessType,
            updatedAt: updatedPost.updatedAt ?? new Date().toISOString(),
            chapterCount: updatedPost.chapterCount ?? p.chapterCount,
            chapters: updatedPost.chapters ?? p.chapters,
            images:
              Array.isArray(updatedPost.images) && updatedPost.images.length > 0
                ? [updatedPost.images[0]]
                : p.images,
          };
        });
        cachedPosts = next;
        return next;
      });
    }
    void fetchPosts(true);
  }, [fetchPosts]);

  if (isAuthLoading) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2, ease: APPLE_EASE }}
        className="fixed inset-0 z-40 bg-black flex items-center justify-center"
      >
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
      </motion.div>
    );
  }

  if (!user) {
    return (
      <main
        id="main-content"
        className="fixed inset-0 z-40 bg-white dark:bg-black flex items-center justify-center select-none transition-colors duration-200 cursor-default"
        onClick={() => {
          if (!isAuthDialogOpen && !isPreloading) setIsAuthDialogOpen(true);
        }}
      >
        <h1 className="sr-only">Sutie Reader — Đăng nhập để đọc truyện</h1>
        {/* Background kẻ caro đặc trưng của dự án đồng đều, không bị lệch sáng */}
        <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,var(--primary)_1px,transparent_0)] bg-[size:28px_28px] opacity-[0.08] dark:opacity-[0.07]" />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--foreground)_1px,transparent_1px),linear-gradient(var(--foreground)_1px,transparent_1px)] bg-[size:180px_180px] opacity-[0.05] dark:opacity-[0.055]" />
        </div>

        {/* Hiển thị trực tiếp popup đăng nhập / đăng ký trên màn hình */}
        <AuthDialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen} showCloseButton={false} />
      </main>
    );
  }

  return (
    <div className="min-h-screen text-foreground relative selection:bg-primary/30 selection:text-primary-foreground dark:selection:bg-primary/20 pt-20 pb-0 flex flex-col justify-between">
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex-1">

        <main id="main-content" className="space-y-8">

          {user && bookmarks.length > 0 && (
            <div className="enter-up enter-up-8 enter-up-section border border-border rounded-[8px] bg-card p-5 md:p-6 shadow-sm">
              <div className="enter-up flex items-center gap-2 mb-4">
                <AnimatedBookmarkCheck className="w-4 h-4 text-primary" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">Đang đọc dở</h2>
              </div>

              <div className="flex gap-4 overflow-x-auto -mt-1 pt-1 pb-2 no-scrollbar">
                <AnimatePresence initial={false}>
                {bookmarks.map((bm, index) => {
                  const progress = bm.totalPages > 1 ? ((bm.currentPage) / (bm.totalPages - 1)) * 100 : 100;
                  return (
                    <motion.div
                      key={bm._id}
                      layout="position"
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.16, ease: APPLE_EASE } }}
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.985 }}
                      transition={{ duration: 0.24, delay: Math.min(index, 6) * 0.03, ease: APPLE_EASE }}
                      className="group relative flex-shrink-0 w-[240px] sm:w-[280px] xl:w-[calc((100%-3rem)/4)] bg-card border border-border rounded-[8px] overflow-hidden hover:border-primary/50 transition-[border-color,box-shadow] shadow-sm"
                    >
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.88 }}
                        transition={TACTILE_SPRING}
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeBookmark(bm.postId); }}
                        className="absolute top-2 right-2 z-10 w-7 h-7 md:top-2.5 md:right-2.5 md:w-6 md:h-6 rounded-full bg-black/60 text-white/80 hover:text-white hover:bg-destructive/80 flex items-center justify-center opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer border-0"
                        title="Bỏ đánh dấu"
                        aria-label="Bỏ đánh dấu"
                      >
                        <X className="w-3.5 h-3.5 md:w-2.5 md:h-2.5" />
                      </motion.button>

                      <Link href={`/posts/${bm.postId}`} prefetch={false} className="block">
                        <div className="relative h-32 bg-secondary/30 overflow-hidden">
                          {/* Khi màn hình chờ còn che trang, chỉ tải bìa trong khung nhìn để không tranh băng thông làm nó tắt muộn */}
                          {bm.post.images[0] && (index < 2 || !isPreloading) && (
                            <Image
                              src={getOptimizedImageUrl(bm.post.images[0])}
                              alt={bm.post.title}
                              fill
                              priority={index < 2}
                              className={cn(
                                "object-cover object-top group-hover:scale-105 transition-[transform,filter] duration-500",
                                blurMode === 'blur' && "blur-xl scale-110 brightness-90 saturate-75 group-hover:blur-none group-hover:brightness-100 group-hover:saturate-100"
                              )}
                              unoptimized
                            />
                          )}
                          {blurMode === 'cover' && bm.post.images[0] && (
                            <div className="absolute inset-0 z-[4] bg-black pointer-events-none">
                              <Image
                                src="/blurImg/blur.png"
                                alt="Ảnh bìa đã che"
                                fill
                                className="object-cover transition-transform duration-500 group-hover:scale-105"
                                unoptimized
                              />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                          <div className="absolute bottom-2 left-3 flex items-center gap-1 text-white text-[10px] font-bold">
                            <AnimatedBookOpen className="w-3 h-3" />
                            Chương {(bm.chapterIndex ?? 0) + 1} · Trang {bm.currentPage + 1}/{bm.totalPages}
                          </div>
                        </div>

                        <div className="p-3">
                          <h3 className="text-xs font-bold text-foreground line-clamp-1 mb-1">{bm.post.title}</h3>
                          <p className="text-[10px] text-muted-foreground mb-3">{bm.post.author}</p>
                          <div className="h-1 bg-secondary rounded-full overflow-hidden">
                            <div
                              className="h-full bg-primary rounded-full transition-all duration-300"
                              style={{ width: `${Math.min(progress, 100)}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-[9px] text-muted-foreground">{Math.round(progress)}% hoàn thành</span>
                            <span className="text-[9px] text-primary font-bold flex items-center gap-0.5 group-hover:gap-1 transition-all">
                              Đọc tiếp <ChevronRight className="w-3 h-3" />
                            </span>
                          </div>
                        </div>
                      </Link>
                    </motion.div>
                  );
                })}
                </AnimatePresence>
              </div>
            </div>
          )}

          {user && (
            <div className="enter-up enter-up-8 enter-up-section border border-border rounded-[8px] bg-card p-5 md:p-6 shadow-sm">
              <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between mb-6 gap-3.5 sm:gap-4 border-b border-border/50 pb-4">
                <div className="enter-up shrink-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-primary mb-1">Thư viện</p>
                  <h1 className="text-base sm:text-lg font-extrabold text-foreground font-sans">Danh sách truyện</h1>
                </div>

                <div className="enter-up w-full lg:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5" style={{ animationDelay: '40ms' }}>
                  <div className="relative group flex-1 sm:w-auto lg:w-[210px] xl:w-[240px] lg:flex-initial min-w-0">
                    <span className="pointer-events-none absolute left-2.5 sm:left-3 top-1/2 z-10 -translate-y-1/2 text-primary/80 transition-colors group-focus-within:text-primary">
                      <Search className="w-3.5 h-3.5" />
                    </span>
                    <Input
                      id="post-search"
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onFocus={() => setIsSearchFocused(true)}
                      onBlur={() => setIsSearchFocused(false)}
                      onCompositionStart={() => setIsSearchComposing(true)}
                      onCompositionEnd={() => setIsSearchComposing(false)}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="none"
                      autoComplete="off"
                      aria-label="Tìm truyện"
                      placeholder={isSearchFocused ? "Tìm theo tên truyện, tác giả…" : undefined}
                      className="h-8 rounded-[8px] pl-8 sm:pl-9 pr-7 sm:pr-8 text-xs border border-border/80 bg-secondary/60 hover:bg-secondary/80 text-foreground placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:ring-primary/20 shadow-xs transition-all w-full"
                    />
                    <TypewriterPlaceholder
                      visible={!searchTerm && !isSearchFocused}
                      className="left-8 sm:left-9 right-8 text-xs"
                      prefix="Tìm theo "
                      placeholders={[
                        'tên truyện…',
                        'tác giả…',
                        'dịch giả…',
                      ]}
                      typingSpeed={65}
                      deleteSpeed={35}
                      holdDuration={3000}
                      pauseDuration={900}
                    />
                    <AnimatePresence>
                      {searchTerm && (
                        <motion.button
                          key="search-clear-btn"
                          type="button"
                          initial={{ opacity: 0, scale: 0.75 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.75 }}
                          whileTap={{ scale: 0.85 }}
                          transition={{ duration: 0.15, ease: APPLE_EASE }}
                          onClick={() => setSearchTerm('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded-full hover:bg-muted/50 cursor-pointer"
                          title="Xóa từ khóa"
                        >
                          <X className="w-3.5 h-3.5" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>

                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 shrink-0">
                    <div className="w-full sm:w-[145px] md:w-[150px]">
                      <ThumbnailBlurToggle />
                    </div>

                    <div className="w-full sm:w-[145px] md:w-[150px]">
                      <Select
                      value={sortOption}
                      onValueChange={(val: SortOption | null) => {
                        if (val) {
                          setSortOption(val);
                          setCurrentPage(1);
                        }
                      }}
                    >
                      <SelectTrigger
                        size="sm"
                        className="!h-8 h-8 w-full rounded-[8px] bg-secondary/60 hover:bg-secondary/90 border border-border/80 hover:border-primary/40 text-xs text-foreground focus-visible:border-primary focus-visible:ring-primary/20 shadow-xs transition-all px-2 sm:px-2.5 py-0 flex items-center justify-between gap-1 cursor-pointer [&_svg]:size-3.5"
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                          {(() => {
                            const ActiveIcon = SORT_CONFIG[sortOption]?.icon || Sparkles;
                            return <ActiveIcon className="w-3.5 h-3.5 text-primary shrink-0" />;
                          })()}
                          <SelectValue placeholder="Sắp xếp">
                            {(val: SortOption | null) => (
                              <span className="truncate text-xs font-normal text-foreground block">
                                {val && SORT_CONFIG[val] ? SORT_CONFIG[val].label : 'Mới nhất'}
                              </span>
                            )}
                          </SelectValue>
                        </div>
                      </SelectTrigger>
                      <SelectContent
                        align="start"
                        alignItemWithTrigger={false}
                        className="rounded-[10px] border border-border bg-popover p-1 w-(--anchor-width) min-w-(--anchor-width) max-w-[calc(100vw-2rem)] shadow-2xl z-50"
                      >
                        <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                          Sắp xếp theo
                        </div>
                        {(Object.keys(SORT_CONFIG) as SortOption[]).map((key) => {
                          const item = SORT_CONFIG[key];
                          const ItemIcon = item.icon;
                          const isSelected = sortOption === key;
                          return (
                            <SelectItem
                              key={key}
                              value={key}
                              className={cn(
                                "flex items-center gap-2.5 rounded-[6px] py-1.5 pl-2.5 pr-8 text-xs cursor-pointer transition-colors my-0.5 font-medium",
                                isSelected
                                  ? "bg-primary/15 text-primary"
                                  : "text-foreground hover:bg-accent hover:text-accent-foreground"
                              )}
                            >
                              <ItemIcon className={cn("w-3.5 h-3.5 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} />
                              <span className="truncate">{item.label}</span>
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>

              {isLoading ? (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 sm:gap-4 animate-pulse">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="bg-card border border-border rounded-[8px] h-56 sm:h-64 animate-pulse shadow-sm" />
                  ))}
                </div>
              ) : filteredPosts.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, ease: APPLE_EASE }}
                  className="text-center py-20 px-6 bg-card border border-border rounded-[8px]"
                >
                  <p className="text-muted-foreground text-sm">
                    {!isAdmin ? 'Không tìm thấy truyện. Hãy thử từ khóa khác hoặc xóa bộ lọc.' : 'Không tìm thấy truyện. Hãy kiểm tra bộ lọc hoặc tạo truyện mới.'}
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
                          // Có "Đang đọc dở" ở trên thì bìa của mục đó mới là ảnh đầu trang; danh sách bên dưới tải theo lazy mặc định
                          priority={index < 4 && bookmarks.length === 0}
                          // Màn hình chờ đợi sự kiện `load`: bìa ngoài khung nhìn đầu tiên tải sau để nó tắt sớm hơn trên mạng chậm
                          deferCover={isPreloading && index >= 4}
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
            </div>
          )}

        </main>
      </div>


      {isAuthDialogOpen && (
        <AuthDialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen} />
      )}
    </div>
  );
}

export default function HomeClient(props: HomeContentProps) {
  return (
    <Suspense fallback={
      <div className="min-h-screen text-foreground flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    }>
      <HomeContent {...props} />
    </Suspense>
  );
}
