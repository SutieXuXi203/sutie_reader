'use client';

import { useState, useCallback, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Landmark,
  Loader2,
  MessageSquareHeart,
  QrCode,
  RefreshCw,
  Smartphone,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/providers/AuthContext';
import { notify } from '@/lib/notify';
import { cn } from '@/lib/utils';
import {
  DONATE_PRESET_AMOUNTS,
  VIETQR_BANK_APPS,
  buildVietQrDeeplink,
  buildVietQrImageUrl,
  findVietQrBankApp,
  formatVndNumber,
  parseDonateAmount,
} from '@/lib/vietqr';

export interface DonateBankInfo {
  bankCode: string;
  bankName: string;
  branch: string;
  accountName: string;
  accountNumber: string;
  defaultNote: string;
  qrImageSrc: string;
}

interface DonateInvoiceState {
  code: string;
  token: string;
  donorName: string;
  donorMessage: string;
  amount: number;
  transferContent: string;
  status: 'pending' | 'paid';
  paidAmount?: number;
  paidAt?: string | null;
  createdAt?: string;
}

const PREFERRED_BANK_STORAGE_KEY = 'sutie:donate-bank';
const ACTIVE_INVOICE_STORAGE_KEY = 'sutie:donate-active-invoice';
const DEFAULT_BANK_ID = 'bidv';
const INVOICE_MAX_POLL_AGE_MS = 20 * 60 * 1000;
const subscribeNoop = () => () => {};

function readSavedBankId(): string {
  if (typeof window === 'undefined') return DEFAULT_BANK_ID;
  try {
    const saved = window.localStorage.getItem(PREFERRED_BANK_STORAGE_KEY);
    if (saved && findVietQrBankApp(saved)) return saved;
  } catch {
    // Trình duyệt chặn storage
  }
  return DEFAULT_BANK_ID;
}

let cachedInvoiceRaw: string | null = null;
let cachedInvoiceParsed: DonateInvoiceState | null = null;

function readSavedInvoice(): DonateInvoiceState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_INVOICE_STORAGE_KEY);
    if (!raw) {
      cachedInvoiceRaw = null;
      cachedInvoiceParsed = null;
      return null;
    }
    if (raw === cachedInvoiceRaw) return cachedInvoiceParsed;

    const parsed = JSON.parse(raw) as Partial<DonateInvoiceState>;
    if (!parsed?.code || !parsed?.token || !parsed?.transferContent) {
      return null;
    }
    if (parsed.createdAt) {
      const age = Date.now() - new Date(parsed.createdAt).getTime();
      if (Number.isFinite(age) && age > 30 * 60 * 1000 && parsed.status !== 'paid') {
        window.sessionStorage.removeItem(ACTIVE_INVOICE_STORAGE_KEY);
        return null;
      }
    }
    cachedInvoiceRaw = raw;
    cachedInvoiceParsed = parsed as DonateInvoiceState;
    return cachedInvoiceParsed;
  } catch {
    return null;
  }
}

function persistInvoice(invoice: DonateInvoiceState | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!invoice) {
      window.sessionStorage.removeItem(ACTIVE_INVOICE_STORAGE_KEY);
      cachedInvoiceRaw = null;
      cachedInvoiceParsed = null;
      return;
    }
    const raw = JSON.stringify(invoice);
    window.sessionStorage.setItem(ACTIVE_INVOICE_STORAGE_KEY, raw);
    cachedInvoiceRaw = raw;
    cachedInvoiceParsed = invoice;
  } catch {
    // Trình duyệt chặn storage
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback bên dưới nếu quyền clipboard bị hạn chế
    }
  }

  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function triggerFileDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Chuyển SVG từ img.vietqr.io sang ảnh PNG 2x (1080x1280) để thư viện ảnh trên iOS/Android
 * và mọi app ngân hàng đều quét được ổn định.
 */
