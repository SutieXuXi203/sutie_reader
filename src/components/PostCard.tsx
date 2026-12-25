'use client';
import { AnimatedTrash, AnimatedEdit, AnimatedShare } from '@/components/animate-ui/icons/AnimateIcon';
import { CalendarDays, ShieldAlert, Eye, RefreshCw, BookOpen, Globe, Languages, Lock, Clock, CheckCircle2, User, type LucideIcon } from 'lucide-react';
import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { HoverCard } from 'radix-ui';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { useAuth } from '@/providers/AuthContext';
import { useThumbnailBlur } from '@/providers/ThumbnailBlurProvider';
import { cn, getOptimizedImageUrl, extractDriveImageId } from '@/lib/utils';
import { resolveThumbnailLeftBadge, type ThumbnailLeftBadge } from '@/lib/postStatus';
import { notify } from '@/lib/notify';
import { GlareHover } from '@/components/GlareHover';
import { parseScrambleParams } from '@/lib/scramble';
import type { UpdatedPostPayload } from '@/components/EditPostForm';
import { motion, AnimatePresence } from 'motion/react';

const APPLE_EASE = [0.16, 1, 0.3, 1] as const;
const TACTILE_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 };

// Tạo formatter một lần: `toLocaleDateString` dựng lại Intl.DateTimeFormat cho từng thẻ ở mỗi lần đổi trang
const CREATED_AT_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});
const COMPACT_CREATED_AT_FORMATTER = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatCreatedAt(value: string, compact: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  return (compact ? COMPACT_CREATED_AT_FORMATTER : CREATED_AT_FORMATTER).format(date);
}

/**
 * Icon thông tin nằm dưới lớp link phủ toàn thẻ nên không bao giờ nhận hover/chạm:
 * dùng SVG tĩnh thay cho AnimateIcon để mỗi thẻ bớt 3 phần tử motion kèm bộ lắng nghe cử chỉ.
 */
function MetaIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <div className={cn('inline-flex items-center justify-center shrink-0 select-none', className)}>
      <Icon className="w-full h-full" />
    </div>
  );
}

const THUMBNAIL_BADGE_CONFIG: Record<
  ThumbnailLeftBadge['kind'],
  {
    className: string;
    Icon: React.ComponentType<{ className?: string }>;
    iconClassName: (compact: boolean) => string;
  }
