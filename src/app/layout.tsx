import type { Metadata } from "next";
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

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Lubu Corp",
  description:
    "Lubu Corp – Nền tảng đọc truyện tranh, tiểu thuyết và sáng tác nội dung sáng tạo.",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/logo.png", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/logo.png",
  },
  openGraph: {
    type: "website",
    siteName: "Lubu Corp",
    title: "Lubu Corp",
    description:
      "Lubu Corp – Nền tảng đọc truyện tranh, tiểu thuyết và sáng tác nội dung sáng tạo.",
    images: [
      {
        url: "/logo.png",
        width: 512,
        height: 512,
        alt: "Lubu Corp logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "Lubu Corp",
    description:
      "Lubu Corp – Nền tảng đọc truyện tranh, tiểu thuyết và sáng tác nội dung sáng tạo.",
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
          Bỏ qua điều hướng, đến nội dung chính
        </a>
        <div
          className="fixed top-14 inset-x-0 bottom-0 pointer-events-none z-0 transform-gpu [transform:translateZ(0)] will-change-transform"
          aria-hidden="true"
          style={{ contain: 'strict' }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,var(--primary)_1px,transparent_0)] bg-[size:28px_28px] opacity-[0.08] dark:opacity-[0.06]" />
          <div className="hidden sm:block absolute inset-0 bg-[linear-gradient(90deg,var(--foreground)_1px,transparent_1px),linear-gradient(var(--foreground)_1px,transparent_1px)] bg-[size:180px_180px] opacity-[0.04] dark:opacity-[0.055]" />
          <div className="absolute inset-0 bg-gradient-to-b from-background/0 via-background/0 to-background/35 dark:to-background/55" />
        </div>
        <Providers initialUser={initialUser}>
          <UploadProgressProvider>
            <SmoothScrollProvider>
              <SitePreloader />
              <div className="relative z-10 flex flex-col min-h-screen">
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
