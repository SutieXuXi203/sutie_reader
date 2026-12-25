'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AnimatedBookOpen,
  AnimatedArrowLeft,
  AnimatedArrowRight,
  AnimatedBookmark,
  AnimatedBookmarkCheck,
  AnimatedShieldAlert,
  AnimatedLock,
  AnimatedShare,
  AnimatedLanguages,
  AnimatedUser,
} from '@/components/animate-ui/icons/AnimateIcon';
import { Loader2, ChevronDown, Play, Pause, Settings, Check } from 'lucide-react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useAuth } from '@/providers/AuthContext';
import { cn } from '@/lib/utils';
import { notify } from '@/lib/notify';
import { ReaderImage } from '@/components/ReaderImage';
import { trackPostAccessAction } from '@/actions/postActions';
import { getChapterPageCount, resolveResumeTarget, type ReaderBookmark, type ResumeTarget } from '@/lib/readerResume';
import type { PageSize } from '@/components/ScrambledCanvas';
import { saveBookmarkAction, getBookmarkAction, deleteBookmarkAction } from '@/actions/bookmarkActions';

const AuthDialog = dynamic(() => import('@/components/AuthDialog').then(m => ({ default: m.AuthDialog })), { ssr: false });
const ShareDialog = dynamic(() => import('@/components/ShareDialog').then(m => ({ default: m.ShareDialog })), { ssr: false });

interface Chapter {
  _id?: string;
  title: string;
  chapterNumber: number;
  content: string;
  images: string[];
  translator?: string;
  accessType?: 'inherit' | 'restricted' | 'public';
  isLocked?: boolean;
  lockReason?: string;
  lockMessage?: string;
  sharedWith?: Array<{ email: string; userId?: string; role?: string; addedAt?: string }>;
  /** Số ảnh của chương (server gửi sẵn để biết số trang mà không cần tải danh sách ảnh) */
  imageCount?: number;
  /** false = danh sách ảnh chưa được tải (tải theo từng chương qua /api/posts/[id]/chapters/[n]); undefined = đã đầy đủ */
  imagesLoaded?: boolean;
}

interface Post {
  _id: string;
  title: string;
  description: string;
  tags?: string[];
  content: string;
  images: string[];
  chapters?: Chapter[];
  author: string;
  translator?: string;
  accessType?: 'restricted' | 'public';
  sharedWith?: Array<{ email: string; userId?: string; role?: string }>;
  accessedUsers?: Array<{
    userId?: string;
    email: string;
    name: string;
    avatar?: string;
    role?: string;
    lastAccessedAt: string | Date;
  }>;
  createdAt: string;
}

// Payload SSR đã dùng: khi quay lại bằng nút Back, router trả đúng object cũ nên bookmark trong đó có thể đã lỗi thời
const consumedPosts = new WeakSet<Post>();

/** Trang đang chờ tải quá lâu thì mở khóa các trang còn lại, không để một ảnh treo chặn cả chương. */
const LEAD_PAGE_TIMEOUT_MS = 6000;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const APPLE_EASE = [0.16, 1, 0.3, 1] as const;
const APPLE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

const normalizeChapters = (post: Post | null): Chapter[] => {
  if (!post) return [];
  if (Array.isArray(post.chapters) && post.chapters.length > 0) {
    return [...post.chapters]
      .map((chapter, index) => {
        const rawNumber =
          typeof chapter.chapterNumber === 'number' && Number.isFinite(chapter.chapterNumber)
            ? Math.floor(chapter.chapterNumber)
            : index + 1;
        const chapterNumber = rawNumber > 0 ? rawNumber : index + 1;
        return {
          ...chapter,
          chapterNumber,
          title: chapter.title?.trim() || `Chương ${chapterNumber}`,
          translator: chapter.translator || post.translator || '',
          content: typeof chapter.content === 'string' ? chapter.content : '',
          images: Array.isArray(chapter.images) ? chapter.images.filter(Boolean) : [],
          isLocked: Boolean(chapter.isLocked),
          lockReason: chapter.lockReason,
          lockMessage: chapter.lockMessage,
        };
      })
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
  }

  return [
    {
      title: 'Truyện một chương',
      chapterNumber: 1,
      translator: post.translator || '',
      content: post.content || '',
      images: Array.isArray(post.images) ? post.images : [],
    },
  ];
};

