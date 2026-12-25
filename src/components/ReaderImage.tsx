'use client';

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import Image from 'next/image';
import { RefreshCw, AlertCircle, Image as ImageIcon } from 'lucide-react';
import { extractDriveImageId, ensureScrambledImageUrl } from '@/lib/utils';
import { parseScrambleParams } from '@/lib/scramble';
import { ScrambledCanvas, type PageSize } from './ScrambledCanvas';

interface ReaderImageProps {
  src: string;
  alt: string;
  idx: number;
  priority?: boolean;
  /** Chưa tải ảnh (vẫn giữ khung chờ) để nhường băng thông cho trang người đọc đang chờ. */
  hold?: boolean;
  /** Trang người đọc đang chờ: tải với độ ưu tiên cao hơn các trang tải trước. */
  lead?: boolean;
  className?: string;
  /** Kích thước dự kiến, dùng để giữ chỗ đúng tỉ lệ trước khi ảnh tải xong. */
  width?: number;
  height?: number;
  onLoad?: () => void;
  /** Gọi khi lượt tải kết thúc: có `size` nếu thành công, không có nếu lỗi. */
  onSettled?: (size?: PageSize) => void;
}

export const ReaderImage = React.memo(function ReaderImage({
  src,
  alt,
  idx,
  priority = false,
  hold = false,
  lead = false,
  className = 'w-full h-auto block select-none',
  width = 1200,
  height = 1800,
  onLoad,
  onSettled,
}: ReaderImageProps) {
  const [prevSrc, setPrevSrc] = useState(src);
  const [currentSrc, setCurrentSrc] = useState<string>(() => ensureScrambledImageUrl(src));
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isInViewportOrNear, setIsInViewportOrNear] = useState(
    () => priority || (typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined')
  );
  const [measuredSize, setMeasuredSize] = useState<PageSize | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Synchronize when src prop changes
  if (prevSrc !== src) {
    setPrevSrc(src);
    setCurrentSrc(ensureScrambledImageUrl(src));
    setStatus('loading');
    setRetryCount(0);
    setIsRetrying(false);
    setMeasuredSize(null);
    if (priority) {
      setIsInViewportOrNear(true);
    }
  }

  // Virtual Windowing Observer:
  // Tự động giải phóng Canvas khỏi RAM khi cuộn xa quá 2500px, và vẽ lại tức thì khi cuộn lại gần.
  // Giúp trình duyệt (đặc biệt là iOS Safari) không bao giờ bị tràn VRAM khi đọc chương 500 ảnh.
  useEffect(() => {
    if (priority) {
      setIsInViewportOrNear(true);
      return;
    }

    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsInViewportOrNear(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const isNear = entry.isIntersecting || entry.intersectionRatio > 0;
        setIsInViewportOrNear(isNear);
      },
      {
        rootMargin: '1200px 0px 1500px 0px',
        threshold: 0,
      }
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, [priority]);

  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
    };
  }, []);

  const handleAutoFallback = useCallback(() => {
    const fileId = extractDriveImageId(src);
    onSettled?.();

    if (retryCount === 0 && fileId) {
      // First retry: switch to internal proxy endpoint which generates fresh server signature on the fly
      setRetryCount(1);
      // Giữ nguyên pid (gợi ý bài viết) của URL gốc để server tra quyền bằng _id thay vì phải tìm ảnh theo id
      setCurrentSrc(`${ensureScrambledImageUrl(src)}&retry=1&t=${Date.now()}`);
      setStatus('loading');
    } else if (retryCount < 3 && fileId) {
      // Subsequent auto retries with slight delay for network jitter
      setIsRetrying(true);
      if (retryTimeoutRef.current) clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = setTimeout(() => {
        setRetryCount((prev) => prev + 1);
        setCurrentSrc(`${ensureScrambledImageUrl(src)}&retry=${retryCount + 1}&t=${Date.now()}`);
        setIsRetrying(false);
        setStatus('loading');
      }, 1000);
    } else {
      // Exhausted automatic retries, show manual retry UI
      setStatus('error');
    }
  }, [src, retryCount, onSettled]);

  const handleManualRetry = () => {
    const fileId = extractDriveImageId(src);
    setStatus('loading');
    setIsRetrying(true);
    setRetryCount(1);

    if (fileId) {
      setCurrentSrc(`${ensureScrambledImageUrl(src)}&manual=1&t=${Date.now()}`);
    } else {
      setCurrentSrc(`${src}${src.includes('?') ? '&' : '?'}t=${Date.now()}`);
    }
    setTimeout(() => setIsRetrying(false), 500);
  };

  const handleLoaded = useCallback(
    (size: PageSize) => {
      setStatus('loaded');
      if (size.width > 0 && size.height > 0) setMeasuredSize(size);
      onLoad?.();
      onSettled?.(size);
    },
    [onLoad, onSettled]
  );

  const scrambleMeta = useMemo(() => parseScrambleParams(currentSrc), [currentSrc]);

  // Khung luôn giữ đúng tỉ lệ trang: trước khi tải dùng kích thước dự kiến, sau đó dùng kích thước thật.
  // Nhờ vậy ảnh hiện ra không đẩy nội dung, và trang đã giải phóng khỏi RAM vẫn giữ nguyên chiều cao kể cả khi xoay máy.
  const frame = measuredSize ?? { width, height };

  return (
    <div
      ref={containerRef}
      style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
      className={`relative w-full overflow-hidden flex items-stretch justify-center ${
        status === 'loaded' ? '' : 'bg-muted/10'
      }`}
    >
      {/* Loading Skeleton & Indicator (không dùng backdrop-blur/bounce trên hàng chục trang cùng lúc) */}
      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted/20 text-muted-foreground animate-pulse z-10">
          <ImageIcon className="w-8 h-8 opacity-40" />
          <span className="text-xs font-medium opacity-60">Đang tải trang {idx + 1}…</span>
        </div>
      )}

      {/* Error state */}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card/90 border border-destructive/20 p-6 text-center z-20">
          <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Không thể tải trang {idx + 1}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Hãy kiểm tra kết nối rồi tải lại trang truyện này.
            </p>
          </div>
          <button
            type="button"
            onClick={handleManualRetry}
            disabled={isRetrying}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 active:scale-95 transition-all shadow-sm cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>{isRetrying ? 'Đang tải lại…' : 'Tải lại ảnh'}</span>
          </button>
        </div>
      )}

      {/* Main Image - Smart Loaded (ScrambledCanvas for anti-scrape, Image for regular) */}
      {isInViewportOrNear && !hold && currentSrc && (
        scrambleMeta.isScrambled ? (
          <ScrambledCanvas
            src={currentSrc}
            seedKey={scrambleMeta.seed}
            rows={scrambleMeta.rows}
            cols={scrambleMeta.cols}
            alt={alt}
            idx={idx}
            className={className}
            showLoadingSkeleton={false}
            fetchPriority={lead ? 'high' : 'low'}
            onLoad={handleLoaded}
            onError={handleAutoFallback}
          />
        ) : (
          <Image
            src={currentSrc}
            alt={alt}
            width={width}
            height={height}
            className={`${className} transition-opacity duration-300 ${
              status === 'loaded' ? 'opacity-100' : 'opacity-0'
            }`}
            unoptimized
            priority={priority}
            onLoad={(e) =>
              handleLoaded({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
            }
            onError={handleAutoFallback}
          />
        )
      )}
    </div>
  );
});
