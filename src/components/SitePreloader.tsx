'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/providers/AuthContext';
import { usePreloader } from '@/providers/PreloaderContext';
import { useTheme } from 'next-themes';

// Tải lười SakugaProgressBar (canvas VFX ~32KB source) để không nằm trong root bundle của mọi trang
const SakugaProgressBar = dynamic(
  () => import('@/components/SakugaProgressBar').then((m) => ({ default: m.SakugaProgressBar })),
  { ssr: false }
);

const STICKER_FRAMES = [
  '/images_welcome/sticker_vuive.webp',
  '/images_welcome/sticker_vuivehanhphuc.webp',
];
const BUBBLE_IMAGE = '/bubblechat_images/bubble_chat.webp';
// Đã xem màn hình chờ trong phiên này thì các lần tải lại sau bỏ qua luôn.
// Script trong layout.tsx đọc cùng khóa này để ẩn màn hình chờ trước lần vẽ đầu tiên.
const PRELOADER_SEEN_KEY = 'lubu:preloader-seen';

export function SitePreloader() {
  const pathname = usePathname();
  const isHome = pathname === '/';
  const { isLoading: isAuthLoading } = useAuth();
  const { finishPreloader } = usePreloader();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme !== 'light';
  const [frameIndex, setFrameIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isFading, setIsFading] = useState(false);
  const [isMounted, setIsMounted] = useState(isHome);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
    };
  }, []);

  // Chỉ hiển thị màn hình chờ ở lần đầu vào trang chủ; các route khác bỏ qua để không chặn LCP
  useEffect(() => {
    if (!isHome) {
      finishPreloader();
      return;
    }
    let seen = false;
    try {
      seen = sessionStorage.getItem(PRELOADER_SEEN_KEY) === '1';
    } catch {
      seen = false;
    }
    if (!seen) return;
    const frame = requestAnimationFrame(() => {
      setIsMounted(false);
      finishPreloader();
    });
    return () => cancelAnimationFrame(frame);
  }, [isHome, finishPreloader]);

  // 1. Chuyển đổi khung hình chậm rãi, êm dịu (750ms mỗi ảnh)
  useEffect(() => {
    if (!isHome || !isMounted) return;
    const interval = setInterval(() => {
      setFrameIndex((prev) => (prev === 0 ? 1 : 0));
    }, 750);
    return () => clearInterval(interval);
  }, [isHome, isMounted]);

  // 2. Khóa cuộn trang khi preloader đang hiển thị
  useEffect(() => {
    if (isHome && isMounted && !isFading) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isHome, isMounted, isFading]);

  // 3. Theo dõi tiến trình tải tài nguyên, font, auth và window load
  useEffect(() => {
    if (!isHome || !isMounted) return;
    let windowLoaded = typeof document !== 'undefined' && document.readyState === 'complete';
    let fontsLoaded = false;

    const checkWindowLoad = () => {
      windowLoaded = true;
    };

    if (!windowLoaded) {
      window.addEventListener('load', checkWindowLoad);
    }

    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready
        .then(() => {
          fontsLoaded = true;
        })
        .catch(() => {
          fontsLoaded = true;
        });
    } else {
      fontsLoaded = true;
    }

    const startTime = Date.now();
    const minDuration = 800; // Đủ để thấy bong bóng chat nảy lên, không bắt người dùng chờ lâu

    const timer = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const isSystemReady = windowLoaded && fontsLoaded && !isAuthLoading;

      setProgress((prev) => {
        if (isSystemReady && elapsed >= minDuration) {
          if (prev >= 100) {
            clearInterval(timer);
            return 100;
          }
          return Math.min(100, prev + Math.max(5, Math.floor((100 - prev) * 0.4)));
        }

        // Mô phỏng đường cong tiến trình mượt mà nhịp nhàng theo thời lượng mới
        if (prev < 40) {
          return prev + 3;
        } else if (prev < 75) {
          return prev + 2;
        } else if (prev < 90) {
          return prev + 1;
        }
        return prev;
      });
    }, 45);

    return () => {
      clearInterval(timer);
      window.removeEventListener('load', checkWindowLoad);
    };
  }, [isHome, isMounted, isAuthLoading]);

  // 4. Kết thúc preloader khi hoạt ảnh "ドン!" và chúc mừng hoàn tất trọn vẹn
  const handleProgressDone = React.useCallback(() => {
    try {
      sessionStorage.setItem(PRELOADER_SEEN_KEY, '1');
    } catch {
      // Trình duyệt chặn storage: chỉ mất tính năng bỏ qua ở lần sau
    }
    setIsFading(true);
    if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
    unmountTimerRef.current = setTimeout(() => {
      setIsMounted(false);
      finishPreloader();
    }, 300);
  }, [finishPreloader]);

  // Fallback an toàn: nếu sau khi đạt 100% mà 2s chưa hoàn tất thì tự động đóng
  useEffect(() => {
    if (!isHome || progress < 100) return;
    const safetyTimer = setTimeout(() => {
      handleProgressDone();
    }, 2000);
    return () => clearTimeout(safetyTimer);
  }, [isHome, progress, handleProgressDone]);

  if (!isHome || !isMounted) return null;

  return (
    <div
      className={`site-preloader fixed inset-0 z-[99999] bg-white dark:bg-black text-neutral-900 dark:text-white flex flex-col items-center justify-center select-none transition-[opacity,transform] duration-300 ease-out overflow-hidden ${
        isFading ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-hidden={isFading}
    >
      {/* Background kẻ caro đặc trưng của dự án đồng đều, không bị lệch sáng */}
      <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,theme(colors.primary)_1px,transparent_0)] bg-[size:28px_28px] opacity-[0.08] dark:opacity-[0.07]" />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,theme(colors.foreground)_1px,transparent_1px),linear-gradient(theme(colors.foreground)_1px,transparent_1px)] bg-[size:180px_180px] opacity-[0.05] dark:opacity-[0.055]" />
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center max-w-md sm:max-w-lg w-full px-4 sm:px-6 -translate-y-20 sm:-translate-y-16">
        {/* Bong bóng chat hình ảnh xuất hiện sau 1s nở êm ái, bập bềnh nhẹ nhàng, tuyệt đối không bị giật, biến mất hay méo hình */}
        <div className="relative w-64 h-64 sm:w-72 sm:h-72 -mb-8 sm:-mb-10 flex items-center justify-center">
          {/* Nằm sẵn trong HTML từ server và nảy lên bằng CSS sau 200ms, không phải chờ hydration */}
          <div className="relative w-full h-full flex items-center justify-center origin-bottom animate-bubble-pop">
            {/* Lớp trôi bồng bềnh êm dịu liên tục, giữ nguyên 100% tỉ lệ hình & chữ */}
            <div className="relative w-full h-full flex items-center justify-center animate-bubble-bob">
              <Image
                src={BUBBLE_IMAGE}
                alt=""
                width={480}
                height={480}
                priority
                className="w-full h-full object-contain filter drop-shadow-[0_8px_20px_rgba(0,0,0,0.12)]"
                unoptimized
              />
              {/* Đoạn text nằm chuẩn xác 100% chính giữa khung nét đứt của bong bóng chat, nét chữ sắc nét chuẩn vector */}
              <div
                className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center text-center pointer-events-none"
                style={{
                  left: '48.3%',
                  top: '55.0%',
                }}
              >
                <p
                  className="text-[18px] sm:text-[20px] font-normal text-neutral-800 tracking-[0.02em] select-none whitespace-nowrap antialiased"
                  style={{
                    fontFamily: "'UTM Cookies', cursive, sans-serif",
                    fontWeight: 400,
                    WebkitFontSmoothing: 'antialiased',
                    MozOsxFontSmoothing: 'grayscale',
                    textRendering: 'optimizeLegibility',
                  }}
                >
                  Chào bạn!
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Khung Sticker động luân phiên như ảnh GIF */}
        <div className="relative w-44 h-32 sm:w-48 sm:h-36 mb-24 sm:mb-28 flex items-center justify-center transform-gpu">
          {STICKER_FRAMES.map((src, idx) => (
            <div
              key={src}
              className={`absolute inset-0 transition-all duration-300 ease-in-out flex items-center justify-center ${
                frameIndex === idx
                  ? 'opacity-100 scale-100 rotate-0'
                  : 'opacity-0 scale-95 pointer-events-none'
              }`}
            >
              <Image
                src={src}
                alt=""
                width={384}
                height={256}
                priority
                className="w-full h-full object-contain filter drop-shadow-[0_8px_20px_rgba(0,0,0,0.12)] dark:drop-shadow-[0_8px_20px_rgba(255,255,255,0.08)]"
                unoptimized
              />
            </div>
          ))}
        </div>

        {/* Thanh tiến trình Sakuga Anime VFX đồng nhất với giao diện */}
        <SakugaProgressBar
          progress={progress}
          isDark={isDark}
          onDone={handleProgressDone}
        />
      </div>
    </div>
  );
}