export default function PostDetailClient({
  initialPost,
  initialChapterNumber,
  initialBookmark,
}: {
  initialPost: Post | null;
  initialChapterNumber?: number;
  /** `null`: chưa có bookmark. `undefined`: server chưa lấy được, client tự gọi `getBookmarkAction`. */
  initialBookmark?: ReaderBookmark | null;
}) {
  const router = useRouter();
  const [post, setPost] = useState<Post | null>(initialPost);
  const { user, isAdmin, isLoading: isAuthLoading, logout } = useAuth();
  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [accessedUsers, setAccessedUsers] = useState<NonNullable<Post['accessedUsers']>>(initialPost?.accessedUsers || []);

  const [prevInitialPost, setPrevInitialPost] = useState(initialPost);
  if (prevInitialPost !== initialPost) {
    setPrevInitialPost(initialPost);
    if (initialPost) {
      setPost(initialPost);
      if (initialPost.accessedUsers) {
        setAccessedUsers(initialPost.accessedUsers);
      }
    }
  }

  const uniqueAccessedUsers = useMemo(() => {
    const seen = new Set<string>();
    return accessedUsers.filter((u) => {
      const email = (u?.email || '').toLowerCase().trim();
      if (!email) return true;
      if (seen.has(email)) return false;
      seen.add(email);
      return true;
    });
  }, [accessedUsers]);

  const [isLoading, setIsLoading] = useState(false);
  const [showUI, setShowUI] = useState(true);

  const initialChapterIndex = useMemo(() => {
    if (!initialPost?.chapters || initialPost.chapters.length === 0) return 0;

    let requestedNum = initialChapterNumber;
    if (typeof requestedNum !== 'number' && typeof window !== 'undefined') {
      const paramVal = new URLSearchParams(window.location.search).get('chapter');
      if (paramVal) {
        const parsed = parseInt(paramVal, 10);
        if (!isNaN(parsed)) requestedNum = parsed;
      }
    }

    if (typeof requestedNum === 'number') {
      const foundIdx = initialPost.chapters.findIndex(
        (c, idx) => (c.chapterNumber ?? idx + 1) === requestedNum
      );
      if (foundIdx >= 0) return foundIdx;
    }

    const firstUnlocked = initialPost.chapters.findIndex((c) => !c.isLocked);
    return firstUnlocked >= 0 ? firstUnlocked : 0;
  }, [initialPost, initialChapterNumber]);
  const [hasFreshBookmark] = useState(
    () => initialBookmark !== undefined && initialPost !== null && !consumedPosts.has(initialPost)
  );
  const [serverResume] = useState<ResumeTarget | null>(() =>
    hasFreshBookmark ? resolveResumeTarget(initialBookmark, normalizeChapters(initialPost)) : null
  );
  const [activeChapterIndex, setActiveChapterIndex] = useState(serverResume?.chapterIndex ?? initialChapterIndex);
  const [currentPage, setCurrentPage] = useState(serverResume?.page ?? 0);
  const [nsfwAccepted, setNsfwAccepted] = useState(false);
  const [hasBookmark, setHasBookmark] = useState(
    serverResume !== null && (serverResume.chapterIndex > 0 || serverResume.page > 0)
  );
  const [isChapterMenuOpen, setIsChapterMenuOpen] = useState(false);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [autoMode, setAutoMode] = useState<'scroll' | 'flip'>('scroll');
  const [autoSpeed, setAutoSpeed] = useState<number>(1);
  const [isEyeCareMode, setIsEyeCareMode] = useState(false);
  const [isAutoScrollSettingsOpen, setIsAutoScrollSettingsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
  const [hasCopied, setHasCopied] = useState(false);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const autoScrollMenuRef = useRef<HTMLDivElement | null>(null);

  const [pendingResume, setPendingResume] = useState<ResumeTarget | null>(serverResume);
  // Trang người đọc đang chờ (trang đã lưu hoặc trang đầu chương) được tải xong trước, sau đó mới tới các trang lân cận.
  // Nếu tải song song, trên mạng chậm mọi trang chia đều băng thông và trang đang chờ lại hiện sau cùng.
  const [resumeLead, setResumeLead] = useState<ResumeTarget | null>(serverResume);
  const leadPage = resumeLead?.chapterIndex === activeChapterIndex ? resumeLead.page : 0;
  const leadKey = `${activeChapterIndex}:${leadPage}`;
  const [settledLead, setSettledLead] = useState<{ key: string; size?: PageSize } | null>(null);
  const isLeadSettled = settledLead?.key === leadKey;
  const leadSize = isLeadSettled ? settledLead.size : undefined;
  const handleLeadSettled = useCallback(
    (size?: PageSize) => {
      setSettledLead((prev) => (prev?.key === leadKey && (prev.size || !size) ? prev : { key: leadKey, size }));
    },
    [leadKey]
  );
  useEffect(() => {
    const timer = setTimeout(handleLeadSettled, LEAD_PAGE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [handleLeadSettled]);

  const uiTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialScrollDone = useRef(false);
  const chapterSelectRef = useRef<HTMLDivElement | null>(null);
  const showUIRef = useRef(showUI);
  const isInteractingWithBarRef = useRef(false);
  const isChapterMenuOpenRef = useRef(isChapterMenuOpen);
  const isAutoScrollSettingsOpenRef = useRef(isAutoScrollSettingsOpen);
  const scrollRafRef = useRef<number | null>(null);
  const chapters = useMemo(() => normalizeChapters(post), [post]);
  const isNSFW = useMemo(
    () => (post?.tags || []).some((tag) => tag.toLowerCase().includes('18+')),
    [post?.tags]
  );
  // Khi cổng 18+ còn mở, các trang truyện chưa có trong DOM: việc đọc tiếp, theo dõi trang và tự lưu phải đợi người đọc
  // xác nhận, nếu không vị trí đã lưu bị bỏ qua hoặc ghi đè.
  const isAgeGateOpen = isNSFW && !nsfwAccepted;

  const chaptersRef = useRef(chapters);
  const activeChapterIndexRef = useRef(activeChapterIndex);
  const currentPageRef = useRef(currentPage);

  useEffect(() => {
    chaptersRef.current = chapters;
  }, [chapters]);

  useEffect(() => {
    activeChapterIndexRef.current = activeChapterIndex;
  }, [activeChapterIndex]);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedEyeCare = localStorage.getItem('eyeCareMode');
      if (savedEyeCare === 'true') setIsEyeCareMode(true);
    }
  }, []);

  useEffect(() => {
    if (!post?._id || !user?.email) return;
    const trackAccess = async () => {
      try {
        const curChapter = chapters[activeChapterIndex];
        const chapterTitle =
          curChapter?.title ||
          `Chương ${curChapter?.chapterNumber ?? activeChapterIndex + 1}`;
        const data = await trackPostAccessAction(post._id, {
          chapterTitle,
          chapterNumber: curChapter?.chapterNumber ?? activeChapterIndex + 1,
        });
        if (data.success && Array.isArray(data.accessedUsers)) {
          setAccessedUsers(data.accessedUsers);
        }
      } catch (err) {
        console.warn('Lỗi ghi nhận truy cập:', err);
      }
    };
    trackAccess();
  }, [post?._id, user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- THEO DÕI THỜI GIAN ĐỌC & BÁO CÁO PHIÊN ĐỌC VỀ TELEGRAM ---
  const accumulatedReadingSecondsRef = useRef<number>(0);
  const lastUserActivityRef = useRef<number>(Date.now());
  const visitedChaptersRef = useRef<Set<string>>(new Set());
  const hasReachedStoryEndRef = useRef<boolean>(false);

  // Lưu lại các chương đã xem trong phiên
  useEffect(() => {
    const curChapter = chapters[activeChapterIndex];
    if (curChapter) {
      const title =
        curChapter.title ||
        `Chương ${curChapter.chapterNumber ?? activeChapterIndex + 1}`;
      visitedChaptersRef.current.add(title);
    }
  }, [activeChapterIndex, chapters]);

  // Đánh dấu đã đọc đến hết bộ truyện nếu đang ở chương cuối cùng và xem tới đáy/trang cuối
  useEffect(() => {
    const isLastChapter = activeChapterIndex >= chapters.length - 1;
    const curChapter = chapters[activeChapterIndex];
    if (isLastChapter && curChapter) {
      const totalImgs = curChapter.images?.length || curChapter.imageCount || 0;
      if (totalImgs > 0 && currentPage >= totalImgs - 1) {
        hasReachedStoryEndRef.current = true;
      }
    }
  }, [activeChapterIndex, chapters, currentPage]);

  // Bộ đếm thời gian đọc tích cực (chỉ tính khi tab mở và có hoạt động người dùng trong vòng 3 phút)
  useEffect(() => {
    if (!user?.email || !post?._id) return;

    const handleUserActivity = () => {
      lastUserActivityRef.current = Date.now();
    };

    const activityEvents = ['scroll', 'mousemove', 'touchstart', 'keydown', 'click'];
    activityEvents.forEach((ev) => {
      window.addEventListener(ev, handleUserActivity, { passive: true });
    });

    const intervalId = setInterval(() => {
      const isTabVisible = typeof document !== 'undefined' && document.visibilityState === 'visible';
      const isRecentlyActive = Date.now() - lastUserActivityRef.current < 180_000; // 3 phút

      if (isTabVisible && isRecentlyActive) {
        accumulatedReadingSecondsRef.current += 1;
      }
    }, 1000);

    return () => {
      clearInterval(intervalId);
      activityEvents.forEach((ev) => {
        window.removeEventListener(ev, handleUserActivity);
      });
    };
  }, [user?.email, post?._id]);

  // Hàm gửi báo cáo phiên đọc khi kết thúc (rời trang, đóng tab, đọc xong)
  const sendReadingSessionReport = useCallback(() => {
    const duration = accumulatedReadingSecondsRef.current;
    if (duration < 10) return; // Dưới 10s: bỏ qua để tránh spam bot
    if (!user?.email || !post?._id) return;

    // Reset bộ đếm ngay để tránh gửi trùng lặp nếu nhiều sự kiện unload/pagehide cùng kích hoạt
    accumulatedReadingSecondsRef.current = 0;

    const currentChapters = chaptersRef.current;
    const currentChapterIdx = activeChapterIndexRef.current;
    const currentPg = currentPageRef.current;
    const curChapter = currentChapters[currentChapterIdx];
    const chapterTitle =
      curChapter?.title ||
      `Chương ${curChapter?.chapterNumber ?? currentChapterIdx + 1}`;

    const isLastChapter = currentChapterIdx >= currentChapters.length - 1;
    const isFinished = isLastChapter && hasReachedStoryEndRef.current;

    const payload = JSON.stringify({
      durationSeconds: duration,
      chapters: Array.from(visitedChaptersRef.current),
      lastChapter: chapterTitle,
      page: currentPg,
      isFinished,
    });

    const endpoint = `/api/posts/${post._id}/reading-session`;

    try {
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    } catch {
      if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        navigator.sendBeacon(
          endpoint,
          new Blob([payload], { type: 'application/json' })
        );
      }
    }
  }, [user?.email, post?._id]);

  useEffect(() => {
    if (!user?.email || !post?._id) return;

    const onExit = () => {
      sendReadingSessionReport();
    };

    window.addEventListener('beforeunload', onExit);
    window.addEventListener('pagehide', onExit);

    return () => {
      window.removeEventListener('beforeunload', onExit);
      window.removeEventListener('pagehide', onExit);
      onExit();
    };
  }, [user?.email, post?._id, sendReadingSessionReport]);

  // Nếu người dùng vừa đăng nhập mà bài viết chưa có nội dung chương (do SSR chặn bảo mật), tự động tải lại nội dung
  const hydratedPostUserKeyRef = useRef<string>('');
  useEffect(() => {
    if (!user || !post?._id) return;
    const needsHydration =
      !post.chapters ||
      post.chapters.length === 0 ||
      post.chapters.every((ch) => ch.isLocked);
    if (!needsHydration) return;

    const hydrateKey = `${post._id}:${user.id || user.email}`;
    if (hydratedPostUserKeyRef.current === hydrateKey) return;
    hydratedPostUserKeyRef.current = hydrateKey;

    let isCancelled = false;
    const fetchFullPost = async () => {
      try {
        setIsLoading(true);
        // lite=1: không kèm ảnh của mọi chương; ảnh của chương đang đọc được tải riêng (xem loadChapterImages)
        const res = await fetch(`/api/posts/${post._id}?lite=1`);
        if (res.ok && !isCancelled) {
          const data = (await res.json()) as Post;
          setPost(data);
          const hydratedChapters = normalizeChapters(data);
          let requestedNum = initialChapterNumber;
          if (typeof requestedNum !== 'number' && typeof window !== 'undefined') {
            const paramVal = new URLSearchParams(window.location.search).get('chapter');
            if (paramVal) {
              const parsed = parseInt(paramVal, 10);
              if (!isNaN(parsed)) requestedNum = parsed;
            }
          }
          let nextChapterIdx = 0;
          if (typeof requestedNum === 'number') {
            const foundIdx = hydratedChapters.findIndex(
              (c, idx) => (c.chapterNumber ?? idx + 1) === requestedNum
            );
            nextChapterIdx = foundIdx >= 0 ? foundIdx : 0;
          } else {
            const firstUnlocked = hydratedChapters.findIndex((c) => !c.isLocked);
            nextChapterIdx = firstUnlocked >= 0 ? firstUnlocked : 0;
          }
          setActiveChapterIndex(nextChapterIdx);
          setCurrentPage(0);
        }
      } catch (err) {
        console.error('Lỗi khi tải dữ liệu truyện:', err);
      } finally {
        if (isCancelled) {
          hydratedPostUserKeyRef.current = '';
        } else {
          setIsLoading(false);
        }
      }
    };
    void fetchFullPost();
    return () => {
      isCancelled = true;
    };
  }, [user, post?._id, post?.chapters, initialChapterNumber]);

  const currentPostId = post?._id;

  // Tải danh sách ảnh theo từng chương (server không gửi ảnh của mọi chương trong một lần để payload không phình theo cả bộ truyện)
  const inflightChapters = useRef<Set<number>>(new Set());
  const [failedChapters, setFailedChapters] = useState<Record<number, string>>({});

  const loadChapterImages = useCallback(
    async (chapterNumber: number) => {
      if (!currentPostId || inflightChapters.current.has(chapterNumber)) return;
      inflightChapters.current.add(chapterNumber);
      try {
        const res = await fetch(`/api/posts/${currentPostId}/chapters/${chapterNumber}`);
        if (!res.ok) {
          const errorBody = await res.json().catch(() => ({}));
          throw new Error(errorBody?.message || errorBody?.error || `Yêu cầu tải chương gặp lỗi (${res.status}). Hãy thử lại.`);
        }
        const data = (await res.json()) as { images?: string[] };
        const images = Array.isArray(data.images) ? data.images : [];
        setPost((prev) =>
          prev
            ? {
                ...prev,
                chapters: prev.chapters?.map((c) =>
                  c.chapterNumber === chapterNumber ? { ...c, images, imageCount: images.length, imagesLoaded: true } : c
                ),
              }
            : prev
        );
        setFailedChapters((prev) => {
          if (!(chapterNumber in prev)) return prev;
          const next = { ...prev };
          delete next[chapterNumber];
          return next;
        });
      } catch (error) {
        setFailedChapters((prev) => ({
          ...prev,
          [chapterNumber]: error instanceof Error ? error.message : 'Hãy kiểm tra kết nối rồi thử lại.',
        }));
      } finally {
        inflightChapters.current.delete(chapterNumber);
      }
    },
    [currentPostId]
  );

  // Chương đang đọc được tải trước; khi nó xong thì tải sẵn chương kế tiếp để chuyển chương không phải chờ
  useEffect(() => {
    if (!user) return;
    const active = chapters[activeChapterIndex];
    if (active && !active.isLocked && active.imagesLoaded === false) {
      if (!failedChapters[active.chapterNumber]) void loadChapterImages(active.chapterNumber);
      return;
    }
    const next = chapters[activeChapterIndex + 1];
    if (next && !next.isLocked && next.imagesLoaded === false && !failedChapters[next.chapterNumber]) {
      void loadChapterImages(next.chapterNumber);
    }
  }, [user, chapters, activeChapterIndex, failedChapters, loadChapterImages]);

  const handleCopyLink = useCallback(async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const shareUrl = currentPostId ? `${origin}/posts/${currentPostId}` : (typeof window !== 'undefined' ? window.location.href : '');

    let success = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        success = true;
      }
    } catch {
      // Browser may block navigator.clipboard, fall back to execCommand below
    }

    if (!success && typeof document !== 'undefined') {
      try {
        const textArea = document.createElement('textarea');
        textArea.value = shareUrl;
        textArea.style.position = 'fixed';
        textArea.style.top = '0';
        textArea.style.left = '0';
        textArea.style.width = '2em';
        textArea.style.height = '2em';
        textArea.style.padding = '0';
        textArea.style.border = 'none';
        textArea.style.outline = 'none';
        textArea.style.boxShadow = 'none';
        textArea.style.background = 'transparent';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        success = document.execCommand('copy');
        document.body.removeChild(textArea);
      } catch (err) {
        console.error('Fallback copy failed:', err);
      }
    }

    if (success) {
      setHasCopied(true);
      notify.success('Đã sao chép liên kết truyện');
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => {
        setHasCopied(false);
      }, 2500);
    } else {
      notify.error('Không thể sao chép liên kết');
    }
  }, [currentPostId]);

  const toggleEyeCareMode = () => {
    setIsEyeCareMode((prev) => {
      const next = !prev;
      localStorage.setItem('eyeCareMode', String(next));
      return next;
    });
  };



  useEffect(() => {
    showUIRef.current = showUI;
  }, [showUI]);

  const resetUiTimer = useCallback((delayOrEvent?: number | unknown) => {
    const delay = typeof delayOrEvent === 'number' ? delayOrEvent : 3000;
    if (!showUIRef.current) {
      showUIRef.current = true;
      setShowUI(true);
    }
    if (uiTimer.current) {
      clearTimeout(uiTimer.current);
      uiTimer.current = null;
    }

    // Nếu người dùng đang tương tác với thanh điều hướng hoặc menu đang mở, TUYỆT ĐỐI KHÔNG tắt!
    if (
      isInteractingWithBarRef.current ||
      isChapterMenuOpenRef.current ||
      isAutoScrollSettingsOpenRef.current
    ) {
      return;
    }

    uiTimer.current = setTimeout(() => {
      if (
        isInteractingWithBarRef.current ||
        isChapterMenuOpenRef.current ||
        isAutoScrollSettingsOpenRef.current
      ) {
        return;
      }
      showUIRef.current = false;
      setShowUI(false);
    }, delay);
  }, []);

  useEffect(() => {
    isAutoScrollSettingsOpenRef.current = isAutoScrollSettingsOpen;
    if (isAutoScrollSettingsOpen) {
      if (!showUIRef.current) {
        showUIRef.current = true;
        setShowUI(true);
      }
      if (uiTimer.current) {
        clearTimeout(uiTimer.current);
        uiTimer.current = null;
      }
    } else if (!isInteractingWithBarRef.current) {
      resetUiTimer(3000);
    }

    if (!isAutoScrollSettingsOpen) return;
    const handleOutsideClick = (e: PointerEvent) => {
      if (!autoScrollMenuRef.current?.contains(e.target as Node)) {
        setIsAutoScrollSettingsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAutoScrollSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAutoScrollSettingsOpen, resetUiTimer]);

  const removeBookmark = useCallback(async () => {
    if (!post) return;
    try {
      await deleteBookmarkAction(post._id);
      setHasBookmark(false);
    } catch (error) {
      console.error('Error removing bookmark:', error);
    }
  }, [post]);

  const isFirstChapterMount = useRef(true);
  useEffect(() => {
    if (isFirstChapterMount.current) {
      isFirstChapterMount.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeChapterIndex]);

  const goToChapter = useCallback(
    (index: number) => {
      setIsChapterMenuOpen(false);
      if (index < 0 || index >= chapters.length || index === activeChapterIndex) return;
      const targetChapter = chapters[index];
      if (targetChapter?.isLocked) {
        notify.warning(
          `Bạn chưa được cấp quyền đọc chương ${targetChapter.chapterNumber || ''}.`,
          {
            action: {
              label: 'Liên hệ',
              onClick: () => router.push('/contact'),
            },
          }
        );
      }
      setActiveChapterIndex(index);
      setCurrentPage(0);
      setResumeLead(null);
      imageRefs.current = [];
      showUIRef.current = true;
      setShowUI(true);
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    },
    [activeChapterIndex, chapters, router]
  );

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isAuthDialogOpen || isShareOpen || (isNSFW && !nsfwAccepted)) return;
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]')) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          Boolean(target.closest('button, a, input, textarea, select, [role="button"], [role="menuitem"], [role="option"]')))
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsAutoPlaying((prev) => !prev);
      } else if (e.code === 'ArrowLeft') {
        goToChapter(activeChapterIndex - 1);
      } else if (e.code === 'ArrowRight') {
        goToChapter(activeChapterIndex + 1);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [activeChapterIndex, goToChapter, isAuthDialogOpen, isShareOpen, isNSFW, nsfwAccepted]);

  useEffect(() => {
    if (!post && !isLoading) {
      router.push('/');
    }
  }, [post, isLoading, router]);

  // `post` đổi mỗi khi một chương tải xong ảnh: chỉ lấy lại bookmark khi cấu trúc chương (số chương/trạng thái khóa) thật sự đổi
  const bookmarkKeyRef = useRef('');

  useEffect(() => {
    if (!post || !user) return;
    const structureKey = `${post._id}:${user.email}:${chapters.map((c) => (c.isLocked ? 'L' : 'U')).join('')}`;
    if (bookmarkKeyRef.current === structureKey) return;
    const isFirstLookup = bookmarkKeyRef.current === '';
    bookmarkKeyRef.current = structureKey;
    if (isFirstLookup && hasFreshBookmark && initialPost) {
      consumedPosts.add(initialPost);
      initialScrollDone.current = true;
      return;
    }
    const fetchBookmark = async () => {
      try {
        const data = (await getBookmarkAction(post._id)) as ReaderBookmark | null;
        if (data && chapters.length > 0) {
            const savedChapter = clamp(data.chapterIndex ?? 0, 0, chapters.length - 1);
            const targetChap = chapters[savedChapter];
            if (targetChap?.isLocked) {
              initialScrollDone.current = true;
              return;
            }
            const maxPage = Math.max(getChapterPageCount(targetChap) - 1, 0);
            const savedPage = clamp(data.currentPage ?? 0, 0, maxPage);

            if (savedChapter > 0 || savedPage > 0) {
              setHasBookmark(true);
            }

            if (!initialScrollDone.current) {
              setActiveChapterIndex(savedChapter);
              setCurrentPage(savedPage);
              setPendingResume({ chapterIndex: savedChapter, page: savedPage });
              setResumeLead({ chapterIndex: savedChapter, page: savedPage });
            }
          }
      } catch (error) {
        console.error('Error fetching bookmark:', error);
      } finally {
        initialScrollDone.current = true;
      }
    };
    fetchBookmark();
  }, [post, user, chapters, hasFreshBookmark, initialPost]);

  // Nhảy tức thì tới sát trang đã lưu, phần cuộn mượt bên dưới chỉ còn đoạn cuối.
  // Cuộn mượt cả chặng dài sẽ kéo mọi trang đi ngang qua vào vùng tải và tải cả chương.
  const approachedResumeRef = useRef<ResumeTarget | null>(null);
  useEffect(() => {
    if (isAgeGateOpen || !pendingResume || approachedResumeRef.current === pendingResume) return;
    if (pendingResume.chapterIndex !== activeChapterIndex) return;
    if (chapters[activeChapterIndex]?.imagesLoaded === false) return;
    const target = imageRefs.current[pendingResume.page];
    if (!target) return;
    approachedResumeRef.current = pendingResume;
    const distance = target.getBoundingClientRect().top;
    if (distance > window.innerHeight * 1.5) {
      window.scrollTo({ top: window.scrollY + distance - window.innerHeight * 0.6, behavior: 'instant' });
    }
  }, [pendingResume, activeChapterIndex, chapters, isAgeGateOpen]);

  useEffect(() => {
    if (!post || !pendingResume || isAgeGateOpen) return;
    if (pendingResume.chapterIndex !== activeChapterIndex) return;

    const activeChapter = chapters[activeChapterIndex];
    // Chương đang được tải ảnh: chờ có ảnh rồi mới cuộn tới trang đã lưu (effect chạy lại khi `chapters` đổi)
    if (activeChapter?.imagesLoaded === false) return;
    const timer = setTimeout(() => {
      const targetRef = imageRefs.current[pendingResume.page];
      if (targetRef) {
        targetRef.scrollIntoView({ behavior: 'smooth', block: 'start' });
        notify.info(
          `Tiếp tục từ ${activeChapter?.title || `Chương ${activeChapterIndex + 1}`} · trang ${pendingResume.page + 1
          }`
        );
      } else {
        setResumeLead(null);
      }
      setPendingResume(null);
    }, 800);

    return () => clearTimeout(timer);
  }, [pendingResume, activeChapterIndex, post, chapters, isAgeGateOpen]);

  useEffect(() => {
    if (!post || !user || isAgeGateOpen) return;
    if (!initialScrollDone.current) return;

    const activeChapter = chapters[activeChapterIndex];
    if (!activeChapter || activeChapter.images.length === 0) return;

    if (currentPage === 0 && activeChapterIndex === 0 && !hasBookmark) return;

    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const isLastChapter = activeChapterIndex === chapters.length - 1;
      const isLastPage = currentPage >= activeChapter.images.length - 1;

      if (isLastChapter && isLastPage) {
        if (hasBookmark) {
          removeBookmark();
        }
        return;
      }

      try {
        const res = await saveBookmarkAction({
          postId: post._id,
          chapterIndex: activeChapterIndex,
          currentPage,
          totalPages: activeChapter.images.length,
        });
        if (res.success) {
          setHasBookmark(true);
        }
      } catch (error) {
        console.error('Error saving bookmark:', error);
      }
    }, 1500);

    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [currentPage, activeChapterIndex, post, user, hasBookmark, removeBookmark, chapters, isAgeGateOpen]);

  useEffect(() => {
    resetUiTimer(3500);
    return () => {
      if (uiTimer.current) clearTimeout(uiTimer.current);
    };
  }, [resetUiTimer]);

  useEffect(() => {
    isChapterMenuOpenRef.current = isChapterMenuOpen;
    if (isChapterMenuOpen) {
      if (!showUIRef.current) {
        showUIRef.current = true;
        setShowUI(true);
      }
      if (uiTimer.current) {
        clearTimeout(uiTimer.current);
        uiTimer.current = null;
      }
    } else if (!isInteractingWithBarRef.current) {
      resetUiTimer(3000);
    }

    if (!isChapterMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!chapterSelectRef.current?.contains(event.target as Node)) {
        setIsChapterMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsChapterMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isChapterMenuOpen, resetUiTimer]);

  useEffect(() => {
    if (!post || isAgeGateOpen) return;
    const activeChapter = chapters[activeChapterIndex];
    if (!activeChapter || activeChapter.images.length === 0) {
      setCurrentPage(0);
      return;
    }

    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        (entries) => {
          let bestIdx: number | null = null;
          let bestRatio = 0;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
              bestRatio = entry.intersectionRatio;
              const idxAttr = entry.target.getAttribute('data-page-index');
              if (idxAttr !== null) {
                bestIdx = parseInt(idxAttr, 10);
              }
            }
          }
          if (bestIdx !== null && !Number.isNaN(bestIdx)) {
            setCurrentPage((prev) => (prev === bestIdx ? prev : bestIdx));
          }
        },
        {
          rootMargin: '-15% 0px -40% 0px',
          threshold: [0.05, 0.25, 0.5],
        }
      );

      imageRefs.current.forEach((el) => {
        if (el) observer.observe(el);
      });

      return () => {
        observer.disconnect();
      };
    }

    // High-performance fallback without getBoundingClientRect thrashing
    const handleScroll = () => {
      if (scrollRafRef.current !== null) return;

      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const viewportCenter = window.scrollY + window.innerHeight * 0.35;
        let closestIdx = 0;
        let closestDist = Infinity;
        for (let idx = 0; idx < imageRefs.current.length; idx++) {
          const ref = imageRefs.current[idx];
          if (!ref) continue;
          const absTop = ref.offsetTop;
          const dist = Math.abs(absTop - viewportCenter);
          if (dist < closestDist) {
            closestDist = dist;
            closestIdx = idx;
          }
        }
        setCurrentPage((prev) => (prev === closestIdx ? prev : closestIdx));

        if (
          activeChapterIndex >= chapters.length - 1 &&
          typeof window !== 'undefined' &&
          window.innerHeight + window.scrollY >= document.body.offsetHeight - 400
        ) {
          hasReachedStoryEndRef.current = true;
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [post, activeChapterIndex, chapters, isAgeGateOpen]);

  useEffect(() => {
    let scrollRafId: number;

    const performAutoScroll = () => {
      if (isAutoPlaying && autoMode === 'scroll') {
        window.scrollBy(0, autoSpeed);
        if (Math.ceil(window.innerHeight + window.scrollY) >= document.body.offsetHeight) {
           setIsAutoPlaying(false);
        } else {
           scrollRafId = requestAnimationFrame(performAutoScroll);
        }
      }
    };

    if (isAutoPlaying && autoMode === 'scroll') {
      scrollRafId = requestAnimationFrame(performAutoScroll);
    }

    return () => {
      if (scrollRafId) {
        cancelAnimationFrame(scrollRafId);
      }
    };
  }, [isAutoPlaying, autoMode, autoSpeed]);

  const pendingFlipScrollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isAutoPlaying || autoMode !== 'flip') {
      pendingFlipScrollRef.current = null;
      return;
    }
    const delay = 4000 / autoSpeed;
    const intervalId = setInterval(() => {
      const activeChapter = chaptersRef.current[activeChapterIndexRef.current];
      if (!activeChapter) return;
      const prev = currentPageRef.current;
      if (prev < activeChapter.images.length - 1) {
        const nextIdx = prev + 1;
        pendingFlipScrollRef.current = nextIdx;
        setCurrentPage(nextIdx);
      } else {
        setIsAutoPlaying(false);
      }
    }, delay);
    return () => {
      clearInterval(intervalId);
      pendingFlipScrollRef.current = null;
    };
  }, [isAutoPlaying, autoMode, autoSpeed]);

  useEffect(() => {
    if (pendingFlipScrollRef.current === null || pendingFlipScrollRef.current !== currentPage) return;
    const targetPage = pendingFlipScrollRef.current;
    pendingFlipScrollRef.current = null;
    const targetRef = imageRefs.current[targetPage];
    if (targetRef) {
      targetRef.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [currentPage]);

  if (isLoading || isAuthLoading) {
    const loadingText = "Đang tải truyện…";
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-foreground font-semibold">
        <Loader2 className="w-10 h-10 animate-spin text-slate-500 mb-4" />
        <div className="flex items-center text-muted-foreground text-lg">
          {loadingText.split("").map((char, index) => (
            <span
              key={index}
              className="inline-block animate-bounce"
              style={{
                animationDelay: `${index * 0.07}s`,
                animationDuration: '1.5s',
              }}
            >
              {char === " " ? "\u00A0" : char}
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (!post) return null;

  const accessType = post.accessType || 'restricted';

  // 1. Chưa đăng nhập -> Chặn và yêu cầu đăng nhập (bảo vệ chống rò rỉ và tránh lỗi tải ảnh)
  if (!user) {
    return (
      <main id="main-content" className="min-h-screen flex flex-col items-center justify-center text-foreground px-6 text-center">
        <div
          className="enter-up enter-up-12 flex flex-col items-center"
        >
          <div className="w-20 h-20 bg-card rounded-[12px] flex items-center justify-center mb-6 border border-border shadow-lg">
            <AnimatedLock className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold mb-3">Đăng nhập để đọc truyện</h1>
          <p className="text-muted-foreground max-w-md mb-8 leading-relaxed text-xs sm:text-sm">
            {accessType === 'restricted'
              ? 'Truyện này có giới hạn truy cập. Nếu bạn được chia sẻ qua email, hãy đăng nhập bằng địa chỉ đó.'
              : 'Bạn cần một tài khoản để đọc truyện. Nếu chưa có, bạn có thể đăng ký trong cửa sổ đăng nhập.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto items-center justify-center">
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={APPLE_SPRING}
              onClick={() => setIsAuthDialogOpen(true)}
              className="w-full sm:w-auto px-8 py-3.5 rounded-[8px] bg-primary text-primary-foreground font-bold hover:bg-primary/90 transition-colors shadow-xl shadow-primary/20 text-xs sm:text-sm cursor-pointer"
            >
              Đăng nhập hoặc đăng ký
            </motion.button>
            <Link
              href="/"
              className="w-full sm:w-auto px-6 py-3.5 rounded-[8px] bg-secondary hover:bg-muted text-foreground font-bold transition-all active:scale-95 text-xs sm:text-sm text-center border border-border cursor-pointer"
            >
              Về trang chủ
            </Link>
          </div>
        </div>
        {isAuthDialogOpen && (
          <AuthDialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen} />
        )}
      </main>
    );
  }

  // 2. Truyện Hạn chế + Đã đăng nhập -> Kiểm tra xem có phải Admin hoặc được cấp quyền truyện/chương không
  if (accessType === 'restricted' && user) {
    const isFullAccessUser = user.role === 'admin' || user.role === 'user';
    const userEmail = user.email.toLowerCase().trim();
    const userId = user.id ? String(user.id) : '';

    const isSharedInPost =
      Array.isArray(post.sharedWith) &&
      post.sharedWith.some(
        (s) => s.email?.toLowerCase().trim() === userEmail || (s.userId && String(s.userId) === userId)
      );

    const isSharedInAnyChapter =
      Array.isArray(post.chapters) &&
      post.chapters.some(
        (ch) =>
          !ch.isLocked ||
          (Array.isArray(ch.sharedWith) &&
            ch.sharedWith.some(
              (s) => s.email?.toLowerCase().trim() === userEmail || (s.userId && String(s.userId) === userId)
            ))
      );

    const isAllowed = isFullAccessUser || isSharedInPost || isSharedInAnyChapter;

    if (!isAllowed) {
      return (
        <main id="main-content" className="min-h-screen flex flex-col items-center justify-center text-foreground px-6 text-center">
          <div
            className="enter-up enter-up-12 flex flex-col items-center"
          >
            <div className="w-20 h-20 bg-card rounded-[12px] flex items-center justify-center mb-6 border border-border shadow-lg">
              <AnimatedShieldAlert className="w-10 h-10 text-amber-500" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold mb-3">Bạn chưa có quyền đọc truyện này</h1>
            <p className="text-muted-foreground max-w-md mb-8 leading-relaxed text-xs sm:text-sm">
              Truyện chưa được chia sẻ với <span className="font-semibold text-foreground">{user.email}</span>. Hãy đổi tài khoản hoặc liên hệ quản trị viên để xin quyền đọc.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto items-center justify-center">
              <motion.button
                whileTap={{ scale: 0.96 }}
                transition={APPLE_SPRING}
                onClick={() => {
                  logout();
                  setIsAuthDialogOpen(true);
                }}
                className="w-full sm:w-auto px-6 py-3.5 rounded-[8px] bg-secondary hover:bg-muted text-foreground font-bold transition-colors text-xs sm:text-sm text-center border border-border cursor-pointer"
              >
                Đổi tài khoản
              </motion.button>
              <Link
                href="/"
                className="w-full sm:w-auto px-8 py-3.5 rounded-[8px] bg-primary text-primary-foreground font-bold hover:bg-primary/90 transition-all active:scale-95 shadow-md text-xs sm:text-sm text-center"
              >
                Về trang chủ
              </Link>
            </div>
          </div>
          {isAuthDialogOpen && (
            <AuthDialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen} />
          )}
        </main>
      );
    }
  }

  const activeChapter = chapters[activeChapterIndex] || chapters[0];
  const chapterImages = activeChapter?.images || [];
  const total = chapterImages.length;
  const safeTotal = Math.max(total, 1);

  if (isNSFW && !nsfwAccepted) {
    return (
      <main
        id="main-content"
        className="fixed inset-0 bg-background/95 backdrop-blur-md flex flex-col items-center justify-center text-foreground px-6 text-center z-40"
        onMouseMove={resetUiTimer}
        onClick={resetUiTimer}
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-destructive/10 filter blur-[100px] rounded-full pointer-events-none" />
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25, ease: APPLE_EASE }}
          className="relative z-10 flex flex-col items-center max-w-[500px]"
        >
          <div className="w-16 h-16 bg-card rounded-[8px] flex items-center justify-center mb-8 border border-border shadow-lg">
            <AnimatedShieldAlert className="w-8 h-8 text-destructive" />
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-5 text-foreground tracking-tight">
            Cảnh báo nội dung
          </h1>
          <div className="inline-flex items-center gap-2 bg-destructive/10 text-destructive text-[11px] font-bold px-4 py-1.5 rounded-full mb-8 border border-destructive/30">
            <span className="w-1.5 h-1.5 bg-destructive rounded-full" />
            Nội dung 18+
          </div>
          <p className="text-muted-foreground max-w-sm mb-12 leading-relaxed text-xs sm:text-sm">
            Truyện chỉ dành cho người từ 18 tuổi. Khi tiếp tục, bạn xác nhận mình đã đủ 18 tuổi.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto items-center justify-center">
            <motion.button
              whileTap={{ scale: 0.96 }}
              transition={APPLE_SPRING}
              onClick={(e) => {
                e.stopPropagation();
                setNsfwAccepted(true);
              }}
              className="w-full sm:w-[200px] py-3.5 rounded-[8px] bg-destructive text-destructive-foreground font-bold transition-colors hover:bg-destructive/90 shadow-[0_0_20px_rgba(239,68,68,0.3)] text-sm cursor-pointer"
            >
              Tôi đã đủ 18 tuổi
            </motion.button>
            <Link
              href="/#posts"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:w-[120px] py-3.5 rounded-[8px] bg-secondary hover:bg-muted text-foreground font-bold transition-all active:scale-95 text-sm text-center border border-border cursor-pointer"
            >
              Về danh sách truyện
            </Link>
          </div>
        </motion.div>
      </main>
    );
  }

  const progressRatio = safeTotal > 1 ? clamp(currentPage / (safeTotal - 1), 0, 1) : 1;

  return (
    <div
      className="min-h-screen flex flex-col relative"
      onMouseMove={resetUiTimer}
      onClick={resetUiTimer}
    >
      <AnimatePresence>
        {isEyeCareMode && (
          <motion.div
            key="eye-care-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
            className="fixed inset-0 z-30 pointer-events-none bg-[#f4ecd8] mix-blend-multiply"
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-primary/10 to-transparent pointer-events-none" />

      {mounted && typeof document !== 'undefined' && createPortal(
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: APPLE_EASE }}
          className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between gap-2 px-3 py-3 md:px-6 md:py-4 bg-card/60 backdrop-blur-md border-b border-border shadow-sm"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-4">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              transition={APPLE_SPRING}
              onClick={() => router.push('/')}
              className="inline-flex h-9 w-9 md:h-10 md:w-10 shrink-0 items-center justify-center rounded-[8px] bg-transparent text-foreground/80 transition-colors hover:text-foreground cursor-pointer"
              aria-label="Về danh sách truyện"
            >
              <AnimatedArrowLeft className="block w-4 h-4 md:w-5 md:h-5" />
            </motion.button>
            <div className="flex min-w-0 items-center gap-2 md:gap-3">
              <AnimatedBookOpen className="w-4 h-4 md:w-5 md:h-5 text-muted-foreground flex-shrink-0" />
              <div className="min-w-0">
                <h1 className="text-foreground font-bold text-sm md:text-base leading-tight line-clamp-1">
                  {post.title}
                </h1>
                <p className="text-muted-foreground text-[10px] md:text-xs line-clamp-1">
                  {activeChapter?.title || `Chương ${activeChapterIndex + 1}`} · {post.author}
                  {(activeChapter?.translator || post.translator) ? ` • Dịch: ${activeChapter?.translator || post.translator}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            {/* Viewer Avatars Stack (Google Docs style) - CHỈ hiển thị cho Quản trị viên */}
            {isAdmin && uniqueAccessedUsers.length > 0 && (
              <div
                onClick={() => setIsShareOpen(true)}
                className="flex items-center -space-x-2 cursor-pointer hover:opacity-90 transition-opacity mr-1"
                title={`${uniqueAccessedUsers.length} tài khoản đã mở truyện. Xem chi tiết.`}
              >
                {uniqueAccessedUsers.slice(0, 3).map((u, i) => (
                  <div
                    key={u.userId ? `${u.userId}-${i}` : `${u.email || 'user'}-${i}`}
                    className="relative w-7 h-7 md:w-8 md:h-8 rounded-full border-2 border-card bg-secondary flex items-center justify-center font-bold text-[10px] text-foreground overflow-hidden shadow-sm shrink-0 ring-1 ring-border/50"
                    title={`${u.name || u.email} (${u.role === 'admin' ? 'Quản trị viên' : u.role === 'user' ? 'Thành viên' : 'Khách'})`}
                  >
                    {u.avatar ? (
                      <Image
                        src={u.avatar}
                        alt={u.name || u.email}
                        fill
                        sizes="32px"
                        unoptimized
                        className="object-cover"
                      />
                    ) : (
                      <span>{(u.name || u.email || '?').charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                ))}
                {uniqueAccessedUsers.length > 3 && (
                  <div className="relative w-7 h-7 md:w-8 md:h-8 rounded-full border-2 border-card bg-muted flex items-center justify-center font-bold text-[9px] md:text-[10px] text-muted-foreground shadow-sm shrink-0">
                    +{uniqueAccessedUsers.length - 3}
                  </div>
                )}
              </div>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              transition={APPLE_SPRING}
              onClick={isAdmin ? () => setIsShareOpen(true) : handleCopyLink}
              title={isAdmin ? "Quản lý chia sẻ truyện" : (hasCopied ? "Đã sao chép liên kết" : "Sao chép liên kết truyện")}
              className={cn(
                "inline-flex h-9 w-9 md:h-10 md:w-10 shrink-0 items-center justify-center rounded-[8px] transition-colors cursor-pointer",
                hasCopied
                  ? "bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/20"
                  : "bg-transparent text-foreground/60 hover:text-foreground hover:bg-accent/40"
              )}
              aria-label={hasCopied ? "Đã sao chép liên kết" : (isAdmin ? "Quản lý chia sẻ truyện" : "Sao chép liên kết truyện")}
            >
              <AnimatePresence mode="wait" initial={false}>
                {hasCopied ? (
                  <motion.span
                    key="copied"
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.6 }}
                    transition={{ duration: 0.14, ease: APPLE_EASE }}
                    className="inline-flex items-center justify-center"
                  >
                    <Check className="block w-4 h-4 md:w-5 md:h-5 text-emerald-500" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="share"
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.6 }}
                    transition={{ duration: 0.14, ease: APPLE_EASE }}
                    className="inline-flex items-center justify-center"
                  >
                    <AnimatedShare className="block w-4 h-4 md:w-5 md:h-5" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.92 }}
              transition={APPLE_SPRING}
              onClick={async () => {
                if (!user) {
                  notify.info('Đăng nhập để lưu vị trí đọc');
                  setIsAuthDialogOpen(true);
                  return;
                }
                if (hasBookmark) {
                  removeBookmark();
                  return;
                }
                if (!post || !activeChapter || chapterImages.length === 0) return;
                try {
                  const res = await saveBookmarkAction({
                    postId: post._id,
                    chapterIndex: activeChapterIndex,
                    currentPage,
                    totalPages: chapterImages.length,
                  });
                  if (res.success) {
                    setHasBookmark(true);
                    notify.success('Đã lưu vị trí đọc');
                  }
                } catch (error) {
                  console.error('Error saving bookmark:', error);
                }
              }}
              title={hasBookmark ? 'Bỏ đánh dấu' : 'Lưu vị trí đọc'}
              className={`inline-flex h-9 w-9 md:h-10 md:w-10 shrink-0 items-center justify-center rounded-[8px] bg-transparent p-0 transition-colors cursor-pointer ${hasBookmark
                  ? 'text-primary hover:text-primary/80'
                  : 'text-foreground/60 hover:text-foreground'
                }`}
            >
              {hasBookmark ? (
                <AnimatedBookmarkCheck className="block w-4 h-4 md:w-5 md:h-5" />
              ) : (
                <AnimatedBookmark className="block w-4 h-4 md:w-5 md:h-5" />
              )}
            </motion.button>
            <span className="text-foreground text-xs md:text-sm font-bold bg-secondary px-2 py-1 md:px-3 md:py-1 rounded-[8px] backdrop-blur-sm border border-border">
              Chương {activeChapterIndex + 1}/{chapters.length} - Trang {total === 0 ? 0 : currentPage + 1}/{safeTotal}
            </span>
          </div>
        </motion.div>,
        document.body
      )}

      <main id="main-content" className="w-full flex-1 flex flex-col items-center pt-14 md:pt-20 pb-16 md:pb-20">
        <div className="flex flex-col items-center w-full gap-[4px]">
          {activeChapter?.isLocked ? (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.24, ease: APPLE_EASE }}
              className="w-[calc(100%-2rem)] max-w-lg mx-auto my-8 sm:my-12 p-5 sm:p-6 md:p-8 rounded-2xl border border-border/60 bg-card/85 backdrop-blur-xl shadow-2xl text-center flex flex-col items-center"
            >
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-primary/10 flex items-center justify-center text-primary mb-3 sm:mb-4 shadow-lg shadow-primary/20">
                <AnimatedLock className="w-7 h-7 sm:w-8 sm:h-8 text-primary" />
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary mb-1.5 sm:mb-2">
                Chương bị hạn chế
              </span>
              <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-foreground mb-1 sm:mb-1.5">
                {activeChapter?.title || `Chương ${activeChapter?.chapterNumber}`}
              </h2>
              {activeChapter?.translator && (
                <p className="text-xs sm:text-sm font-medium text-primary mb-2 sm:mb-3">
                  Dịch giả: <span className="font-semibold underline decoration-primary/50 underline-offset-2">{activeChapter.translator}</span>
                </p>
              )}
              <p className="text-muted-foreground text-xs sm:text-sm max-w-md mb-5 sm:mb-6 leading-relaxed">
                {activeChapter?.lockMessage ||
                  `Bạn chưa được cấp quyền đọc chương ${activeChapter?.chapterNumber || ''}.`}
              </p>

              {activeChapter?.lockReason === 'REQUIRE_LOGIN' ? (
                <button
                  type="button"
                  onClick={() => setIsAuthDialogOpen(true)}
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-xs sm:text-sm hover:opacity-90 transition-all shadow-lg shadow-primary/30 cursor-pointer active:scale-95"
                >
                  Đăng nhập để đọc
                </button>
              ) : (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2 sm:gap-3 w-full sm:w-auto">
                  {activeChapterIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => goToChapter(activeChapterIndex - 1)}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl bg-secondary hover:bg-muted text-foreground font-medium text-xs sm:text-sm border border-border transition-all cursor-pointer text-center justify-center"
                    >
                      ← Đọc chương trước
                    </button>
                  )}
                  <Link
                    href="/contact"
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-xs sm:text-sm transition-all cursor-pointer hover:bg-primary/90 shadow-md shadow-primary/20 active:scale-95 inline-flex items-center justify-center gap-1.5 text-center"
                  >
                    Liên hệ xin quyền đọc
                  </Link>
                  <button
                    type="button"
                    onClick={() => router.push('/#posts')}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary font-medium text-xs sm:text-sm transition-all cursor-pointer text-center justify-center"
                  >
                    Về trang chủ
                  </button>
                </div>
              )}
            </motion.div>
          ) : activeChapter?.imagesLoaded === false ? (
            failedChapters[activeChapter.chapterNumber] ? (
              <div className="w-full max-w-3xl mt-16 rounded-[8px] border border-border bg-card/50 p-8 text-center">
                <p className="text-foreground font-semibold mb-2">Không thể tải chương này</p>
                <p className="text-sm text-muted-foreground mb-4">{failedChapters[activeChapter.chapterNumber]}</p>
                <button
                  type="button"
                  onClick={() => setFailedChapters({})}
                  className="px-4 py-2 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 active:scale-95 transition-all cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : (
              <div className="w-full max-w-3xl mt-16 flex flex-col items-center gap-3 p-8 text-center text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin" />
                <p className="text-sm">Đang tải chương…</p>
              </div>
            )
          ) : chapterImages.length > 0 ? (
            chapterImages.map((img, idx) => (
              <div
                key={`${activeChapterIndex}-${idx}`}
                ref={(el) => {
                  imageRefs.current[idx] = el;
                }}
                data-page-index={idx}
                className="w-full max-w-5xl relative scroll-mt-16 md:scroll-mt-24"
              >
                <ReaderImage
                  src={img}
                  alt={`Trang ${idx + 1}`}
                  idx={idx}
                  // Các trang sau trang đầu tiên đã tải thường cùng khổ với nó; trang phía trước giữ khổ mặc định để không xê dịch vị trí đọc
                  width={idx > leadPage && leadSize ? leadSize.width : 1200}
                  height={idx > leadPage && leadSize ? leadSize.height : 1800}
                  className="w-full h-auto block select-none"
                  priority={idx >= leadPage && idx < leadPage + 5}
                  lead={idx === leadPage}
                  hold={!isLeadSettled && idx !== leadPage}
                  onSettled={idx === leadPage ? handleLeadSettled : undefined}
                />
              </div>
            ))
          ) : (
            <div className="w-full max-w-3xl mt-16 rounded-[8px] border border-border bg-card/50 p-8 text-center">
              <p className="text-foreground font-semibold mb-2">Chương này chưa có ảnh</p>
              <p className="text-sm text-muted-foreground">
                Bạn có thể chọn chương khác trong danh sách chương.
              </p>
            </div>
          )}

          {!activeChapter?.isLocked && (
            <div className="flex flex-col items-center gap-4 py-20 text-center w-full max-w-md px-6 z-10">
              <div className="w-16 h-1 bg-border rounded-full mb-2" />
              <h2 className="text-foreground text-xl font-bold">Hết chương</h2>
              <p className="text-muted-foreground text-sm">
                Bạn đã đọc xong {activeChapter?.title || `Chương ${activeChapterIndex + 1}`} trong
                &quot;{post.title}&quot;.
              </p>

              {/* Thông tin Dịch giả chương & Tác giả truyện */}
              {(() => {
                const chapterTranslator = (activeChapter?.translator || '').trim() || (post.translator || '').trim();
                const postAuthor = (post.author || '').trim();

                return (
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 my-1 px-4 py-2 rounded-xl bg-card/60 backdrop-blur-md border border-border/70 text-xs shadow-xs">
                    <div className="flex items-center gap-1.5 text-foreground">
                      <AnimatedLanguages className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>
                        Dịch giả:{' '}
                        <strong className="font-bold text-primary">
                          {chapterTranslator || 'Chưa cập nhật'}
                        </strong>
                      </span>
                    </div>
                    {postAuthor && (
                      <div className="flex items-center gap-1.5 text-muted-foreground border-t sm:border-t-0 sm:border-l border-border/70 pt-1.5 sm:pt-0 sm:pl-4">
                        <AnimatedUser className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0" />
                        <span>
                          Tác giả:{' '}
                          <strong className="font-semibold text-foreground/90">{postAuthor}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center justify-center gap-3 mt-3 w-full">
                {hasBookmark && (
                  <button
                    onClick={removeBookmark}
                    className="px-5 py-2.5 rounded-[8px] bg-secondary text-foreground hover:bg-muted text-xs sm:text-sm font-bold transition-transform active:scale-95 border border-border cursor-pointer"
                  >
                    Bỏ đánh dấu
                  </button>
                )}
                {activeChapterIndex < chapters.length - 1 && !chapters[activeChapterIndex + 1]?.isLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChapterIndex(activeChapterIndex + 1);
                      setCurrentPage(0);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="px-6 py-2.5 rounded-[8px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs sm:text-sm font-bold transition-transform active:scale-95 shadow-lg shadow-primary/20 border border-primary/20 cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Đọc tiếp {chapters[activeChapterIndex + 1]?.title || `Chương ${activeChapterIndex + 2}`}</span>
                    <AnimatedArrowRight className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (activeChapterIndex >= chapters.length - 1) {
                      hasReachedStoryEndRef.current = true;
                    }
                    router.push('/');
                  }}
                  className={cn(
                    "px-6 py-2.5 rounded-[8px] text-xs sm:text-sm font-bold transition-transform active:scale-95 cursor-pointer",
                    activeChapterIndex < chapters.length - 1 && !chapters[activeChapterIndex + 1]?.isLocked
                      ? "bg-secondary text-foreground hover:bg-muted border border-border"
                      : "bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20 border border-primary/20"
                  )}
                >
                  Về trang chủ
                </button>
              </div>
            </div>
          )}
      </div>
    </main>

      <AnimatePresence>
        {showUI && (
          <motion.div
            key="reader-progress-bar"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none"
          >
            <div className="h-1.5 bg-white/5 overflow-hidden">
              <div
                className="h-full w-full bg-white origin-left transition-transform duration-200 ease-out shadow-[0_0_10px_rgba(255,255,255,0.3)]"
                style={{
                  transform: `scaleX(${progressRatio})`,
                }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 pointer-events-none">
        <AnimatePresence>
          {showUI && (
            <motion.div
              key="reader-floating-bar"
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              className="flex items-center gap-1.5 bg-background/95 backdrop-blur-md p-1.5 rounded-[10px] border border-border shadow-2xl pointer-events-auto"
              onPointerEnter={() => {
                isInteractingWithBarRef.current = true;
                if (uiTimer.current) {
                  clearTimeout(uiTimer.current);
                  uiTimer.current = null;
                }
                if (!showUIRef.current) {
                  showUIRef.current = true;
                  setShowUI(true);
                }
              }}
              onPointerLeave={() => {
                isInteractingWithBarRef.current = false;
                resetUiTimer(2500);
              }}
              onPointerDown={() => {
                isInteractingWithBarRef.current = true;
                if (uiTimer.current) {
                  clearTimeout(uiTimer.current);
                  uiTimer.current = null;
                }
                if (!showUIRef.current) {
                  showUIRef.current = true;
                  setShowUI(true);
                }
              }}
              onTouchStart={() => {
                isInteractingWithBarRef.current = true;
                if (uiTimer.current) {
                  clearTimeout(uiTimer.current);
                  uiTimer.current = null;
                }
                if (!showUIRef.current) {
                  showUIRef.current = true;
                  setShowUI(true);
                }
              }}
              onTouchEnd={() => {
                isInteractingWithBarRef.current = false;
                resetUiTimer(4000);
              }}
            >
              {/* Nút Chương trước */}
              <motion.button
                type="button"
                whileTap={activeChapterIndex === 0 ? undefined : { scale: 0.95 }}
                transition={APPLE_SPRING}
                onClick={() => goToChapter(activeChapterIndex - 1)}
                disabled={activeChapterIndex === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 h-8 rounded-[8px] border border-border bg-background hover:bg-muted text-foreground disabled:text-muted-foreground cursor-pointer disabled:cursor-not-allowed text-[11px] md:text-xs font-medium transition-colors disabled:opacity-50"
                title="Chương trước"
              >
                <AnimatedArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chương trước</span>
              </motion.button>

              {/* Chọn chương dropdown */}
              <div ref={chapterSelectRef} className="relative">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={APPLE_SPRING}
                  aria-haspopup="listbox"
                  aria-expanded={isChapterMenuOpen}
                  aria-label="Chọn chương"
                  onClick={() => {
                    setIsChapterMenuOpen((open) => !open);
                    setIsAutoScrollSettingsOpen(false);
                  }}
                  className="inline-flex h-8 min-w-[96px] sm:min-w-[104px] items-center justify-between gap-1.5 sm:gap-2 rounded-[8px] border border-border bg-background px-3 text-[11px] font-semibold text-foreground shadow-xs transition-colors hover:bg-muted focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/30 md:text-xs cursor-pointer"
                >
                  <span className="truncate">Chương {activeChapter?.chapterNumber || activeChapterIndex + 1}</span>
                  <ChevronDown
                    className={cn(
                      "h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-200",
                      isChapterMenuOpen && "rotate-180"
                    )}
                  />
                </motion.button>

                <AnimatePresence>
                  {isChapterMenuOpen && (
                    <div className="absolute bottom-full left-1/2 -translate-x-1/2 z-50 mb-2">
                      <motion.div
                        key="chapter-menu"
                        role="listbox"
                        aria-label="Danh sách chương"
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.97 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        style={{ transformOrigin: 'bottom center' }}
                        className="max-h-64 w-52 sm:w-60 overflow-y-auto rounded-[8px] border border-border bg-background p-1.5 shadow-2xl space-y-1"
                      >
                        {chapters.map((chapter, index) => {
                          const isActive = index === activeChapterIndex;
                          const isLocked = Boolean(chapter.isLocked);
                          const translatorName = chapter.translator || post.translator;

                          return (
                            <button
                              key={`${chapter.chapterNumber}-${index}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onClick={() => goToChapter(index)}
                              className={cn(
                                "flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[11px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:bg-muted md:text-xs gap-2 cursor-pointer",
                                isActive && "bg-muted font-bold text-foreground"
                              )}
                            >
                              <div className="flex flex-col min-w-0 flex-1">
                                <span className="truncate">Chương {chapter.chapterNumber}</span>
                                {translatorName && (
                                  <span className="text-[10px] text-muted-foreground/80 truncate">
                                    Dịch: {translatorName}
                                  </span>
                                )}
                              </div>
                              {isLocked && (
                                <AnimatedLock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </motion.div>
                    </div>
                  )}
                </AnimatePresence>
              </div>

              {/* Nút Chương sau */}
              <motion.button
                type="button"
                whileTap={activeChapterIndex >= chapters.length - 1 ? undefined : { scale: 0.95 }}
                transition={APPLE_SPRING}
                onClick={() => goToChapter(activeChapterIndex + 1)}
                disabled={activeChapterIndex >= chapters.length - 1}
                className="flex items-center gap-1.5 px-3 py-1.5 h-8 rounded-[8px] border border-border bg-background hover:bg-muted text-foreground disabled:text-muted-foreground cursor-pointer disabled:cursor-not-allowed text-[11px] md:text-xs font-medium transition-colors disabled:opacity-50"
                title="Chương sau"
              >
                <span className="hidden sm:inline">Chương sau</span>
                <AnimatedArrowRight className="w-3.5 h-3.5" />
              </motion.button>

              {/* Đường phân cách */}
              <div className="w-[1px] h-5 bg-border mx-0.5 shrink-0" />

              {/* Nút Tự động đọc / cuộn (Play/Pause) */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                transition={APPLE_SPRING}
                onClick={() => setIsAutoPlaying((prev) => !prev)}
                title={isAutoPlaying ? "Tạm dừng đọc tự động (phím cách)" : "Bật đọc tự động (phím cách)"}
                className={cn(
                  "flex items-center justify-center h-8 w-8 rounded-[8px] border transition-colors cursor-pointer text-xs font-medium shrink-0",
                  isAutoPlaying
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "border-border bg-background hover:bg-muted text-foreground"
                )}
              >
                {isAutoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </motion.button>

              {/* Nút Cài đặt đọc truyện (Settings) */}
              <div ref={autoScrollMenuRef} className="relative">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={APPLE_SPRING}
                  onClick={() => {
                    setIsAutoScrollSettingsOpen((prev) => !prev);
                    setIsChapterMenuOpen(false);
                  }}
                  title="Cài đặt đọc truyện"
                  className={cn(
                    "flex items-center justify-center h-8 w-8 rounded-[8px] border transition-colors cursor-pointer text-xs font-medium group shrink-0",
                    isAutoScrollSettingsOpen
                      ? "bg-muted border-primary/50 text-primary ring-1 ring-primary/20"
                      : "border-border bg-background hover:bg-muted text-foreground"
                  )}
                >
                  <Settings
                    className={cn(
                      "w-3.5 h-3.5 transition-transform duration-300 ease-out group-hover:rotate-90",
                      isAutoScrollSettingsOpen && "rotate-90 text-primary"
                    )}
                  />
                </motion.button>

                {/* Menu Popup Cài đặt */}
                <AnimatePresence>
                  {isAutoScrollSettingsOpen && (
                    <motion.div
                      key="settings-menu"
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.97 }}
                      transition={{ duration: 0.16, ease: APPLE_EASE }}
                      style={{ transformOrigin: 'bottom right' }}
                      className="absolute bottom-full right-0 z-50 mb-2 w-48 rounded-[10px] border border-border bg-background/98 backdrop-blur-md p-2.5 shadow-2xl flex flex-col gap-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-semibold text-muted-foreground">Chế độ</span>
                        <button
                          type="button"
                          onClick={() => setAutoMode((m) => (m === 'scroll' ? 'flip' : 'scroll'))}
                          className="px-2 py-1 rounded-[6px] bg-secondary hover:bg-muted text-foreground text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          {autoMode === 'scroll' ? 'Cuộn' : 'Lật trang'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-semibold text-muted-foreground">Tốc độ</span>
                        <button
                          type="button"
                          onClick={() => {
                            const speeds = [0.25, 0.5, 1, 1.25, 1.5, 2];
                            setAutoSpeed((s) => {
                              const nextIndex = (speeds.indexOf(s) + 1) % speeds.length;
                              return speeds[nextIndex];
                            });
                          }}
                          className="px-2 py-1 rounded-[6px] bg-secondary hover:bg-muted text-foreground text-[11px] font-bold transition-colors min-w-[42px] text-center select-none cursor-pointer"
                        >
                          x{autoSpeed}
                        </button>
                      </div>
                      <div className="w-full h-[1px] bg-border my-0.5" />
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] font-semibold text-muted-foreground">Màu ấm</span>
                        <button
                          type="button"
                          onClick={toggleEyeCareMode}
                          className={cn(
                            "relative inline-flex h-4 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-200 ease-in-out focus:outline-none",
                            isEyeCareMode ? "bg-primary" : "bg-muted"
                          )}
                        >
                          <motion.span
                            animate={{ x: isEyeCareMode ? 6 : -6 }}
                            transition={APPLE_SPRING}
                            className="inline-block h-3 w-3 rounded-full bg-white"
                          />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {isShareOpen && post && (
        <ShareDialog
          open={isShareOpen}
          onOpenChange={setIsShareOpen}
          postId={post._id}
          postTitle={post.title}
          onAccessTypeChange={(_id, nextType) => {
            setPost((prev) => (prev ? { ...prev, accessType: nextType } : prev));
          }}
        />
      )}

      {isAuthDialogOpen && (
        <AuthDialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen} />
      )}
    </div>
  );
}
