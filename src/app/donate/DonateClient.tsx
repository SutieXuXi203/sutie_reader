'use client';

import { useState, useCallback, useRef, useEffect, useMemo, useSyncExternalStore } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Landmark,
  Loader2,
  RotateCcw,
  Smartphone,
  Sparkles,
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
import { notify } from '@/lib/notify';
import { cn } from '@/lib/utils';
import {
  DEFAULT_DONATE_NOTE,
  DONATE_PRESET_AMOUNTS,
  VIETQR_BANK_APPS,
  buildVietQrDeeplink,
  buildVietQrImageUrl,
  findVietQrBankApp,
  formatVndNumber,
  parseDonateAmount,
  sanitizeTransferNote,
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

const PREFERRED_BANK_STORAGE_KEY = 'sutie:donate-bank';
const DEFAULT_BANK_ID = 'bidv';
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
  const [amountInput, setAmountInput] = useState('');
  const [noteInput, setNoteInput] = useState(bankInfo.defaultNote || DEFAULT_DONATE_NOTE);
  const [debouncedQr, setDebouncedQr] = useState({
    amount: 0,
    note: bankInfo.defaultNote || DEFAULT_DONATE_NOTE,
  });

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

  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const parsedAmount = useMemo(() => parseDonateAmount(amountInput), [amountInput]);
  const sanitizedNote = useMemo(
    () => sanitizeTransferNote(noteInput, bankInfo.defaultNote || DEFAULT_DONATE_NOTE),
    [noteInput, bankInfo.defaultNote]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQr({ amount: parsedAmount, note: sanitizedNote });
    }, 350);
    return () => clearTimeout(timer);
  }, [parsedAmount, sanitizedNote]);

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
      setDebouncedQr({ amount: nextAmount, note: sanitizedNote });
    },
    [parsedAmount, sanitizedNote]
  );

  const handleClearAmount = useCallback(() => {
    setAmountInput('');
    setDebouncedQr({ amount: 0, note: sanitizedNote });
  }, [sanitizedNote]);

  const handleResetNote = useCallback(() => {
    const def = bankInfo.defaultNote || DEFAULT_DONATE_NOTE;
    setNoteInput(def);
    setDebouncedQr((prev) => ({ ...prev, note: def }));
  }, [bankInfo.defaultNote]);

  const shouldUseDynamicQr =
    debouncedQr.amount > 0 || debouncedQr.note !== (bankInfo.defaultNote || DEFAULT_DONATE_NOTE);

  const dynamicQrUrl = useMemo(() => {
    if (!shouldUseDynamicQr) return null;
    return buildVietQrImageUrl({
      bankCode: bankInfo.bankCode,
      accountNumber: bankInfo.accountNumber,
      accountName: bankInfo.accountName,
      amount: debouncedQr.amount,
      addInfo: debouncedQr.note,
      template: 'compact2',
    });
  }, [shouldUseDynamicQr, bankInfo, debouncedQr]);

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
    const callbackUrl = siteUrl.startsWith('https://') ? `${siteUrl}/donate` : undefined;
    return buildVietQrDeeplink({
      appId: selectedBank.id,
      recipientBankCode: bankInfo.bankCode,
      accountNumber: bankInfo.accountNumber,
      accountName: bankInfo.accountName,
      amount: parsedAmount,
      addInfo: sanitizedNote,
      callbackUrl,
    });
  }, [selectedBank.id, bankInfo, parsedAmount, sanitizedNote, siteUrl]);

  const handleCopy = useCallback(async (key: string, label: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (!ok) {
      notify.error('Không thể sao chép tự động', 'Vui lòng chọn và sao chép thủ công.');
      return;
    }

    setCopiedKey(key);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopiedKey(null), 2000);
    notify.success(`Đã sao chép ${label.toLowerCase()}`, value);
  }, []);

  const handleOpenBankApp = useCallback(() => {
    void copyTextToClipboard(bankInfo.accountNumber);

    if (selectedBank.autofill) {
      const amountLabel = parsedAmount > 0 ? `${formatVndNumber(parsedAmount)}đ · ` : '';
      notify.success(
        `Đang mở ${selectedBank.appName}`,
        `${amountLabel}Nội dung "${sanitizedNote}" (đã copy sẵn STK dự phòng)`
      );
      return;
    }

    notify.info(
      `Đã sao chép STK ${bankInfo.accountNumber} (${bankInfo.bankName})`,
      `Đang mở ${selectedBank.appName} — dán STK hoặc quét ảnh QR vừa tải.`
    );
  }, [bankInfo.accountNumber, bankInfo.bankName, parsedAmount, sanitizedNote, selectedBank]);

  const handleDownloadQr = useCallback(async () => {
    const amountSuffix = debouncedQr.amount > 0 ? `-${debouncedQr.amount}d` : '';
    const filename = `VietQR-${bankInfo.bankCode}-${bankInfo.accountNumber}${amountSuffix}.png`;

    if (!showDynamicQr || !dynamicQrUrl) {
      triggerFileDownload(bankInfo.qrImageSrc, filename);
      notify.success(
        'Đang tải ảnh QR',
        'Bạn có thể mở ảnh này trong app ngân hàng để quét nhanh.'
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
        debouncedQr.amount > 0
          ? `Đã gắn sẵn ${formatVndNumber(debouncedQr.amount)}đ · ${debouncedQr.note}`
          : `Nội dung: ${debouncedQr.note}`
      );
    } catch {
      triggerFileDownload(bankInfo.qrImageSrc, `VietQR-${bankInfo.bankCode}-${bankInfo.accountNumber}.png`);
      notify.warning(
        'Đã tải ảnh QR gốc',
        'Không dựng được ảnh QR động, bạn nhập tay số tiền sau khi quét nhé.'
      );
    } finally {
      setIsDownloadingQr(false);
    }
  }, [bankInfo, debouncedQr, dynamicQrUrl, showDynamicQr]);

  const copyFields = [
    {
      key: 'accountNumber',
      label: 'Số tài khoản',
      value: bankInfo.accountNumber,
      highlight: true,
    },
    {
      key: 'accountName',
      label: 'Chủ tài khoản',
      value: bankInfo.accountName,
    },
    {
      key: 'transferNote',
      label: 'Nội dung',
      value: sanitizedNote,
    },
  ];

  return (
    <div className="min-h-screen text-foreground transition-colors pt-24 pb-12 flex flex-col relative">
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full flex-1 flex flex-col items-center">
        <div className="max-w-4xl w-full mt-2 sm:mt-4">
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
            <div className="text-center max-w-xl mx-auto mb-7 sm:mb-8">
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

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,290px)_1fr] gap-6 lg:gap-8 items-start">
              {/* Cột trái: Mã VietQR (tĩnh mặc định hoặc động theo số tiền) */}
              <div className="flex flex-col items-center w-full max-w-[290px] mx-auto order-2 lg:order-1">
                <div className="relative w-full rounded-[12px] bg-white p-3 border border-border/80 shadow-sm ring-1 ring-black/5 overflow-hidden">
                  {showDynamicQr && dynamicQrUrl ? (
                    <Image
                      key={dynamicQrUrl}
                      src={dynamicQrUrl}
                      alt={`Mã VietQR ${bankInfo.bankName} - ${bankInfo.accountName} - ${formatVndNumber(debouncedQr.amount) || 'tự nhập'}đ`}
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
                  {showDynamicQr && debouncedQr.amount > 0 ? (
                    <>
                      QR đã gắn sẵn{' '}
                      <span className="font-bold text-foreground">
                        {formatVndNumber(debouncedQr.amount)}đ
                      </span>{' '}
                      · <span className="font-mono text-foreground">{debouncedQr.note}</span>
                    </>
                  ) : (
                    'Quét trực tiếp bằng camera hoặc app ngân hàng / ví điện tử'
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
                      <span>
                        {showDynamicQr && debouncedQr.amount > 0
                          ? `Tải ảnh QR (${formatVndNumber(debouncedQr.amount)}đ)`
                          : 'Tải ảnh QR về máy'}
                      </span>
                    </>
                  )}
                </Button>
              </div>

              {/* Cột phải: Nhập số tiền + Chọn app ngân hàng + Thông tin sao chép */}
              <div className="flex flex-col gap-5 min-w-0 order-1 lg:order-2">
                {/* 1. Nhập số tiền & Nội dung */}
                <div className="rounded-[8px] border border-border bg-secondary/35 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-primary" />
                      1. Số tiền & nội dung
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

                  {/* Preset Amount Chips */}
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="donate-amount"
                        className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1"
                      >
                        Hoặc nhập số tiền tuỳ ý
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

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="donate-note"
                          className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                        >
                          Nội dung chuyển khoản
                        </label>
                        {noteInput.trim() !== (bankInfo.defaultNote || DEFAULT_DONATE_NOTE) && (
                          <button
                            type="button"
                            onClick={handleResetNote}
                            className="text-[10px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Mặc định
                          </button>
                        )}
                      </div>
                      <Input
                        id="donate-note"
                        type="text"
                        maxLength={50}
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder={bankInfo.defaultNote}
                        className="h-9 rounded-[8px] bg-background text-xs font-semibold"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Chọn ngân hàng & Mở app nhanh */}
                <div className="rounded-[8px] border border-border bg-secondary/35 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-primary" />
                      2. Chọn ngân hàng hay dùng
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

                  {/* Quick Bank Chips */}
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
                                isSelected ? 'bg-emerald-300 dark:bg-emerald-600' : 'bg-emerald-500'
                              )}
                              title="Hỗ trợ tự điền sẵn thông tin"
                            />
                          )}
                          <span>{bank.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Full Bank Dropdown + Open App Button */}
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
                                ({bank.shortLabel}{bank.androidOnly ? ' · Android' : ''})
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
                        {parsedAmount > 0 ? `số tiền ${formatVndNumber(parsedAmount)}đ, ` : ''}và nội dung{' '}
                        <span className="font-mono font-semibold text-foreground">{sanitizedNote}</span> sẽ được chuyển thẳng vào app. (Trên máy tính, hãy quét trực tiếp mã QR bên cạnh.)
                      </>
                    ) : (
                      <>
                        App <span className="font-semibold text-foreground">{selectedBank.appName}</span> chưa hỗ trợ tự điền qua link ngoài — khi bấm nút, hệ thống sẽ{' '}
                        <span className="font-semibold text-foreground">tự copy STK {bankInfo.accountNumber}</span> rồi mở app để bạn dán nhanh, hoặc bạn tải ảnh QR bên cạnh để quét từ thư viện.
                      </>
                    )}
                  </p>
                </div>

                {/* 3. Thông tin chuyển khoản thủ công */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-foreground inline-flex items-center gap-1.5">
                      <Landmark className="w-3.5 h-3.5 text-primary" />
                      Thông tin tài khoản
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
                                  ? 'text-sm font-mono font-extrabold tracking-wide'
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
                            onClick={() => handleCopy(field.key, field.label, field.value)}
                            aria-label={`Sao chép ${field.label}`}
                            title={`Sao chép ${field.label}`}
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

            <div className="border-t border-border/60 pt-4 mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                Cảm ơn bạn rất nhiều vì đã đọc truyện và đồng hành cùng Sutie!
              </span>
              <Link
                href="/contact"
                className="font-bold text-primary hover:underline shrink-0"
              >
                Gửi lời nhắn cho mình →
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
