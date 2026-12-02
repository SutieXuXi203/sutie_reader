'use client';

const IMAGE_CACHE_PREFIX = 'sutie-reader-images-';
const CACHE_OWNER_KEY = 'sutie-image-cache-owner';

/**
 * Xóa toàn bộ ảnh truyện mà Service Worker đã lưu trên máy.
 * Service Worker trả ảnh từ cache mà KHÔNG hỏi lại server, nên khi đăng xuất / đổi tài khoản
 * phải xóa để người dùng kế tiếp trên cùng máy không xem được ảnh của tài khoản trước.
 */
export async function clearImageCache(): Promise<void> {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_IMAGE_CACHE' });
  } catch {
    // bỏ qua
  }
  try {
    if (typeof caches === 'undefined') return;
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith(IMAGE_CACHE_PREFIX)).map((n) => caches.delete(n)));
  } catch {
    // CacheStorage có thể bị chặn (chế độ riêng tư) — không ảnh hưởng chức năng
  }
}

/** Gọi khi biết người dùng hiện tại: nếu khác chủ sở hữu cache trước đó thì xóa cache ảnh. */
export function syncImageCacheOwner(userId: string | null): void {
  try {
    const owner = userId || '';
    const previous = window.localStorage.getItem(CACHE_OWNER_KEY);
    if (previous !== null && previous !== owner) {
      void clearImageCache();
    }
    window.localStorage.setItem(CACHE_OWNER_KEY, owner);
  } catch {
    // localStorage bị chặn: xóa cache cho an toàn khi không có người dùng
    if (!userId) void clearImageCache();
  }
}
