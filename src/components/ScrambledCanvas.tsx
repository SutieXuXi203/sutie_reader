'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { generateTilePermutation } from '@/lib/scramble';
import { ImageIcon, RefreshCw } from 'lucide-react';

type PageSource = HTMLImageElement | ImageBitmap;

export interface PageSize {
  width: number;
  height: number;
}

function loadViaImageElement(src: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    if (!src.startsWith('/') && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      img.src = '';
      reject(new DOMException('Aborted', 'AbortError'));
    };
    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('Image load failed'));
    };
    signal.addEventListener('abort', onAbort);
    img.src = src;
  });
}

/**
 * Tải ảnh đã xáo trộn. `createImageBitmap(blob)` giải mã trên luồng nền; vẽ thẳng từ `<img>` khiến trình duyệt
 * giải mã cả trang ngay trên luồng chính lúc raster canvas và làm khựng thao tác cuộn/chạm.
 * Hủy `signal` sẽ dừng luôn lượt tải đang dở.
 */
async function loadPageSource(src: string, signal: AbortSignal, priority: RequestPriority): Promise<PageSource> {
  if (!src.startsWith('/') || typeof createImageBitmap !== 'function') {
    return loadViaImageElement(src, signal);
  }
  const response = await fetch(src, { signal, credentials: 'same-origin', priority });
  if (!response.ok) throw new Error(`Image request failed with ${response.status}`);
  const blob = await response.blob();
  try {
    return await createImageBitmap(blob);
  } catch {
    signal.throwIfAborted();
    return loadViaImageElement(src, signal);
  }
}

interface ScrambledCanvasProps {
  src: string;
  seedKey: string;
  rows?: number;
  cols?: number;
  alt?: string;
  idx?: number;
  className?: string;
  showLoadingSkeleton?: boolean;
  /** Trang người đọc đang chờ được ưu tiên băng thông hơn các trang tải trước. */
  fetchPriority?: RequestPriority;
  onLoad?: (size: PageSize) => void;
  onError?: () => void;
}

export const ScrambledCanvas = React.memo(function ScrambledCanvas({
  src,
  seedKey,
  rows = 8,
  cols = 8,
  idx = 0,
  className = 'w-full h-auto block select-none',
  showLoadingSkeleton = true,
  fetchPriority = 'auto',
  onLoad,
  onError,
}: ScrambledCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadControllerRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [isRetrying, setIsRetrying] = useState(false);

  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const fetchPriorityRef = useRef(fetchPriority);
  fetchPriorityRef.current = fetchPriority;

  const drawReconstructedImage = useCallback((source: PageSource, scrambledSrc: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const naturalW = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const naturalH = 'naturalHeight' in source ? source.naturalHeight : source.height;
    if (!naturalW || !naturalH) return;

    const totalTiles = rows * cols;
    const tileW = Math.floor(naturalW / cols);
    const tileH = Math.floor(naturalH / rows);
    const renderW = tileW * cols;
    const renderH = tileH * rows;

    canvas.width = renderW;
    canvas.height = renderH;

    // Disable smoothing so GPU doesn't bleed adjacent scrambled tiles into edges
    ctx.imageSmoothingEnabled = false;

    // Generate tile mapping based on secret seed
    const permutation = generateTilePermutation(totalTiles, seedKey);

    // 1. Reconstruct each tile into its exact original position (bit-for-bit 1:1 transfer)
    for (let scramIndex = 0; scramIndex < totalTiles; scramIndex++) {
      const origIndex = permutation[scramIndex];

      // Coordinate on scrambled raw image
      const sx = (scramIndex % cols) * tileW;
      const sy = Math.floor(scramIndex / cols) * tileH;

      // Destination coordinate on reconstructed canvas
      const dx = (origIndex % cols) * tileW;
      const dy = Math.floor(origIndex / cols) * tileH;

      ctx.drawImage(source, sx, sy, tileW, tileH, dx, dy, tileW, tileH);
    }

    // 2. Tamper-proof canvas export APIs: return scrambled image to scraper tools
    try {
      Object.defineProperty(canvas, 'toDataURL', {
        value: () => {
          console.warn('[Security] Canvas export is protected.');
          return scrambledSrc || 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        },
        configurable: true,
        writable: true,
      });

      Object.defineProperty(canvas, 'toBlob', {
        value: (cb: BlobCallback) => {
          console.warn('[Security] Canvas export is protected.');
          cb?.(new Blob([], { type: 'image/png' }));
        },
        configurable: true,
        writable: true,
      });
    } catch {
      // Protection fail-safe
    }

    setStatus('loaded');
    onLoadRef.current?.({ width: renderW, height: renderH });
  }, [rows, cols, seedKey]);

  const loadAndDraw = useCallback(
    async (targetSrc: string, reportError: boolean) => {
      loadControllerRef.current?.abort();
      const controller = new AbortController();
      loadControllerRef.current = controller;
      const { signal } = controller;
      try {
        const source = await loadPageSource(targetSrc, signal, fetchPriorityRef.current);
        if (!signal.aborted) drawReconstructedImage(source, targetSrc);
        if ('close' in source) source.close();
      } catch {
        if (signal.aborted) return;
        setStatus('error');
        if (reportError) onErrorRef.current?.();
      }
    },
    [drawReconstructedImage]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    setStatus('loading');
    void loadAndDraw(src, true);

    return () => {
      loadControllerRef.current?.abort();
      loadControllerRef.current = null;
      // Giải phóng GPU VRAM và bộ nhớ Canvas lập tức khi unmount
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [src, loadAndDraw]);

  const handleRetry = async () => {
    setIsRetrying(true);
    setStatus('loading');
    await loadAndDraw(`${src}${src.includes('?') ? '&' : '?'}t=${Date.now()}`, false);
    setIsRetrying(false);
  };

  return (
    <div
      className={`relative w-full overflow-hidden flex items-center justify-center group ${
        status === 'loaded' ? '' : 'min-h-[300px] bg-muted/10'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Loading Skeleton (tắt khi lồng trong ReaderImage để tránh vẽ trùng 2 lớp) */}
      {showLoadingSkeleton && status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted/20 text-muted-foreground animate-pulse z-10">
          <ImageIcon className="w-8 h-8 opacity-40" />
          <span className="text-xs font-medium opacity-60">
            Đang tải trang {idx + 1}…
          </span>
        </div>
      )}

      {/* Error state */}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card/90 border border-destructive/20 p-6 text-center z-20">
          <p className="text-sm font-semibold text-foreground">Không thể tải trang {idx + 1}</p>
          <button
            type="button"
            onClick={handleRetry}
            disabled={isRetrying}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
            <span>Tải lại ảnh</span>
          </button>
        </div>
      )}

      {/* Canvas view (Reconstructed clean image) */}
      <canvas
        ref={canvasRef}
        className={`${className} transition-opacity duration-300 ${
          // Canvas chưa vẽ có kích thước mặc định 300×150: neo sẵn lên mép trên để lúc vẽ xong không bị tính là xê dịch bố cục
          status === 'loaded' ? 'opacity-100' : 'absolute inset-x-0 top-0 opacity-0'
        }`}
        style={{ pointerEvents: 'none' }}
      />

      {/* Protective Transparent Overlay to prevent context menu and drag */}
      <div
        className="absolute inset-0 z-10 select-none"
        style={{ WebkitTouchCallout: 'none' }}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      />
    </div>
  );
});
