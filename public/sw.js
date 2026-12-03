// Sutie Reader - Client-Side Image Cache Service Worker
// Lưu trữ vĩnh viễn ảnh truyện trên máy người đọc (0đ, hoạt động offline, tốc độ 0ms)

// v3: chuyển sang network-first/revalidating để xóa cache ngay khi server trả 401/403 (thu hồi quyền chia sẻ)
const CACHE_NAME = 'sutie-reader-images-v3';
const MAX_IMAGE_ENTRIES = 800; // Giữ tối đa 800 ảnh truyện gần nhất trên máy

self.addEventListener('install', (event) => {
  // Kích hoạt ngay lập tức mà không cần chờ người dùng đóng tab
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Giành quyền kiểm soát ngay lập tức cho các tab đang mở
      await self.clients.claim();

      // Dọn dẹp các phiên bản cache cũ nếu có
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith('sutie-reader-images-') && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })()
  );
});

// Giới hạn dung lượng theo LRU có khóa tuần tự, tránh nhiều fetch song song cùng gọi trimCache gây race condition
let trimInFlight = null;
let trimRequested = false;

function scheduleTrimCache(cache, maxEntries) {
  trimRequested = true;
  if (trimInFlight) return trimInFlight;

  trimInFlight = (async () => {
    try {
      while (trimRequested) {
        trimRequested = false;
        const keys = await cache.keys();
        if (keys.length > maxEntries) {
          const deleteCount = keys.length - maxEntries;
          for (let i = 0; i < deleteCount; i++) {
            await cache.delete(keys[i]);
          }
        }
      }
    } catch {
      // Bỏ qua lỗi dọn dẹp cache
    } finally {
      trimInFlight = null;
    }
  })();

  return trimInFlight;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Chỉ xử lý các yêu cầu GET tải ảnh truyện qua API
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/image/')) return;

  // Nếu người dùng cố ý bấm nút Thử lại (retry có param ?t=...), lấy trực tiếp từ mạng
  if (url.searchParams.has('t')) return;

  // Ảnh gốc chỉ dành cho admin: không bao giờ lưu trên máy (máy dùng chung / đổi tài khoản)
  if (url.searchParams.get('raw') === '1' || url.searchParams.get('pre_scrambled') === '1') return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // Network-first / revalidating: luôn xác thực quyền với máy chủ (ETag 304 vẫn rất nhanh),
      // chỉ fallback về cache khi mất mạng/lỗi kết nối.
      try {
        const networkResponse = await fetch(request);

        // Nếu quyền bị thu hồi hoặc phiên hết hạn, xóa ngay bản cache cục bộ và trả về lỗi thật
        if (networkResponse.status === 401 || networkResponse.status === 403) {
          await cache.delete(request);
          return networkResponse;
        }

        // Chỉ lưu vào cache khi tải thành công (200 OK) và là dữ liệu ảnh không gắn no-store
        if (
          networkResponse.ok &&
          networkResponse.status === 200 &&
          (networkResponse.headers.get('content-type') || '').includes('image') &&
          !/no-store/i.test(networkResponse.headers.get('cache-control') || '')
        ) {
          await cache.put(request, networkResponse.clone());
          void scheduleTrimCache(cache, MAX_IMAGE_ENTRIES);
        }

        return networkResponse;
      } catch (fetchError) {
        // Khi mất mạng hoặc mạng lỗi, tra cứu trong cache để đọc offline
        const fallback = await cache.match(request);
        if (fallback) {
          return fallback;
        }
        throw fetchError;
      }
    })()
  );
});

// Trang gửi lệnh xóa cache ảnh khi đăng xuất / đổi tài khoản
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_IMAGE_CACHE') {
    event.waitUntil(
      caches.keys().then((names) =>
        Promise.all(names.filter((n) => n.startsWith('sutie-reader-images-')).map((n) => caches.delete(n)))
      )
    );
  }
});
