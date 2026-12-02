'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { AlertTriangle, Bell, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react';
import {
  dismissToast,
  getToastServerSnapshot,
  getToastSnapshot,
  subscribeToast,
  updateToast,
  type ToastItem,
  type ToastVariant,
} from '@/lib/notify';
import { cn } from '@/lib/utils';

const VARIANT_META: Record<
  ToastVariant,
  {
    Icon: typeof Info;
    iconClass: string;
    borderClass: string;
    barClass: string;
    spin?: boolean;
  }
> = {
  success: {
    Icon: CheckCircle2,
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    borderClass: 'border-emerald-600/25 dark:border-emerald-400/25',
    barClass: 'bg-emerald-600 dark:bg-emerald-400',
  },
  error: {
    Icon: XCircle,
    iconClass: 'text-red-600 dark:text-red-400',
    borderClass: 'border-red-600/30 dark:border-red-400/25',
    barClass: 'bg-red-600 dark:bg-red-400',
  },
  warning: {
    Icon: AlertTriangle,
    iconClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-600/30 dark:border-amber-400/25',
    barClass: 'bg-amber-600 dark:bg-amber-400',
  },
  info: {
    Icon: Info,
    iconClass: 'text-blue-600 dark:text-blue-400',
    borderClass: 'border-blue-600/25 dark:border-blue-400/25',
    barClass: 'bg-blue-600 dark:bg-blue-400',
  },
  loading: {
    Icon: Loader2,
    iconClass: 'text-primary',
    borderClass: 'border-border',
    barClass: 'bg-primary',
    spin: true,
  },
  default: {
    Icon: Bell,
    iconClass: 'text-foreground',
    borderClass: 'border-border',
    barClass: 'bg-primary',
  },
};

const ENTER_EASE = [0.16, 1, 0.3, 1] as const;
const EXIT_EASE = [0.4, 0, 1, 1] as const;