> = {
  partial: {
    className: 'px-2 bg-amber-500 text-amber-950 border border-amber-300/40 text-[10px] sm:text-[11px] font-bold',
    Icon: BookOpen,
    iconClassName: (compact) => cn('text-amber-950', compact ? 'w-3 h-3' : 'w-3.5 h-3.5'),
  },
  ongoing: {
    className: 'px-1.5 bg-sky-600/95 text-white border border-sky-400/40 text-[9.5px] sm:text-[10px] font-semibold',
    Icon: Clock,
    iconClassName: (compact) => cn('text-white', compact ? 'w-2.5 h-2.5 sm:w-3 sm:h-3' : 'w-3 h-3'),
  },
  complete: {
    className: 'px-1.5 bg-teal-600/95 text-white border border-teal-400/40 text-[9.5px] sm:text-[10px] font-semibold',
    Icon: CheckCircle2,
    iconClassName: (compact) => cn('text-white', compact ? 'w-2.5 h-2.5 sm:w-3 sm:h-3' : 'w-3 h-3'),
  },
};
const ScrambledCanvas = dynamic(() => import('@/components/ScrambledCanvas').then(m => ({ default: m.ScrambledCanvas })), { ssr: false });
const EditPostForm = dynamic(() => import('@/components/EditPostForm').then(m => ({ default: m.EditPostForm })), { ssr: false });
const DeleteConfirmDialog = dynamic(() => import('@/components/DeleteConfirmDialog').then(m => ({ default: m.DeleteConfirmDialog })), { ssr: false });
const ShareDialog = dynamic(() => import('@/components/ShareDialog').then(m => ({ default: m.ShareDialog })), { ssr: false });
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
  author: string;
  translator?: string;
  accessType?: 'restricted' | 'public';
  chapterCount?: number;
  createdAt: string;
  updatedAt: string;
  accessibleChapterNumbers?: number[];
  accessibleChapterLabel?: string;
  isPartialAccess?: boolean;
}
interface PostCardProps {
  post: Post;
  onDelete: (id: string) => void;
  onUpdate?: (updatedPost?: UpdatedPostPayload | null) => void;
  availableTags?: string[];
  compact?: boolean;
  priority?: boolean;
  /** Chưa tải ảnh bìa (khung giữ nguyên tỉ lệ), dùng khi thẻ còn nằm dưới màn hình chờ. */
  deferCover?: boolean;
}
export const PostCard = React.memo(function PostCard({ post, onDelete, onUpdate, availableTags = [], compact = false, priority = false, deferCover = false }: PostCardProps) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [prevPostAccessType, setPrevPostAccessType] = useState(post.accessType);
  const [localAccessType, setLocalAccessType] = useState<'restricted' | 'public'>(post.accessType || 'restricted');
  if (prevPostAccessType !== post.accessType) {
    setPrevPostAccessType(post.accessType);
    setLocalAccessType(post.accessType || 'restricted');
  }
  const [nsfwRevealed, setNsfwRevealed] = useState(false);
  const [showNsfwConfirm, setShowNsfwConfirm] = useState(false);
  const [nsfwPortalMounted, setNsfwPortalMounted] = useState(false);
  const { isAdmin } = useAuth();
  const { blurMode } = useThumbnailBlur();
  const isNSFW = (post.tags || []).some(tag => tag.toLowerCase().includes('18+'));
  const isNsfwLocked = isNSFW && !nsfwRevealed;

  const distinctTranslators = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    if (post.translator && post.translator.trim()) {
      const t = post.translator.trim();
      seen.add(t.toLowerCase());
      list.push(t);
    }
    if (Array.isArray(post.chapters)) {
      for (const ch of post.chapters) {
        if (ch.translator && ch.translator.trim()) {
          const t = ch.translator.trim();
          if (!seen.has(t.toLowerCase())) {
            seen.add(t.toLowerCase());
            list.push(t);
          }
        }
      }
    }
    return list;
  }, [post.translator, post.chapters]);

  const displayTranslator = useMemo(() => {
    if (distinctTranslators.length === 0) return 'Chưa có dịch giả';
    if (distinctTranslators.length <= 2) return distinctTranslators.join(', ');
    return `${distinctTranslators.slice(0, 2).join(', ')} +${distinctTranslators.length - 2}`;
  }, [distinctTranslators]);

  const initialThumbSrc = useMemo(() => {
    return post.images && post.images.length > 0 ? getOptimizedImageUrl(post.images[0]) : '';
  }, [post.images]);

  const [prevInitialThumbSrc, setPrevInitialThumbSrc] = useState(initialThumbSrc);
  const [thumbSrc, setThumbSrc] = useState(initialThumbSrc);
  const [imgError, setImgError] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (prevInitialThumbSrc !== initialThumbSrc) {
    setPrevInitialThumbSrc(initialThumbSrc);
    setThumbSrc(initialThumbSrc);
    setImgError(false);
    setIsRetrying(false);
  }

  useEffect(() => {
    retryCountRef.current = 0;
  }, [initialThumbSrc]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (manualRetryTimerRef.current) clearTimeout(manualRetryTimerRef.current);
    };
  }, []);

  const handleImageError = useCallback(() => {
    if (retryCountRef.current < 2) {
      retryCountRef.current += 1;
      setIsRetrying(true);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => {
        const fileId = extractDriveImageId(post.images?.[0] || '');
        if (fileId) {
          setThumbSrc(`/api/image/${encodeURIComponent(fileId)}.webp?v=2&thumb=1&retry=${retryCountRef.current}&t=${Date.now()}`);
        } else {
          setThumbSrc((prev) => `${prev}${prev.includes('?') ? '&' : '?'}retry=${retryCountRef.current}&t=${Date.now()}`);
        }
        setIsRetrying(false);
      }, 1000);
    } else {
      setImgError(true);
    }
  }, [post.images]);

  const handleManualRetry = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    retryCountRef.current = 0;
    setImgError(false);
    setIsRetrying(true);
    const fileId = extractDriveImageId(post.images?.[0] || '');
    if (fileId) {
      setThumbSrc(`/api/image/${encodeURIComponent(fileId)}.webp?v=2&thumb=1&manual=1&t=${Date.now()}`);
    } else {
      setThumbSrc((prev) => `${prev}${prev.includes('?') ? '&' : '?'}manual=1&t=${Date.now()}`);
    }
    if (manualRetryTimerRef.current) clearTimeout(manualRetryTimerRef.current);
    manualRetryTimerRef.current = setTimeout(() => setIsRetrying(false), 500);
  }, [post.images]);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (nsfwRevealed) {
      timeout = setTimeout(() => {
        setNsfwRevealed(false);
      }, 5000);
    }
    return () => {
      if (timeout) clearTimeout(timeout);
    };
  }, [nsfwRevealed]);

  useEffect(() => {
    if (!showNsfwConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNsfwConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showNsfwConfirm]);
  const handleTagClick = (e: React.MouseEvent, tag: string) => {
    e.preventDefault();
    e.stopPropagation();
    const targetPath = typeof window !== 'undefined' && window.location.pathname === '/products' ? '/products' : '/';
    router.push(`${targetPath}?tag=${encodeURIComponent(tag.toLowerCase())}`);
  };
  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/posts/${post._id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        onDelete(post._id);
        setIsDeleteConfirmOpen(false);
        notify.success('Đã xóa truyện');
      } else {
        notify.error('Không thể xóa truyện. Hãy thử lại.');
      }
    } catch (error) {
      console.error('Lỗi khi xóa bài viết:', error);
      notify.error('Không thể xóa truyện. Hãy thử lại.');
    } finally {
      setIsDeleting(false);
    }
  };
  const handleShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isAdmin) {
      setIsShareOpen(true);
    } else {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const url = `${origin}/posts/${post._id}`;
      let success = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          success = true;
        }
      } catch {
        // Fallback below
      }

      if (!success && typeof document !== 'undefined') {
        try {
          const textArea = document.createElement('textarea');
          textArea.value = url;
          textArea.style.position = 'fixed';
          textArea.style.top = '0';
          textArea.style.left = '0';
          textArea.style.opacity = '0';
          document.body.appendChild(textArea);
          textArea.focus();
          textArea.select();
          success = document.execCommand('copy');
          document.body.removeChild(textArea);
        } catch {
          // Ignore
        }
      }

      if (success) {
        notify.success('Đã sao chép liên kết truyện');
      } else {
        notify.error('Không thể sao chép liên kết');
      }
    }
  };

  const createdAtLabel = useMemo(() => formatCreatedAt(post.createdAt, compact), [post.createdAt, compact]);
  const normalizedTags = useMemo(
    () => (post.tags || []).map(t => t.trim()).filter(Boolean),
    [post.tags]
  );
  const firstTag = normalizedTags[0];
  const secondTag = normalizedTags[1];
  const hasSecondTag = Boolean(secondTag);
  const mobileRemainingTags = useMemo(
    () => normalizedTags.slice(1),
    [normalizedTags]
  );
  const desktopRemainingTags = useMemo(
    () => normalizedTags.slice(2),
    [normalizedTags]
  );
  const desktopRemainingCount = desktopRemainingTags.length;

  const thumbnailLeftBadge = useMemo(
    () =>
      resolveThumbnailLeftBadge({
        tags: post.tags,
        accessibleChapterLabel: post.accessibleChapterLabel,
        isPartialAccess: post.isPartialAccess,
      }),
    [post.tags, post.accessibleChapterLabel, post.isPartialAccess]
  );

  const targetChapter = post.accessibleChapterNumbers && post.accessibleChapterNumbers.length > 0
    ? post.accessibleChapterNumbers[0]
    : undefined;
  const postDetailHref = targetChapter
    ? `/posts/${post._id}?chapter=${targetChapter}`
    : `/posts/${post._id}`;

  return (
    <>
      <motion.article
        whileHover={{ y: -4 }}
        whileTap={{ scale: 0.988 }}
        transition={{ duration: 0.24, ease: APPLE_EASE }}
        className="group/card flex flex-col h-full bg-card border border-border rounded-[8px] overflow-hidden transition-[border-color,box-shadow] duration-200 [@media(hover:hover)]:hover:shadow-[0_8px_30px_rgba(140,47,57,0.18)] [@media(hover:hover)]:hover:border-primary/40 relative"
      >
        <div
          className={cn(
            "relative w-full bg-card/20 overflow-hidden border-b border-border dark:border-primary/20",
            compact ? "aspect-[4/5]" : "aspect-[16/9]"
          )}
        >
          <GlareHover width="100%" height="100%" borderRadius="0" borderColor="transparent" glareOpacity={0.3} glareSize={250}>
          {post.images.length > 0 ? (
            imgError ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-card select-none">
                <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center mb-2 text-primary">
                  <RefreshCw className={cn("w-4 h-4", isRetrying && "animate-spin")} />
                </div>
                <span className="text-[11px] text-muted-foreground font-medium mb-2 line-clamp-1">
                  Không thể tải ảnh bìa
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={TACTILE_SPRING}
                  onClick={handleManualRetry}
                  disabled={isRetrying}
                  className="relative z-10 px-2.5 py-1 min-h-6 text-[10px] font-semibold rounded-[6px] bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={cn("w-3 h-3", isRetrying && "animate-spin")} />
                  <span>{isRetrying ? 'Đang tải…' : 'Tải lại bìa'}</span>
                </motion.button>
              </div>
            ) : deferCover ? null : (
              (() => {
                const scrambleMeta = parseScrambleParams(thumbSrc);
                if (scrambleMeta.isScrambled) {
                  return (
                    <ScrambledCanvas
                      src={thumbSrc}
                      seedKey={scrambleMeta.seed}
                      rows={scrambleMeta.rows}
                      cols={scrambleMeta.cols}
                      alt={post.title}
                      className={cn(
                        "w-full h-full object-cover transition-[transform,filter] duration-500 [@media(hover:hover)]:group-hover/card:scale-105",
                        compact && "object-top",
                        blurMode === 'blur' && !isNsfwLocked && "blur-xl scale-110 brightness-90 saturate-75 group-hover/card:blur-none group-hover/card:brightness-100 group-hover/card:saturate-100",
                        isNsfwLocked && "blur-xl scale-110 brightness-90 saturate-75"
                      )}
                    />
                  );
                }
                return (
                  <Image
                    src={thumbSrc}
                    alt={post.title}
                    fill
                    sizes={compact ? "(max-width: 768px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 16vw" : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"}
                    className={cn(
                      "object-cover transition-[transform,filter] duration-500 [@media(hover:hover)]:group-hover/card:scale-105",
                      compact && "object-top",
                      blurMode === 'blur' && !isNsfwLocked && "blur-xl scale-110 brightness-90 saturate-75 group-hover/card:blur-none group-hover/card:brightness-100 group-hover/card:saturate-100",
                      isNsfwLocked && "blur-xl scale-110 brightness-90 saturate-75"
                    )}
                    priority={priority}
                    unoptimized
                    onError={handleImageError}
                  />
                );
              })()
            )
          ) : (
            <div className="w-full h-full flex items-center justify-center text-primary-foreground/80 dark:text-primary/40">
              <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </div>
          )}
          {blurMode === 'cover' && !isNsfwLocked && post.images.length > 0 && (
            <div className="absolute inset-0 z-[5] bg-black pointer-events-none">
              <Image
                src="/blurImg/blur.png"
                alt="Ảnh bìa đã che"
                fill
                className="object-cover transition-transform duration-500 [@media(hover:hover)]:group-hover/card:scale-105"
                unoptimized
              />
            </div>
          )}
          {isNSFW && !nsfwRevealed && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={TACTILE_SPRING}
              aria-label={`Xem ảnh bìa 18+ của ${post.title}`}
              className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/95 cursor-pointer transition-colors duration-200 border-0"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setNsfwPortalMounted(true);
                setShowNsfwConfirm(true);
              }}
            >
              <ShieldAlert className="w-8 h-8 text-primary mb-2 drop-shadow-lg" />
              <span className="text-foreground dark:text-white font-bold text-sm tracking-wider drop-shadow-md">18+</span>
              <span className="text-muted-foreground text-sm mt-2 flex items-center gap-2 font-semibold">
                <Eye className="w-5 h-5" /> Xem ảnh bìa
              </span>
            </motion.button>
          )}
          {/* Chapter / Status & Access Badges on Thumbnail */}
          <div className="absolute top-2 inset-x-2 z-[6] flex items-start justify-between gap-1.5 pointer-events-none">
            <div className="min-w-0">
              {thumbnailLeftBadge && (() => {
                const badgeConfig = THUMBNAIL_BADGE_CONFIG[thumbnailLeftBadge.kind];
                const BadgeIcon = badgeConfig.Icon;

                return (
                  <div
                    className={cn(
                      "inline-flex items-center gap-1 rounded-[6px] py-0.5 shadow-md select-none transition-transform max-w-full",
                      badgeConfig.className
                    )}
                    title={thumbnailLeftBadge.title}
                  >
                    <BadgeIcon className={cn("shrink-0", badgeConfig.iconClassName(compact))} />
                    <span className="truncate">{thumbnailLeftBadge.label}</span>
                  </div>
                );
              })()}
            </div>

            {localAccessType === 'public' ? (
              <div
                className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 bg-emerald-600/90 text-white border border-emerald-400/35 text-[9.5px] sm:text-[10px] font-semibold shadow-md select-none shrink-0"
                title="Truyện hiển thị công khai. Đăng nhập để đọc các chương được phép."
              >
                <Globe className={cn("shrink-0", compact ? "w-2.5 h-2.5 sm:w-3 sm:h-3" : "w-3 h-3")} />
                <span>Công khai</span>
              </div>
            ) : isAdmin ? (
              <div
                className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 bg-black/75 text-amber-300 border border-amber-400/30 text-[9.5px] sm:text-[10px] font-semibold shadow-md select-none shrink-0"
                title="Quyền xem tùy theo tài khoản và từng chương."
              >
                <Lock className={cn("shrink-0", compact ? "w-2.5 h-2.5 sm:w-3 sm:h-3" : "w-3 h-3")} />
                <span>Hạn chế</span>
              </div>
            ) : null}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-primary/30 to-transparent opacity-0 group-hover/card:opacity-100 transition-opacity duration-300 pointer-events-none" />
          </GlareHover>
        </div>
        <div className={cn("flex flex-col flex-grow text-left min-w-0", compact ? "p-2 sm:p-2.5 md:p-3" : "p-5 md:p-6")}>
          <Link
            href={postDetailHref}
            prefetch={false}
            className="block rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring after:content-[''] after:absolute after:inset-0 after:z-0"
          >
            <h3
              title={post.title}
              className={cn(
                "font-bold text-foreground group-hover/card:text-primary transition-colors line-clamp-2",
                compact ? "mb-2 text-xs sm:text-sm leading-[1.35] h-[2.7em]" : "mb-3 text-lg leading-[1.4] h-[2.8em]"
              )}
            >
              {post.title}
            </h3>
          </Link>

          <div className={cn("flex items-center flex-nowrap w-full min-w-0 overflow-hidden", compact ? "mb-2.5 gap-1 min-h-6" : "mb-4 gap-1.5 min-h-7")}>
            {normalizedTags.length > 0 ? (
              <>
                {firstTag && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={TACTILE_SPRING}
                    onClick={(e) => handleTagClick(e, firstTag)}
                    key={`${post._id}-${firstTag}`}
                    title={`#${firstTag.toLowerCase()}`}
                    className={cn(
                      "relative z-10 inline-flex items-center min-w-0 min-h-6 shrink rounded-[8px] border border-primary/20 bg-primary/10 font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer",
                      compact ? "px-1.5 py-0.5 text-[9px] sm:text-[10px]" : "px-1.5 py-0.5 text-[10px] sm:text-[11px]",
                      compact
                        ? (desktopRemainingCount > 0 ? "max-w-[120px] sm:max-w-[76px]" : hasSecondTag ? "max-w-[120px] sm:max-w-[95px]" : "max-w-full")
                        : (desktopRemainingCount > 0 ? "max-w-[140px] sm:max-w-[100px]" : hasSecondTag ? "max-w-[140px] sm:max-w-[130px]" : "max-w-full")
                    )}
                  >
                    <span className="truncate min-w-0">#{firstTag.toLowerCase()}</span>
                  </motion.button>
                )}

                {secondTag && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={TACTILE_SPRING}
                    onClick={(e) => handleTagClick(e, secondTag)}
                    key={`${post._id}-${secondTag}`}
                    title={`#${secondTag.toLowerCase()}`}
                    className={cn(
                      "relative z-10 hidden sm:inline-flex items-center min-w-0 min-h-6 shrink rounded-[8px] border border-primary/20 bg-primary/10 font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer",
                      compact ? "px-1.5 py-0.5 text-[9px] sm:text-[10px]" : "px-1.5 py-0.5 text-[10px] sm:text-[11px]",
                      compact
                        ? (desktopRemainingCount > 0 ? "sm:max-w-[76px]" : "sm:max-w-[95px]")
                        : (desktopRemainingCount > 0 ? "sm:max-w-[100px]" : "sm:max-w-[130px]")
                    )}
                  >
                    <span className="truncate min-w-0">#{secondTag.toLowerCase()}</span>
                  </motion.button>
                )}

                {mobileRemainingTags.length > 0 && (
                  <RemainingTagsBadge
                    remainingTags={mobileRemainingTags}
                    compact={compact}
                    className="inline-flex sm:hidden"
                    onTagClick={handleTagClick}
                  />
                )}

                {desktopRemainingTags.length > 0 && (
                  <RemainingTagsBadge
                    remainingTags={desktopRemainingTags}
                    compact={compact}
                    className="hidden sm:inline-flex"
                    onTagClick={handleTagClick}
                  />
                )}
              </>
            ) : (
              <span className={cn("text-muted-foreground/60 italic truncate select-none", compact ? "text-[10px]" : "text-xs")}>
                Chưa gắn thẻ
              </span>
            )}
          </div>

          <div className={cn("flex flex-col max-w-full min-w-0", compact ? "gap-1 mb-2.5" : "gap-1.5 mb-4")}>
            <div
              className={cn(
                "flex items-center text-foreground/80 font-semibold min-w-0 w-full",
                compact ? "gap-1.5 h-5" : "gap-2 h-6"
              )}
              title={`Tác giả: ${post.author}`}
            >
              <MetaIcon icon={User} className={cn("shrink-0", compact ? "w-3.5 h-3.5" : "w-4 h-4")} />
              <span className={cn("truncate min-w-0 flex-1", compact ? "text-[11px] sm:text-xs" : "text-sm")}>
                {post.author}
              </span>
            </div>
            <div
              className={cn(
                "flex items-center min-w-0 w-full",
                distinctTranslators.length > 0 ? "text-foreground/80 font-semibold" : "text-muted-foreground/80 font-medium",
                compact ? "gap-1.5 h-5" : "gap-2 h-6"
              )}
              title={distinctTranslators.length > 0 ? `Dịch giả: ${distinctTranslators.join(', ')}` : 'Chưa có dịch giả'}
            >
              <MetaIcon
                icon={Languages}
                className={cn(
                  "shrink-0",
                  distinctTranslators.length > 0 ? "text-primary/90" : "text-muted-foreground/70",
                  compact ? "w-3.5 h-3.5" : "w-4 h-4"
                )}
              />
              <span className={cn("truncate min-w-0 flex-1", compact ? "text-[11px] sm:text-xs" : "text-sm")}>
                {displayTranslator}
              </span>
            </div>
            <div
              className={cn(
                "flex items-center min-w-0 w-full",
                post.isPartialAccess ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-foreground/80 font-medium",
                compact ? "gap-1.5 h-5" : "gap-2 h-6"
              )}
              title={
                post.isPartialAccess
                  ? `Quyền đọc: ${post.accessibleChapterLabel}`
                  : `Số chương: ${post.accessibleChapterLabel || (post.chapterCount ? `${post.chapterCount} chương` : '1 chương')}`
              }
            >
              <BookOpen
                className={cn(
                  "shrink-0",
                  post.isPartialAccess ? "text-amber-600 dark:text-amber-400" : "text-primary/90",
                  compact ? "w-3.5 h-3.5" : "w-4 h-4"
                )}
              />
              <span className={cn("truncate min-w-0 flex-1", compact ? "text-[11px] sm:text-xs" : "text-sm")}>
                {post.isPartialAccess ? (
                  <span>Quyền đọc: <strong className="font-bold underline decoration-amber-500/50">{post.accessibleChapterLabel}</strong></span>
                ) : (
                  <span>{post.accessibleChapterLabel || (post.chapterCount ? `${post.chapterCount} chương` : '1 chương')}</span>
                )}
              </span>
            </div>
          </div>
          <div className={cn("flex items-center justify-between border-t border-border mt-auto w-full min-w-0", compact ? "pt-1.5 text-[9.5px] sm:text-[10.5px] gap-x-1 gap-y-1 flex-wrap sm:flex-nowrap" : "pt-3.5 text-[12px] sm:text-[13px] flex-nowrap")}>
            <div className="flex items-center text-muted-foreground font-medium shrink min-w-0">
              <span className={cn("flex items-center whitespace-nowrap", compact ? "gap-1" : "gap-1.5")}>
                <MetaIcon icon={CalendarDays} className={cn("shrink-0", compact ? "w-2.5 h-2.5 sm:w-3 sm:h-3" : "w-3.5 h-3.5")} />
                <span className="tabular-nums tracking-tight">{createdAtLabel}</span>
              </span>
            </div>
            <div className={cn("flex items-center shrink-0 ml-auto relative z-10", compact ? "gap-0.5" : "gap-1")}>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                transition={TACTILE_SPRING}
                onClick={handleShare}
                className={cn("inline-flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-[6px] sm:rounded-[8px] transition-colors cursor-pointer", compact ? "min-w-6 min-h-6 p-1" : "min-w-8 min-h-8 p-1.5 sm:p-2")}
                title="Chia sẻ"
                aria-label="Chia sẻ"
              >
                <AnimatedShare className={cn(compact ? "h-3 w-3 sm:h-3.5 sm:w-3.5" : "h-4 w-4")} />
              </motion.button>
              {isAdmin && (
                <>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    transition={TACTILE_SPRING}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsEditOpen(true); }}
                    className={cn("inline-flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-[6px] sm:rounded-[8px] transition-colors cursor-pointer", compact ? "min-w-6 min-h-6 p-1" : "min-w-8 min-h-8 p-1.5 sm:p-2")}
                    title="Sửa truyện"
                    aria-label="Sửa truyện"
                  >
                    <AnimatedEdit className={cn(compact ? "h-3 w-3 sm:h-3.5 sm:w-3.5" : "h-4 w-4")} />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    transition={TACTILE_SPRING}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setIsDeleteConfirmOpen(true); }}
                    disabled={isDeleting}
                    className={cn("inline-flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-[6px] sm:rounded-[8px] transition-colors disabled:opacity-50 cursor-pointer", compact ? "min-w-6 min-h-6 p-1" : "min-w-8 min-h-8 p-1.5 sm:p-2")}
                    title="Xóa truyện"
                    aria-label="Xóa truyện"
                  >
                    <AnimatedTrash className={cn(compact ? "h-3 w-3 sm:h-3.5 sm:w-3.5" : "h-4 w-4")} />
                  </motion.button>
                </>
              )}
            </div>
          </div>
        </div>
      </motion.article>
      {isAdmin && (
        <>
          {isEditOpen && (
          <EditPostForm
            post={post as unknown as React.ComponentProps<typeof EditPostForm>['post']}
            open={isEditOpen}
            onOpenChange={setIsEditOpen}
            onPostUpdated={(updated) => { setIsEditOpen(false); onUpdate?.(updated); }}
            availableTags={availableTags}
          />
          )}
          {isDeleteConfirmOpen && (
          <DeleteConfirmDialog
            open={isDeleteConfirmOpen}
            onOpenChange={setIsDeleteConfirmOpen}
            onConfirm={handleDelete}
            isLoading={isDeleting}
            title="Xóa truyện?"
            description={`Xóa truyện “${post.title}”? Bạn không thể hoàn tác thao tác này.`}
            confirmLabel={isDeleting ? 'Đang xóa…' : 'Xóa'}
          />
          )}
        </>
      )}
      {
        nsfwPortalMounted && typeof document !== 'undefined' && createPortal(
          <AnimatePresence onExitComplete={() => setNsfwPortalMounted(false)}>
            {showNsfwConfirm && (
              <motion.div
                key="nsfw-overlay"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`nsfw-dialog-title-${post._id}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                className="fixed inset-0 z-[10000] bg-background/92 dark:bg-background/92 backdrop-blur-md flex flex-col items-center justify-center px-6 text-center"
                onClick={(e) => { e.stopPropagation(); setShowNsfwConfirm(false); }}
              >
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-primary/20 filter blur-[100px] rounded-full pointer-events-none" />
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 6 }}
                  transition={{ duration: 0.22, ease: APPLE_EASE }}
                  className="relative z-10 flex flex-col items-center max-w-[400px] w-full bg-card border border-border p-8 rounded-[8px] shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="w-14 h-14 bg-secondary rounded-[8px] flex items-center justify-center mb-6 border border-border/50">
                    <ShieldAlert className="w-7 h-7 text-primary" />
                  </div>
                  <h3 id={`nsfw-dialog-title-${post._id}`} className="text-2xl font-bold mb-4 text-foreground">Xác nhận độ tuổi</h3>
                  <div className="inline-flex items-center gap-2 bg-secondary text-primary text-[10px] uppercase font-bold px-3 py-1 rounded-[8px] mb-6 border border-border/50">
                    <span className="w-1.5 h-1.5 bg-destructive rounded-full" />
                    Nội dung 18+
                  </div>
                  <p className="text-muted-foreground mb-8 text-sm leading-relaxed">
                    Ảnh bìa chỉ dành cho người từ 18 tuổi. Khi xem ảnh, bạn xác nhận mình đã đủ 18 tuổi.
                  </p>
                  <div className="flex gap-3 w-full">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={TACTILE_SPRING}
                      onClick={(e) => { e.stopPropagation(); setShowNsfwConfirm(false); setNsfwRevealed(true); }}
                      className="flex-1 py-3 bg-primary text-primary-foreground font-bold rounded-[8px] hover:bg-primary/90 transition-colors shadow-[0_4px_14px_var(--color-primary)] text-sm cursor-pointer"
                    >
                      Xem ảnh bìa
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={TACTILE_SPRING}
                      onClick={(e) => { e.stopPropagation(); setShowNsfwConfirm(false); }}
                      className="flex-1 py-3 bg-card text-foreground font-bold rounded-[8px] hover:bg-secondary transition-colors border border-border text-sm shadow-sm cursor-pointer"
                    >
                      Hủy
                    </motion.button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      }
      {isShareOpen && (
        <ShareDialog
          open={isShareOpen}
          onOpenChange={setIsShareOpen}
          postId={post._id}
          postTitle={post.title}
          onAccessTypeChange={(id, nextType) => {
            setLocalAccessType(nextType);
            onUpdate?.({ _id: id, accessType: nextType });
          }}
        />
      )}
    </>
  );
});

interface RemainingTagsBadgeProps {
  remainingTags: string[];
  compact?: boolean;
  className?: string;
  onTagClick: (e: React.MouseEvent, tag: string) => void;
}

function RemainingTagsBadge({
  remainingTags,
  compact = false,
  className,
  onTagClick,
}: RemainingTagsBadgeProps) {
  const [open, setOpen] = useState(false);

  if (remainingTags.length === 0) return null;

  return (
    <HoverCard.Root open={open} onOpenChange={setOpen} openDelay={80} closeDelay={150}>
      <HoverCard.Trigger asChild>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          className={cn(
            "relative z-10 inline-flex items-center justify-center shrink-0 min-w-6 min-h-6 rounded-[8px] border border-primary/20 bg-primary/10 font-semibold text-primary tabular-nums cursor-pointer hover:bg-primary/20 hover:border-primary/40 transition-colors select-none",
            compact ? "px-1.5 py-0.5 text-[9px] sm:text-[10px]" : "px-1.5 py-0.5 text-[10px] sm:text-[11px]",
            className
          )}
          aria-label={`Còn ${remainingTags.length} thẻ khác`}
        >
          +{remainingTags.length}
        </button>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="top"
          align="center"
          sideOffset={6}
          avoidCollisions
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="z-50 w-auto min-w-[160px] max-w-[260px] rounded-[10px] border border-border/80 bg-popover/95 backdrop-blur-xl p-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.45)] outline-none animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 duration-200"
        >
          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-border/50 select-none">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Thẻ khác
            </span>
            <span className="inline-flex items-center justify-center text-[10px] font-bold text-primary bg-primary/15 border border-primary/20 px-1.5 py-0.5 rounded-full tabular-nums">
              +{remainingTags.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-[160px] overflow-y-auto pr-0.5">
            {remainingTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  onTagClick(e, tag);
                }}
                title={`Lọc theo #${tag.toLowerCase()}`}
                className="inline-flex items-center rounded-[6px] border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-all duration-200 cursor-pointer active:scale-95 shrink-0"
              >
                #{tag.toLowerCase()}
              </button>
            ))}
          </div>
          <HoverCard.Arrow className="fill-popover drop-shadow-[0_1px_2px_rgba(0,0,0,0.3)]" style={{ fill: 'var(--popover)' }} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
