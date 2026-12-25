import type { Metadata, Viewport } from "next";
import { getSiteUrl } from "@/lib/siteUrl";
import localFont from "next/font/local";
import { Providers } from "@/providers/ThemeProvider";
import { SmoothScrollProvider } from "@/providers/SmoothScrollProvider";
import { UploadProgressProvider } from "@/providers/UploadProgressProvider";
import { SiteNav } from "@/components/SiteNav";
import { SitePreloader } from "@/components/SitePreloader";
import { GooeyToastProvider } from "@/components/GooeyToastProvider";
import { DevPointerCaptureGuard } from "@/components/DevPointerCaptureGuard";
import { DevToolsProtection } from "@/components/DevToolsProtection";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { RouteAwareStars } from "@/components/RouteAwareStars";
import "./globals.css";
import { cn } from "@/lib/utils";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { getCurrentUser } from "@/lib/server-auth";

// Chỉ nạp 3 trọng số thường được dùng thực tế (400/500/700), đã subset Latin + tiếng Việt
// và nén WOFF2 (~166KB thay vì ~880KB OTF). Các weight 100–300 rơi về Regular,
// 600–900 rơi về Bold theo thuật toán khớp font của trình duyệt.
const sfPro = localFont({
  src: [
    {
      path: "../../public/fonts/SFPRODISPLAYREGULAR.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../public/fonts/SFPRODISPLAYMEDIUM.woff2",
      weight: "500",
      style: "normal",
    },
    {
      path: "../../public/fonts/SFPRODISPLAYBOLD.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-sans",
  display: "swap",
});

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Sutie Reader – Đọc truyện trực tuyến",
  description:
    "Tìm truyện theo tên, tác giả hoặc dịch giả trên Sutie Reader. Đăng nhập để đọc từng chương và tiếp tục từ trang đã lưu.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  openGraph: {
    type: "website",
    siteName: "Sutie Reader",
    title: "Sutie Reader – Đọc truyện trực tuyến",
    description:
      "Tìm truyện theo tên, tác giả hoặc dịch giả trên Sutie Reader. Đăng nhập để đọc từng chương và tiếp tục từ trang đã lưu.",
    images: [
      {
        url: "/logo.png",
        width: 512,
        height: 512,
        alt: "Logo Sutie Reader",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "Sutie Reader – Đọc truyện trực tuyến",
    description:
      "Tìm truyện theo tên, tác giả hoặc dịch giả trên Sutie Reader. Đăng nhập để đọc từng chương và tiếp tục từ trang đã lưu.",
    images: ["/logo.png"],
  },
};
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialUser = await getCurrentUser();

  return (
    <html lang="vi" suppressHydrationWarning className={cn("font-sans", sfPro.variable)}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                if (typeof Element !== 'undefined' && Element.prototype) {
                  var origSetAttr = Element.prototype.setAttribute;
                  Element.prototype.setAttribute = function(name, value) {
                    if (name === 'bis_skin_checked') return;
                    return origSetAttr.call(this, name, value);
                  };
                }
                try {
                  if (sessionStorage.getItem('lubu:preloader-seen') === '1') {
                    document.documentElement.setAttribute('data-preloader-seen', '');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body
        className={`${sfPro.variable} font-sans antialiased bg-background text-foreground relative`}
        suppressHydrationWarning
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-[8px] focus:bg-primary focus:text-primary-foreground focus:text-xs focus:font-bold focus:shadow-lg"
        >
          Chuyển đến nội dung chính
        </a>
        <RouteAwareStars />
        <Providers initialUser={initialUser}>
          <UploadProgressProvider>
            <SmoothScrollProvider>
              <SitePreloader />
              <div className="relative z-10 flex flex-col min-h-screen min-h-dvh">
                <ServiceWorkerRegistration />
                <DevPointerCaptureGuard />
                <DevToolsProtection />
                <SiteNav />
                {children}
                <GooeyToastProvider />
              </div>
            </SmoothScrollProvider>
          </UploadProgressProvider>
        </Providers>
        <SpeedInsights />
      </body>
    </html>
  );
}
