import type { NextConfig } from "next";

// Chỉ cho phép tối ưu ảnh và kết nối CSP tới đúng host Worker đã cấu hình (không mở cho mọi *.workers.dev)
function getWorkerUrlInfo(): { hostname: string; origin: string } | null {
  const raw = process.env.NEXT_PUBLIC_CLOUDFLARE_WORKER_URL || process.env.CLOUDFLARE_WORKER_URL;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return { hostname: parsed.hostname, origin: parsed.origin };
  } catch {
    return null;
  }
}

const workerInfo = getWorkerUrlInfo();

const scriptSrcDirectives = [
  "'self'",
  "'unsafe-inline'",
  ...(process.env.NODE_ENV !== 'production' ? ["'unsafe-eval'"] : []),
  'https://va.vercel-scripts.com',
].join(' ');

const imgSrcDirectives = [
  "'self'",
  'blob:',
  'data:',
  'https://api.dicebear.com',
  'https://lh3.googleusercontent.com',
  'https://img.vietqr.io',
  ...(workerInfo ? [workerInfo.origin] : []),
].join(' ');

const connectSrcDirectives = [
  "'self'",
  'https://vitals.vercel-insights.com',
  'https://va.vercel-scripts.com',
  ...(workerInfo ? [workerInfo.origin] : []),
].join(' ');

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSrcDirectives}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${imgSrcDirectives}`,
  "font-src 'self' data:",
  `connect-src ${connectSrcDirectives}`,
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  compress: true,
  poweredByHeader: false,

  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 2592000,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.dicebear.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'img.vietqr.io',
      },
      ...(workerInfo ? [{ protocol: 'https' as const, hostname: workerInfo.hostname }] : []),
    ],
    localPatterns: [
      {
        pathname: '/api/image/**',
      },
      {
        pathname: '/**',
        search: '',
      },
    ],
  },

  experimental: {
    serverActions: {
      bodySizeLimit: '5mb',
    },
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        ],
      },
    ];
  },
};

export default nextConfig;