function ToastCard({ toast }: { toast: ToastItem }) {
  const prefersReducedMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const [hovered, setHovered] = useState(false);

  const remainingRef = useRef<{ id: string; version: number; ms: number }>({
    id: toast.id,
    version: toast.progressVersion,
    ms: toast.duration,
  });
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!Number.isFinite(toast.duration) || toast.duration <= 0) return;

    if (
      remainingRef.current.id !== toast.id ||
      remainingRef.current.version !== toast.progressVersion
    ) {
      remainingRef.current = {
        id: toast.id,
        version: toast.progressVersion,
        ms: toast.duration,
      };
    }

    if (hovered) return;

    const waitMs = Math.max(0, remainingRef.current.ms);
    const startedAt = performance.now();

    const timer = window.setTimeout(() => {
      dismissToast(toast.id);
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
      const elapsed = performance.now() - startedAt;
      remainingRef.current = {
        ...remainingRef.current,
        ms: Math.max(0, waitMs - elapsed),
      };
    };
  }, [toast.id, toast.duration, toast.progressVersion, hovered]);

  const meta = VARIANT_META[toast.type];
  const { Icon } = meta;
  const hasDescription = Boolean(toast.description);
  const hasAction = Boolean(toast.action);
  const showProgress = Number.isFinite(toast.duration) && toast.duration > 0;
  const isAssertive = toast.type === 'error' || toast.type === 'warning';

  const handleActionClick = () => {
    if (!toast.action) return;
    const { onClick, successLabel } = toast.action;
    try {
      onClick();
    } catch {
      // Bỏ qua lỗi callback để vẫn đóng hoặc cập nhật thông báo mượt mà
    }
    if (successLabel) {
      updateToast(toast.id, {
        type: 'success',
        title: successLabel,
        description: undefined,
        action: undefined,
        duration: 1600,
      });
    } else {
      dismissToast(toast.id);
    }
  };

  return (
    <motion.div
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: -14, scale: 0.96 }
      }
      animate={
        prefersReducedMotion
          ? { opacity: 1, transition: { duration: 0.14 } }
          : { opacity: 1, y: 0, scale: 1, transition: { duration: 0.26, ease: ENTER_EASE } }
      }
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: { duration: 0.1 } }
          : {
              opacity: 0,
              y: -10,
              scale: 0.97,
              transition: { duration: 0.16, ease: EXIT_EASE },
            }
      }
      style={{ willChange: 'transform, opacity' }}
      className="pointer-events-none absolute top-0 inset-x-0 flex justify-center"
    >
      <div
        role={isAssertive ? 'alert' : 'status'}
        aria-live={isAssertive ? 'assertive' : 'polite'}
        aria-atomic="true"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onPointerDown={(e) => {
          swipeStartRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start) return;
          const dx = e.clientX - start.x;
          const dy = e.clientY - start.y;
          if (dy < -24 || Math.abs(dx) > 56) {
            dismissToast(toast.id);
          }
        }}
        onPointerCancel={() => {
          swipeStartRef.current = null;
        }}
        className={cn(
          isPresent ? 'pointer-events-auto' : 'pointer-events-none',
          'relative overflow-hidden rounded-[12px] border bg-card text-foreground select-none',
          'shadow-[0_12px_32px_-8px_rgba(0,0,0,0.18),0_2px_8px_-2px_rgba(0,0,0,0.08)]',
          'dark:shadow-[0_14px_36px_-6px_rgba(0,0,0,0.55),0_2px_10px_-2px_rgba(0,0,0,0.35)]',
          meta.borderClass,
          hasDescription
            ? 'w-[min(92vw,390px)] px-4 py-3'
            : hasAction
              ? 'min-w-[min(88vw,300px)] max-w-[min(92vw,440px)] px-3.5 py-2.5'
              : 'max-w-[min(92vw,440px)] px-3.5 py-2.5'
        )}
      >
        <div
          className={cn(
            'flex gap-2.5',
            hasDescription ? 'items-start' : 'items-center',
            !hasDescription && hasAction && 'justify-between gap-3'
          )}
        >
          <Icon
            aria-hidden="true"
            className={cn(
              'w-4 h-4 shrink-0',
              hasDescription && 'mt-[2px]',
              meta.iconClass,
              meta.spin && 'animate-spin'
            )}
          />

          <div className="min-w-0 flex-1 text-left">
            <p className="text-[12.5px] font-semibold leading-[1.35] text-foreground break-words">
              {toast.title}
            </p>
            {hasDescription && (
              <p className="mt-0.5 text-[11.5px] leading-[1.45] text-muted-foreground break-words">
                {toast.description}
              </p>
            )}
            {hasDescription && toast.action && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={handleActionClick}
                  className="inline-flex h-7 items-center justify-center rounded-[6px] bg-primary px-3 text-[11px] font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 active:scale-[0.97] cursor-pointer"
                >
                  {toast.action.label}
                </button>
              </div>
            )}
          </div>

          {!hasDescription && toast.action && (
            <button
              type="button"
              onClick={handleActionClick}
              className="inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-[6px] bg-primary px-3 text-[11px] font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 active:scale-[0.97] cursor-pointer"
            >
              {toast.action.label}
            </button>
          )}
        </div>

        {showProgress && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-foreground/[0.06]"
          >
            <div
              key={`${toast.id}-${toast.progressVersion}`}
              className={cn('h-full w-full origin-left', meta.barClass)}
              style={{
                animation: `toast-progress-shrink ${toast.duration}ms linear forwards`,
                animationPlayState: hovered ? 'paused' : 'running',
              }}
            />
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function GooeyToastProvider() {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const activeToast = useSyncExternalStore(
    subscribeToast,
    getToastSnapshot,
    getToastServerSnapshot
  );

  useEffect(() => {
    if (!activeToast) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissToast(activeToast.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeToast]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="gooey-toast-portal-root"
      className="pointer-events-none fixed inset-x-0 z-[999999999] flex justify-center px-4"
      style={{ top: 'calc(env(safe-area-inset-top) + 72px)' }}
    >
      <div className="relative flex w-full justify-center">
        <AnimatePresence initial={false}>
          {activeToast && <ToastCard key={activeToast.id} toast={activeToast} />}
        </AnimatePresence>
      </div>
    </div>,
    document.body
  );
}