async function renderSvgUrlToPngBlob(svgUrl: string): Promise<Blob> {
  const res = await fetch(svgUrl, { mode: 'cors' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const svgText = (await res.text()).replace(/<text[^>]*>Số tiền:\s*0đ<\/text>/i, '');
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể dựng ảnh QR'));
      el.src = objectUrl;
    });

    const width = Math.max(img.naturalWidth || 540, 540) * 2;
    const height = Math.max(img.naturalHeight || 640, 640) * 2;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D không khả dụng');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!pngBlob) throw new Error('Không thể xuất PNG');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function DonateClient({
  bankInfo,
  siteUrl,
}: {
  bankInfo: DonateBankInfo;
  siteUrl: string;
}) {
  const { user } = useAuth();

  // Form tạo hóa đơn (Bước 1)
  const [donorNameOverride, setDonorNameOverride] = useState<string | null>(null);
  const donorNameInput = donorNameOverride ?? (user?.name || '');
  const [donorMessageInput, setDonorMessageInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [isCreatingInvoice, setIsCreatingInvoice] = useState(false);

  // Hóa đơn hiện tại (Bước 2 & 3)
  const savedInvoice = useSyncExternalStore(
    subscribeNoop,
    readSavedInvoice,
    () => null
  );
  const [invoiceOverride, setInvoiceOverride] = useState<DonateInvoiceState | null | undefined>(
    undefined
  );
  const activeInvoice = invoiceOverride === undefined ? savedInvoice : invoiceOverride;

  const setActiveInvoice = useCallback((next: DonateInvoiceState | null) => {
    persistInvoice(next);
    setInvoiceOverride(next);
  }, []);

  // Ngân hàng hay dùng
  const savedBankId = useSyncExternalStore(
    subscribeNoop,
    readSavedBankId,
    () => DEFAULT_BANK_ID
  );
  const [bankIdOverride, setBankIdOverride] = useState<string | null>(null);
  const selectedBankId = bankIdOverride ?? savedBankId;

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadedQrUrl, setLoadedQrUrl] = useState<string | null>(null);
  const [failedQrUrl, setFailedQrUrl] = useState<string | null>(null);
  const [isDownloadingQr, setIsDownloadingQr] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const parsedAmount = useMemo(() => parseDonateAmount(amountInput), [amountInput]);

  const selectBank = useCallback((bankId: string) => {
    if (!findVietQrBankApp(bankId)) return;
    setBankIdOverride(bankId);
    try {
      window.localStorage.setItem(PREFERRED_BANK_STORAGE_KEY, bankId);
    } catch {
      // Bỏ qua nếu trình duyệt chặn storage
    }
  }, []);

  const handleAmountInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parseDonateAmount(e.target.value);
    setAmountInput(parsed > 0 ? formatVndNumber(parsed) : '');
  }, []);

  const handlePresetSelect = useCallback(
    (preset: number) => {
      const nextAmount = parsedAmount === preset ? 0 : preset;
      setAmountInput(nextAmount > 0 ? formatVndNumber(nextAmount) : '');
    },
    [parsedAmount]
  );

  const handleClearAmount = useCallback(() => {
    setAmountInput('');
  }, []);

  const handleCreateInvoice = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isCreatingInvoice) return;

      if (parsedAmount > 0 && parsedAmount < 1000) {
        notify.warning('Số tiền tối thiểu là 1.000đ', 'Hoặc để trống để tự nhập khi chuyển khoản.');
        return;
      }

      setIsCreatingInvoice(true);
      try {
        const res = await fetch('/api/donate/invoices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            donorName: donorNameInput.trim(),
            donorMessage: donorMessageInput.trim(),
            amount: parsedAmount,
          }),
        });

        const data = (await res.json()) as Partial<DonateInvoiceState> & { error?: string };
        if (!res.ok || !data.code || !data.token || !data.transferContent) {
          notify.error(data.error || 'Không thể tạo hóa đơn lúc này');
          return;
        }

        const created: DonateInvoiceState = {
          code: data.code,
          token: data.token,
          donorName: data.donorName || 'Độc giả ẩn danh',
          donorMessage: data.donorMessage || '',
          amount: data.amount ?? 0,
          transferContent: data.transferContent,
          status: data.status === 'paid' ? 'paid' : 'pending',
          createdAt: data.createdAt || new Date().toISOString(),
        };

        setLoadedQrUrl(null);
        setFailedQrUrl(null);
        setActiveInvoice(created);
        notify.success(`Đã tạo hóa đơn ${created.code}`, 'Quét mã QR hoặc mở app ngân hàng để chuyển khoản.');
      } catch {
        notify.error('Lỗi kết nối khi tạo hóa đơn', 'Vui lòng thử lại sau.');
      } finally {
        setIsCreatingInvoice(false);
      }
    },
    [donorMessageInput, donorNameInput, isCreatingInvoice, parsedAmount, setActiveInvoice]
  );

  const checkInvoiceStatus = useCallback(
    async (invoice: DonateInvoiceState, manual = false) => {
      if (manual) setIsCheckingStatus(true);
      try {
        const res = await fetch(
          `/api/donate/invoices/${encodeURIComponent(invoice.code)}?token=${encodeURIComponent(invoice.token)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) {
          if (manual) notify.warning('Chưa tìm thấy cập nhật mới cho hóa đơn');
          return;
        }
        const data = (await res.json()) as Partial<DonateInvoiceState>;
        if (data.status === 'paid') {
          const updated: DonateInvoiceState = {
            ...invoice,
            status: 'paid',
            paidAmount: data.paidAmount ?? invoice.amount,
            paidAt: data.paidAt ?? new Date().toISOString(),
          };
          setActiveInvoice(updated);
          const receivedAmount = updated.paidAmount || updated.amount;
          notify.success(
            receivedAmount > 0 ? `Đã nhận ${formatVndNumber(receivedAmount)}đ!` : 'Đã nhận được tiền ủng hộ!',
            `Cảm ơn ${updated.donorName} đã ủng hộ Sutie Reader.`
          );
        } else if (manual) {
          notify.info('Đang chờ xác nhận chuyển khoản', 'Nếu vừa chuyển xong, vui lòng đợi vài giây rồi thử lại.');
        }
      } catch {
        if (manual) notify.error('Không thể kiểm tra trạng thái lúc này');
      } finally {
        if (manual) setIsCheckingStatus(false);
      }
    },
    [setActiveInvoice]
  );

  // Tự động kiểm tra trạng thái thanh toán khi hóa đơn đang chờ
  useEffect(() => {
    if (!activeInvoice || activeInvoice.status !== 'pending') return;

    const createdMs = activeInvoice.createdAt ? new Date(activeInvoice.createdAt).getTime() : Date.now();
    const isExpiredPoll = Number.isFinite(createdMs) && Date.now() - createdMs > INVOICE_MAX_POLL_AGE_MS;
    if (isExpiredPoll) return;

    const poll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void checkInvoiceStatus(activeInvoice, false);
    };

    const interval = setInterval(poll, 4000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkInvoiceStatus(activeInvoice, false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeInvoice, checkInvoiceStatus]);

  const dynamicQrUrl = useMemo(() => {
    if (!activeInvoice) return null;
    return buildVietQrImageUrl({
      bankCode: bankInfo.bankCode,
      accountNumber: bankInfo.accountNumber,
      accountName: bankInfo.accountName,
      amount: activeInvoice.amount,
      addInfo: activeInvoice.transferContent,
      template: 'compact2',
    });
  }, [activeInvoice, bankInfo]);

  const showDynamicQr = Boolean(dynamicQrUrl && failedQrUrl !== dynamicQrUrl);
  const isDynamicQrLoading = Boolean(
    showDynamicQr && dynamicQrUrl && loadedQrUrl !== dynamicQrUrl
  );

  const selectedBank = useMemo(
    () => findVietQrBankApp(selectedBankId) ?? VIETQR_BANK_APPS[0],
    [selectedBankId]
  );

  const popularBanks = useMemo(
    () => VIETQR_BANK_APPS.filter((app) => app.popular),
    []
  );
  const autofillBanks = useMemo(
    () => VIETQR_BANK_APPS.filter((app) => app.autofill),
    []
  );
  const manualCopyBanks = useMemo(
    () => VIETQR_BANK_APPS.filter((app) => !app.autofill),
    []
  );

  const deeplinkUrl = useMemo(() => {
    if (!activeInvoice) return '#';
    const callbackUrl = siteUrl.startsWith('https://') ? `${siteUrl}/donate` : undefined;
    return buildVietQrDeeplink({
      appId: selectedBank.id,
      recipientBankCode: bankInfo.bankCode,
      accountNumber: bankInfo.accountNumber,
      accountName: bankInfo.accountName,
      amount: activeInvoice.amount,
      addInfo: activeInvoice.transferContent,
      callbackUrl,
    });
  }, [activeInvoice, selectedBank.id, bankInfo, siteUrl]);

  const handleCopy = useCallback(async (key: string, label: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (!ok) {
      notify.error('Không thể sao chép', 'Vui lòng chọn và sao chép thủ công.');
      return;
    }

    setCopiedKey(key);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
    notify.success(`Đã sao chép ${label.toLowerCase()}`, value);
  }, []);

  const handleOpenBankApp = useCallback(() => {
    if (!activeInvoice) return;
    void copyTextToClipboard(bankInfo.accountNumber);

    if (selectedBank.autofill) {
      const amountLabel = activeInvoice.amount > 0 ? `${formatVndNumber(activeInvoice.amount)}đ · ` : '';
      notify.success(
        `Đang mở ${selectedBank.appName}`,
        `${amountLabel}Nội dung: ${activeInvoice.transferContent}`
      );
      return;
    }

    notify.info(
      `Đã sao chép STK ${bankInfo.accountNumber}`,
      `Đang mở ${selectedBank.appName} · Nội dung: ${activeInvoice.transferContent}`
    );
  }, [activeInvoice, bankInfo.accountNumber, selectedBank]);

  const handleDownloadQr = useCallback(async () => {
    if (!activeInvoice) return;
    const amountSuffix = activeInvoice.amount > 0 ? `-${activeInvoice.amount}d` : '';
    const filename = `VietQR-${activeInvoice.code}${amountSuffix}.png`;

    if (!showDynamicQr || !dynamicQrUrl) {
      triggerFileDownload(bankInfo.qrImageSrc, filename);
      notify.success(
        'Đang tải ảnh QR',
        `Nhớ nhập nội dung ${activeInvoice.transferContent} khi chuyển khoản.`
      );
      return;
    }

    setIsDownloadingQr(true);
    try {
      const pngBlob = await renderSvgUrlToPngBlob(dynamicQrUrl);
      const blobUrl = URL.createObjectURL(pngBlob);
      triggerFileDownload(blobUrl, filename);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      notify.success(
        'Đã tải ảnh QR (.png)',
        `Mã hóa đơn ${activeInvoice.code}${activeInvoice.amount > 0 ? ` · ${formatVndNumber(activeInvoice.amount)}đ` : ''}`
      );
    } catch {
      triggerFileDownload(bankInfo.qrImageSrc, `VietQR-${bankInfo.bankCode}-${bankInfo.accountNumber}.png`);
      notify.warning(
        'Đã tải ảnh QR dự phòng',
        `Vui lòng nhập nội dung: ${activeInvoice.transferContent}`
      );
    } finally {
      setIsDownloadingQr(false);
    }
  }, [activeInvoice, bankInfo, dynamicQrUrl, showDynamicQr]);

  const handleResetToCreate = useCallback(() => {
    setActiveInvoice(null);
    setLoadedQrUrl(null);
    setFailedQrUrl(null);
  }, [setActiveInvoice]);

  const copyFields = activeInvoice
    ? [
        {
          key: 'accountNumber',
          label: 'Số tài khoản',
          copyLabel: 'số tài khoản',
          value: bankInfo.accountNumber,
          highlight: true,
        },
        {
          key: 'accountName',
          label: 'Chủ tài khoản',
          copyLabel: 'tên chủ tài khoản',
          value: bankInfo.accountName,
        },
        {
          key: 'transferNote',
          label: 'Nội dung (giữ nguyên mã)',
          copyLabel: 'nội dung chuyển khoản',
          value: activeInvoice.transferContent,
          highlight: true,
        },
      ]
    : [];

  return (
    <div className="min-h-screen text-foreground transition-colors pt-24 pb-12 flex flex-col relative">
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex-1 flex flex-col items-center">
        <div className={cn('w-full mt-2 sm:mt-4', activeInvoice ? 'max-w-4xl' : 'max-w-2xl')}>
          <div className="mb-5">
            <Link
              href="/"
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'sm' }),
                '-ml-4 text-primary rounded-[8px] hover:bg-secondary transition-colors font-bold'
              )}
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Quay lại trang chủ
            </Link>
          </div>

          <section className="border border-border bg-card/80 backdrop-blur-md rounded-[8px] p-5 sm:p-8 shadow-sm">
            <div className="text-center max-w-xl mx-auto mb-7">
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary mb-2 inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary border border-border/80">
                <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500/20" />
                Donate · Ủng hộ
              </p>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground mb-2">
                Tiếp sức cho Sutie Reader
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Nếu bạn yêu thích bản dịch và muốn ủng hộ, mỗi ly cà phê bạn gửi đều là nguồn động lực quý giá giúp Sutie duy trì máy chủ và ra chương mới đều đặn hơn.
              </p>
            </div>

            {!activeInvoice ? (
              /* BƯỚC 1: TẠO HÓA ĐƠN TRƯỚC KHI HIỂN THỊ QR */
              <form onSubmit={handleCreateInvoice} className="space-y-5">
                <div className="rounded-[8px] border border-border bg-secondary/35 p-4 sm:p-5 space-y-4">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-primary" />
                    1. Thông tin người ủng hộ
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="donate-name"
                        className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1"
                      >
                        Tên / Biệt danh của bạn
                      </label>
                      <Input
                        id="donate-name"
                        type="text"
                        maxLength={80}
                        value={donorNameInput}
                        onChange={(e) => setDonorNameOverride(e.target.value)}
                        placeholder="Ví dụ: Minh (trống = ẩn danh)"
                        className="h-9 rounded-[8px] bg-background text-xs font-semibold"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="donate-message"
                        className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1"
                      >
                        Lời nhắn gửi nhóm dịch (tuỳ chọn)
                      </label>
                      <div className="relative">
                        <Input
                          id="donate-message"
                          type="text"
                          maxLength={160}
                          value={donorMessageInput}
                          onChange={(e) => setDonorMessageInput(e.target.value)}
                          placeholder="Ví dụ: Chúc nhóm ra chap đều nhé!"
                          className="h-9 pl-8 rounded-[8px] bg-background text-xs"
                        />
                        <MessageSquareHeart className="pointer-events-none w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-[8px] border border-border bg-secondary/35 p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-primary" />
                      2. Chọn hoặc nhập số tiền
                    </h2>
                    {parsedAmount > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAmount}
                        className="text-[11px] font-semibold text-destructive hover:text-destructive/80 hover:bg-destructive/10 px-2 py-0.5 -mr-1 rounded-[6px] transition-colors inline-flex items-center gap-1"
                      >
                        <X className="w-3 h-3" />
                        Xoá số tiền
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {DONATE_PRESET_AMOUNTS.map((preset) => {
                      const isActive = parsedAmount === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handlePresetSelect(preset)}
                          className={cn(
                            'h-8 px-2 rounded-[8px] text-xs font-bold border transition-all active:scale-95',
                            isActive
                              ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                              : 'bg-background/80 text-foreground border-border hover:border-primary/40 hover:bg-secondary'
                          )}
                        >
                          {formatVndNumber(preset)}đ
                        </button>
                      );
                    })}
                  </div>

                  <div>
                    <label
                      htmlFor="donate-amount"
                      className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1"
                    >
                      Hoặc nhập số tiền tuỳ ý (bỏ trống nếu muốn tự nhập trên app)
                    </label>
                    <div className="relative">
                      <Input
                        id="donate-amount"
                        type="text"
                        inputMode="numeric"
                        value={amountInput}
                        onChange={handleAmountInputChange}
                        placeholder="Ví dụ: 50.000"
                        className="h-9 pr-12 rounded-[8px] bg-background text-sm font-mono font-bold"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted-foreground">
                        VNĐ
                      </span>
                    </div>
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={isCreatingInvoice}
                  className="w-full h-10 rounded-[8px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs sm:text-sm font-bold gap-2 shadow-xs"
                >
                  {isCreatingInvoice ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang tạo hóa đơn & mã QR...</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4" />
                      <span>
                        {parsedAmount > 0
                          ? `Tạo hóa đơn ${formatVndNumber(parsedAmount)}đ & hiển thị QR`
                          : 'Tạo hóa đơn & hiển thị mã QR'}
                      </span>
                    </>
                  )}
                </Button>
              </form>
            ) : activeInvoice.status === 'paid' ? (
              /* BƯỚC 3: ĐÃ NHẬN THANH TOÁN THÀNH CÔNG */
              <div className="rounded-[10px] border border-emerald-500/30 bg-emerald-500/5 p-6 sm:p-8 text-center max-w-xl mx-auto space-y-4">
                <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>

                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    Mã hóa đơn {activeInvoice.code} · Đã thanh toán
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-foreground">
                    Cảm ơn {activeInvoice.donorName}!
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Hệ thống đã xác nhận nhận thành công{' '}
                    <span className="font-bold text-foreground">
                      +{formatVndNumber(activeInvoice.paidAmount || activeInvoice.amount)}đ
                    </span>{' '}
                    và gửi thông báo đến Sutie.
                  </p>
                </div>

                {activeInvoice.donorMessage && (
                  <div className="rounded-[8px] border border-border bg-card/70 px-4 py-2.5 text-xs text-foreground italic">
                    “{activeInvoice.donorMessage}”
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <Button
                    type="button"
                    onClick={handleResetToCreate}
                    className="w-full sm:w-auto h-9 px-4 rounded-[8px] text-xs font-bold gap-1.5"
                  >
                    <Heart className="w-3.5 h-3.5" />
                    Tạo hóa đơn ủng hộ mới
                  </Button>
                  <Link
                    href="/"
                    className={cn(
                      buttonVariants({ variant: 'outline', size: 'sm' }),
                      'w-full sm:w-auto h-9 px-4 rounded-[8px] text-xs font-bold'
                    )}
                  >
                    Về trang chủ
                  </Link>
                </div>
              </div>
            ) : (
              /* BƯỚC 2: HÓA ĐƠN ĐÃ TẠO — HIỂN THỊ QR & CHỌN APP NGÂN HÀNG */
              <div className="space-y-6">
                {/* Thanh tóm tắt hóa đơn */}
                <div className="rounded-[8px] border border-border bg-secondary/45 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-extrabold px-2 py-0.5 rounded-[6px] bg-primary text-primary-foreground">
                        {activeInvoice.code}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        <Clock className="w-3.5 h-3.5 animate-pulse" />
                        Đang chờ chuyển khoản...
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      Người ủng hộ:{' '}
                      <span className="font-bold text-foreground">{activeInvoice.donorName}</span>
                      {' · '}
                      Số tiền:{' '}
                      <span className="font-bold text-foreground">
                        {activeInvoice.amount > 0
                          ? `${formatVndNumber(activeInvoice.amount)}đ`
                          : 'Tuỳ tâm'}
                      </span>
                    </p>
                    {activeInvoice.donorMessage && (
                      <p className="text-[11px] text-muted-foreground italic truncate">
                        Lời nhắn: “{activeInvoice.donorMessage}”
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isCheckingStatus}
                      onClick={() => checkInvoiceStatus(activeInvoice, true)}
                      className="h-8 px-2.5 rounded-[8px] text-xs font-semibold gap-1.5"
                    >
                      <RefreshCw className={cn('w-3.5 h-3.5', isCheckingStatus && 'animate-spin')} />
                      <span>Kiểm tra</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleResetToCreate}
                      className="h-8 px-2.5 rounded-[8px] text-xs font-semibold text-destructive hover:text-destructive/80 hover:bg-destructive/10"
                    >
                      Tạo hóa đơn khác
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,290px)_1fr] gap-6 lg:gap-8 items-start">
                  {/* Cột trái: Mã VietQR của hóa đơn */}
                  <div className="flex flex-col items-center w-full max-w-[290px] mx-auto order-2 lg:order-1">
                    <div className="relative w-full rounded-[12px] bg-white p-3 border border-border/80 shadow-sm ring-1 ring-black/5 overflow-hidden">
                      {showDynamicQr && dynamicQrUrl ? (
                        <Image
                          key={dynamicQrUrl}
                          src={dynamicQrUrl}
                          alt={`Mã VietQR hóa đơn ${activeInvoice.code} - ${bankInfo.accountName}`}
                          width={540}
                          height={640}
                          unoptimized
                          onLoad={() => setLoadedQrUrl(dynamicQrUrl)}
                          onError={() => setFailedQrUrl(dynamicQrUrl)}
                          className="w-full h-auto rounded-[6px] select-none"
                        />
                      ) : (
                        <Image
                          src={bankInfo.qrImageSrc}
                          alt={`Mã VietQR ${bankInfo.bankName} - ${bankInfo.accountName} - ${bankInfo.accountNumber}`}
                          width={540}
                          height={640}
                          priority
                          className="w-full h-auto rounded-[6px] select-none"
                        />
                      )}

                      {isDynamicQrLoading && (
                        <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-neutral-700">
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span className="text-[11px] font-semibold">Đang tạo mã QR...</span>
                        </div>
                      )}
                    </div>

                    <p className="mt-2.5 text-[11px] text-center text-muted-foreground leading-snug px-1">
                      QR đã gắn sẵn mã <span className="font-mono font-bold text-foreground">{activeInvoice.code}</span>
                      {activeInvoice.amount > 0 && (
                        <>
                          {' '}·{' '}
                          <span className="font-bold text-foreground">
                            {formatVndNumber(activeInvoice.amount)}đ
                          </span>
                        </>
                      )}
                    </p>

                    <Button
                      type="button"
                      variant="outline"
                      disabled={isDownloadingQr}
                      onClick={handleDownloadQr}
                      className="mt-2.5 w-full h-9 rounded-[8px] text-xs font-bold gap-2"
                    >
                      {isDownloadingQr ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang xuất ảnh PNG...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>Tải ảnh QR (.png)</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Cột phải: Chọn app ngân hàng + Thông tin sao chép */}
                  <div className="flex flex-col gap-5 min-w-0 order-1 lg:order-2">
                    <div className="rounded-[8px] border border-border bg-secondary/35 p-4 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5 text-primary" />
                          Mở nhanh app ngân hàng
                        </h2>
                        <span
                          className={cn(
                            'text-[10px] font-semibold px-2 py-0.5 rounded-full border',
                            selectedBank.autofill
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-background text-muted-foreground border-border'
                          )}
                        >
                          {selectedBank.autofill ? 'Hỗ trợ tự điền sẵn' : 'Mở app & tự copy STK'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {popularBanks.map((bank) => {
                          const isSelected = selectedBank.id === bank.id;
                          return (
                            <button
                              key={bank.id}
                              type="button"
                              onClick={() => selectBank(bank.id)}
                              className={cn(
                                'h-7 px-2.5 rounded-full text-[11px] font-semibold border transition-all inline-flex items-center gap-1.5',
                                isSelected
                                  ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                                  : 'bg-background/80 text-foreground border-border hover:border-primary/40 hover:bg-secondary'
                              )}
                            >
                              {bank.autofill && (
                                <span
                                  className={cn(
                                    'w-1.5 h-1.5 rounded-full shrink-0',
                                    isSelected
                                      ? 'bg-emerald-300 dark:bg-emerald-600'
                                      : 'bg-emerald-500'
                                  )}
                                  title="Hỗ trợ tự điền sẵn thông tin"
                                />
                              )}
                              <span>{bank.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-stretch">
                        <Select
                          value={selectedBank.id}
                          onValueChange={(val: string | null) => {
                            if (val) selectBank(val);
                          }}
                        >
                          <SelectTrigger className="!h-9 h-9 w-full rounded-[8px] bg-background border-border text-xs font-semibold">
                            <SelectValue placeholder="Chọn ứng dụng ngân hàng...">
                              {(val: string | null) => {
                                const app = (val && findVietQrBankApp(val)) || selectedBank;
                                return (
                                  <span className="truncate flex items-center gap-1.5">
                                    <span className="truncate">{app.appName}</span>
                                    {app.autofill && (
                                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                        · Tự điền
                                      </span>
                                    )}
                                  </span>
                                );
                              }}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent
                            data-lenis-prevent
                            align="start"
                            className="max-h-[280px] rounded-[10px] p-1"
                          >
                            <SelectGroup>
                              <SelectLabel className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                Tự điền sẵn số tiền & nội dung (5 app)
                              </SelectLabel>
                              {autofillBanks.map((bank) => (
                                <SelectItem key={bank.id} value={bank.id} className="text-xs py-1.5">
                                  <span className="font-semibold">{bank.appName}</span>
                                  <span className="text-[10px] text-muted-foreground">
                                    ({bank.shortLabel})
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectGroup>
                            <SelectSeparator />
                            <SelectGroup>
                              <SelectLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                Mở app & tự copy STK ({manualCopyBanks.length} app)
                              </SelectLabel>
                              {manualCopyBanks.map((bank) => (
                                <SelectItem key={bank.id} value={bank.id} className="text-xs py-1.5">
                                  <span className="font-semibold">{bank.appName}</span>
                                  <span className="text-[10px] text-muted-foreground">
                                    ({bank.shortLabel}
                                    {bank.androidOnly ? ' · Android' : ''})
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>

                        <a
                          href={deeplinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={handleOpenBankApp}
                          className="h-9 px-4 rounded-[8px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] shadow-xs whitespace-nowrap"
                        >
                          <span>Mở {selectedBank.shortLabel}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                      </div>

                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {selectedBank.autofill ? (
                          <>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              Tự điền sẵn:
                            </span>{' '}
                            Khi mở <span className="font-semibold text-foreground">{selectedBank.appName}</span> trên điện thoại, STK BIDV,{' '}
                            {activeInvoice.amount > 0
                              ? `số tiền ${formatVndNumber(activeInvoice.amount)}đ, `
                              : ''}
                            và nội dung{' '}
                            <span className="font-mono font-semibold text-foreground">
                              {activeInvoice.transferContent}
                            </span>{' '}
                            sẽ được truyền thẳng vào app. (Trên máy tính, quét mã QR bên cạnh.)
                          </>
                        ) : (
                          <>
                            App <span className="font-semibold text-foreground">{selectedBank.appName}</span> chưa hỗ trợ tự điền qua link ngoài — khi bấm nút, hệ thống sẽ{' '}
                            <span className="font-semibold text-foreground">tự copy STK {bankInfo.accountNumber}</span> rồi mở app, hoặc bạn tải ảnh QR bên cạnh để quét từ thư viện.
                          </>
                        )}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                          <Landmark className="w-3.5 h-3.5 text-primary" />
                          Thông tin chuyển khoản thủ công
                        </h2>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border">
                          {bankInfo.bankName} · {bankInfo.branch}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {copyFields.map((field) => {
                          const isCopied = copiedKey === field.key;
                          return (
                            <div
                              key={field.key}
                              className={cn(
                                'rounded-[8px] border px-3 py-2 flex items-center justify-between gap-2 transition-colors',
                                field.highlight
                                  ? 'border-primary/30 bg-secondary/70'
                                  : 'border-border bg-background/60'
                              )}
                            >
                              <div className="min-w-0">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                  {field.label}
                                </p>
                                <p
                                  className={cn(
                                    'text-foreground truncate select-all',
                                    field.highlight
                                      ? 'text-xs sm:text-sm font-mono font-extrabold tracking-wide'
                                      : 'text-xs font-bold'
                                  )}
                                >
                                  {field.value}
                                </p>
                              </div>

                              <Button
                                type="button"
                                variant={isCopied ? 'default' : 'ghost'}
                                size="icon-sm"
                                onClick={() => handleCopy(field.key, field.copyLabel, field.value)}
                                aria-label={`Sao chép ${field.copyLabel}`}
                                title={`Sao chép ${field.copyLabel}`}
                                className="shrink-0 rounded-[6px]"
                              >
                                {isCopied ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="border-t border-border/60 pt-4 mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                Cảm ơn bạn rất nhiều vì đã đọc truyện và đồng hành cùng Sutie!
              </span>
              <Link href="/contact" className="font-bold text-primary hover:underline shrink-0">
                Gửi lời nhắn cho mình →
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
