'use client';

export type ToastVariant = 'default' | 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface ToastAction {
  label: string;
  onClick: () => void;
  successLabel?: string;
}

export interface ToastItem {
  id: string;
  type: ToastVariant;
  title: string;
  description?: string;
  action?: ToastAction;
  /** Thời gian hiển thị (ms). Đặt Infinity để không tự đóng (ví dụ trạng thái loading). */
  duration: number;
  /** Bộ đếm để reset thanh tiến trình khi toast cập nhật tại chỗ (ví dụ notify.promise). */
  progressVersion: number;
}

type PromiseConfig<T> = {
  loading: string;
  success: string | ((data: T) => string);
  error: string | ((error: unknown) => string);
  loadingDescription?: string;
  successDescription?: string | ((data: T) => string);
  errorDescription?: string | ((error: unknown) => string);
  duration?: number;
};

export type NotifyExtra =
  | string
  | {
      description?: string;
      action?: ToastAction;
      duration?: number;
    };

let currentToast: ToastItem | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

export function subscribeToast(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToastSnapshot(): ToastItem | null {
  return currentToast;
}

export function getToastServerSnapshot(): ToastItem | null {
  return null;
}

function createId(): string {
  sequence += 1;
  return `toast-${sequence}-${Date.now()}`;
}

export function dismissToast(id?: string) {
  if (!currentToast) return;
  if (id && currentToast.id !== id) return;
  currentToast = null;
  emitChange();
}

export function updateToast(
  id: string,
  patch: Partial<Omit<ToastItem, 'id' | 'progressVersion'>>
) {
  if (!currentToast || currentToast.id !== id) return;
  currentToast = {
    ...currentToast,
    ...patch,
    progressVersion: currentToast.progressVersion + 1,
  };
  emitChange();
}

function pushToast(
  type: ToastVariant,
  title: string,
  defaultDuration: number,
  extra?: NotifyExtra
): string {
  const description = typeof extra === 'string' ? extra : extra?.description;
  const action = typeof extra === 'object' ? extra?.action : undefined;
  const duration = (typeof extra === 'object' && extra?.duration) || defaultDuration;

  const id = createId();
  currentToast = {
    id,
    type,
    title,
    description,
    action,
    duration,
    progressVersion: 1,
  };
  emitChange();
  return id;
}

export const notify = {
  success: (title: string, extra?: NotifyExtra) => pushToast('success', title, 3500, extra),
  error: (title: string, extra?: NotifyExtra) => pushToast('error', title, 4000, extra),
  info: (title: string, extra?: NotifyExtra) => pushToast('info', title, 3500, extra),
  warning: (title: string, extra?: NotifyExtra) => pushToast('warning', title, 4000, extra),
  show: (title: string, extra?: NotifyExtra) => pushToast('default', title, 3500, extra),
  dismiss: dismissToast,
  promise: <T>(promise: Promise<T>, config: PromiseConfig<T>) => {
    const id = pushToast('loading', config.loading, Infinity, config.loadingDescription);
    const doneDuration = config.duration ?? 3500;

    promise.then(
      (data) => {
        const title = typeof config.success === 'function' ? config.success(data) : config.success;
        const description =
          typeof config.successDescription === 'function'
            ? config.successDescription(data)
            : config.successDescription;
        updateToast(id, { type: 'success', title, description, duration: doneDuration });
      },
      (err) => {
        const title = typeof config.error === 'function' ? config.error(err) : config.error;
        const description =
          typeof config.errorDescription === 'function'
            ? config.errorDescription(err)
            : config.errorDescription;
        updateToast(id, { type: 'error', title, description, duration: doneDuration });
      }
    );

    return id;
  },
};
