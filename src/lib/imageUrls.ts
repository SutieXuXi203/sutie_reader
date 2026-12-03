const STRIPPED_IMAGE_QUERY_PARAMS = [
  'v',
  'thumb',
  'type',
  'pid',
  'sig',
  'exp',
  'sub',
  'scramble',
  'seed',
  'rows',
  'cols',
] as const;

/**
 * Chuẩn hóa danh sách ảnh admin gửi lên: bỏ chuỗi truy vấn hiển thị/ký số (`v`, `thumb`, `type`, `pid`,
 * `sig`, `exp`, `sub`, `scramble`, ...) để không lưu vào DB các tham số tạm thời hay chữ ký hết hạn.
 */
export function normalizeImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((img): img is string => typeof img === 'string')
    .map((img) => {
      const trimmed = img.trim();
      if (!trimmed || !trimmed.includes('?')) return trimmed;
      try {
        const parsed = new URL(trimmed, 'https://dummy.com');
        if (parsed.searchParams.has('sig')) {
          parsed.search = '';
        } else {
          for (const key of STRIPPED_IMAGE_QUERY_PARAMS) {
            parsed.searchParams.delete(key);
          }
        }
        if (parsed.origin === 'https://dummy.com' && !trimmed.startsWith('https://dummy.com')) {
          const path = trimmed.startsWith('/') ? parsed.pathname : parsed.pathname.replace(/^\//, '');
          return `${path}${parsed.search}${parsed.hash}`;
        }
        return parsed.toString();
      } catch {
        // giữ nguyên chuỗi gốc
      }
      return trimmed;
    })
    .filter(Boolean);
}
