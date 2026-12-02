export interface VietQrBankApp {
  id: string;
  shortLabel: string;
  appName: string;
  bankName: string;
  autofill: boolean;
  popular?: boolean;
  androidOnly?: boolean;
}

export const DONATE_PRESET_AMOUNTS = [10_000, 20_000, 50_000, 100_000, 200_000, 500_000] as const;
export const DEFAULT_DONATE_NOTE = 'Ung Ho Sutie';
export const MAX_DONATE_AMOUNT = 500_000_000;

/**
 * Danh sách ứng dụng ngân hàng hỗ trợ mở qua VietQR Deeplink (dl.vietqr.io/pay).
 * Theo dữ liệu chính thức từ api.vietqr.io/v2/ios-app-deeplinks & android-app-deeplinks,
 * hiện có 5 ứng dụng hỗ trợ tự điền sẵn (autofill: true): BIDV, VietinBank, MB, ACB, OCB.
 */
export const VIETQR_BANK_APPS: readonly VietQrBankApp[] = [
  {
    id: 'bidv',
    shortLabel: 'BIDV',
    appName: 'BIDV SmartBanking',
    bankName: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam',
    autofill: true,
    popular: true,
  },
  {
    id: 'vcb',
    shortLabel: 'Vietcombank',
    appName: 'VCB Digibank',
    bankName: 'Ngân hàng TMCP Ngoại Thương Việt Nam',
    autofill: false,
    popular: true,
  },
  {
    id: 'mb',
    shortLabel: 'MB Bank',
    appName: 'MB Bank',
    bankName: 'Ngân hàng TMCP Quân đội',
    autofill: true,
    popular: true,
  },
  {
    id: 'tcb',
    shortLabel: 'Techcombank',
    appName: 'Techcombank Mobile',
    bankName: 'Ngân hàng TMCP Kỹ thương Việt Nam',
    autofill: false,
    popular: true,
  },
  {
    id: 'icb',
    shortLabel: 'VietinBank',
    appName: 'VietinBank iPay',
    bankName: 'Ngân hàng TMCP Công thương Việt Nam',
    autofill: true,
    popular: true,
  },
  {
    id: 'acb',
    shortLabel: 'ACB',
    appName: 'ACB ONE',
    bankName: 'Ngân hàng TMCP Á Châu',
    autofill: true,
    popular: true,
  },
  {
    id: 'vpb',
    shortLabel: 'VPBank',
    appName: 'VPBank NEO',
    bankName: 'Ngân hàng TMCP Việt Nam Thịnh Vượng',
    autofill: false,
    popular: true,
  },
  {
    id: 'tpb',
    shortLabel: 'TPBank',
    appName: 'TPBank Mobile',
    bankName: 'Ngân hàng TMCP Tiên Phong',
    autofill: false,
    popular: true,
  },
  {
    id: 'vba',
    shortLabel: 'Agribank',
    appName: 'Agribank Plus',
    bankName: 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam',
    autofill: false,
    popular: true,
  },
  {
    id: 'ocb',
    shortLabel: 'OCB',
    appName: 'OCB OMNI',
    bankName: 'Ngân hàng TMCP Phương Đông',
    autofill: true,
    popular: true,
  },
  {
    id: 'vib-2',
    shortLabel: 'VIB',
    appName: 'MyVIB',
    bankName: 'Ngân hàng TMCP Quốc tế Việt Nam',
    autofill: false,
  },
  {
    id: 'hdb',
    shortLabel: 'HDBank',
    appName: 'HDBank',
    bankName: 'Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh',
    autofill: false,
  },
  {
    id: 'shb',
    shortLabel: 'SHB',
    appName: 'SHB SAHA',
    bankName: 'Ngân hàng TMCP Sài Gòn - Hà Nội',
    autofill: false,
  },
  {
    id: 'lpb',
    shortLabel: 'LPBank',
    appName: 'LPBank',
    bankName: 'Ngân hàng TMCP Lộc Phát Việt Nam',
    autofill: false,
  },
  {
    id: 'cake',
    shortLabel: 'CAKE',
    appName: 'CAKE by VPBank',
    bankName: 'Ngân hàng số CAKE by VPBank',
    autofill: false,
  },
  {
    id: 'timo',
    shortLabel: 'Timo',
    appName: 'Timo Digital Bank',
    bankName: 'Ngân hàng số Timo by BVBank',
    autofill: false,
  },
  {
    id: 'seab',
    shortLabel: 'SeABank',
    appName: 'SeAMobile',
    bankName: 'Ngân hàng TMCP Đông Nam Á',
    autofill: false,
  },
  {
    id: 'scb',
    shortLabel: 'SCB',
    appName: 'SCB Mobile Banking',
    bankName: 'Ngân hàng TMCP Sài Gòn',
    autofill: false,
  },
  {
    id: 'shbvn',
    shortLabel: 'Shinhan',
    appName: 'Shinhan SOL Việt Nam',
    bankName: 'Ngân hàng TNHH MTV Shinhan Việt Nam',
    autofill: false,
  },
  {
    id: 'nab',
    shortLabel: 'Nam A Bank',
    appName: 'Nam A Bank Open Banking',
    bankName: 'Ngân hàng TMCP Nam Á',
    autofill: false,
    androidOnly: true,
  },
  {
    id: 'abb',
    shortLabel: 'ABBank',
    appName: 'ABBank',
    bankName: 'Ngân hàng TMCP An Bình',
    autofill: false,
  },
  {
    id: 'eib',
    shortLabel: 'Eximbank',
    appName: 'Eximbank EDigi',
    bankName: 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam',
    autofill: false,
  },
  {
    id: 'pvcb',
    shortLabel: 'PVcomBank',
    appName: 'PVConnect',
    bankName: 'Ngân hàng TMCP Đại Chúng Việt Nam',
    autofill: false,
  },
  {
    id: 'wvn',
    shortLabel: 'Woori Bank',
    appName: 'Woori WON Vietnam',
    bankName: 'Ngân hàng TNHH MTV Woori Việt Nam',
    autofill: false,
  },
  {
    id: 'klb',
    shortLabel: 'KienlongBank',
    appName: 'KienlongBank Plus',
    bankName: 'Ngân hàng TMCP Kiên Long',
    autofill: false,
  },
  {
    id: 'bvb',
    shortLabel: 'BAOVIET Bank',
    appName: 'BAOVIET Smart',
    bankName: 'Ngân hàng TMCP Bảo Việt',
    autofill: false,
  },
  {
    id: 'vab',
    shortLabel: 'VietABank',
    appName: 'Vietbank Digital Plus',
    bankName: 'Ngân hàng TMCP Việt Á',
    autofill: false,
  },
  {
    id: 'ncb',
    shortLabel: 'NCB',
    appName: 'NCB iziMobile',
    bankName: 'Ngân hàng TMCP Quốc Dân',
    autofill: false,
  },
  {
    id: 'mbv',
    shortLabel: 'MBV',
    appName: 'MBV Bank',
    bankName: 'Ngân hàng TNHH MTV Việt Nam Hiện Đại',
    autofill: false,
  },
  {
    id: 'pbvn',
    shortLabel: 'Public Bank',
    appName: 'PB engage VN',
    bankName: 'Ngân hàng TNHH MTV Public Việt Nam',
    autofill: false,
  },
  {
    id: 'sgicb',
    shortLabel: 'SAIGONBANK',
    appName: 'SAIGONBANK Smart Banking',
    bankName: 'Ngân hàng TMCP Sài Gòn Công Thương',
    autofill: false,
  },
  {
    id: 'cimb',
    shortLabel: 'CIMB',
    appName: 'Octo by CIMB Vietnam',
    bankName: 'Ngân hàng TNHH MTV CIMB Việt Nam',
    autofill: false,
  },
  {
    id: 'coopbank',
    shortLabel: 'Co-opBank',
    appName: 'Co-opBank Mobile Banking',
    bankName: 'Ngân hàng Hợp tác xã Việt Nam',
    autofill: false,
  },
  {
    id: 'acb-biz',
    shortLabel: 'ACB Biz',
    appName: 'ACB ONE Biz',
    bankName: 'Ngân hàng TMCP Á Châu (Doanh nghiệp)',
    autofill: false,
  },
];

export function findVietQrBankApp(appId: string): VietQrBankApp | undefined {
  return VIETQR_BANK_APPS.find((app) => app.id === appId);
}

/**
 * Chuẩn hóa chuỗi nhập số tiền thành số nguyên VNĐ hợp lệ (giới hạn tối đa 500 triệu).
 */
export function parseDonateAmount(raw: string | number): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(Math.floor(raw), MAX_DONATE_AMOUNT);
  }
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(parsed, MAX_DONATE_AMOUNT);
}

/**
 * Định dạng số tiền VNĐ theo dấu chấm phân tách hàng nghìn (vd: 50000 -> "50.000").
 */
export function formatVndNumber(amount: number): string {
  const safe = parseDonateAmount(amount);
  if (safe === 0) return '';
  return safe.toLocaleString('vi-VN');
}

/**
 * Chuẩn hóa nội dung chuyển khoản về ASCII sạch (tối đa 50 ký tự) để tương thích mọi app ngân hàng & Napas.
 */
export function sanitizeTransferNote(note: string, fallback = DEFAULT_DONATE_NOTE): string {
  const ascii = note
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);

  return ascii || fallback;
}

export interface VietQrImageParams {
  bankCode: string;
  accountNumber: string;
  accountName: string;
  amount?: number;
  addInfo?: string;
  template?: 'compact' | 'compact2' | 'qr_only' | 'print';
}

export function buildVietQrImageUrl({
  bankCode,
  accountNumber,
  accountName,
  amount = 0,
  addInfo = DEFAULT_DONATE_NOTE,
  template = 'compact2',
}: VietQrImageParams): string {
  const safeAmount = parseDonateAmount(amount);
  const safeInfo = sanitizeTransferNote(addInfo);
  const params = new URLSearchParams();

  if (safeAmount > 0) {
    params.set('amount', String(safeAmount));
  }
  if (safeInfo) {
    params.set('addInfo', safeInfo);
  }
  if (accountName.trim()) {
    params.set('accountName', accountName.trim());
  }

  return `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accountNumber)}-${template}.png?${params.toString()}`;
}

export interface VietQrDeeplinkParams {
  appId: string;
  recipientBankCode: string;
  accountNumber: string;
  accountName: string;
  amount?: number;
  addInfo?: string;
  callbackUrl?: string;
}

/**
 * Tạo liên kết mở trực tiếp app ngân hàng qua dl.vietqr.io/pay.
 * Bắt buộc dùng callbackUrl dạng https:// để hệ thống VietQR kích hoạt chế độ autofill cho 5 app hỗ trợ.
 */
export function buildVietQrDeeplink({
  appId,
  recipientBankCode,
  accountNumber,
  accountName,
  amount = 0,
  addInfo = DEFAULT_DONATE_NOTE,
  callbackUrl,
}: VietQrDeeplinkParams): string {
  const safeAmount = parseDonateAmount(amount);
  const safeInfo = sanitizeTransferNote(addInfo);
  const trimmedCallback = callbackUrl?.trim() || '';
  const safeCallbackUrl = trimmedCallback.startsWith('https://')
    ? trimmedCallback
    : 'https://vietqr.io';

  const params = new URLSearchParams({
    app: appId,
    ba: `${accountNumber.trim()}@${recipientBankCode.trim().toLowerCase()}`,
  });

  if (safeAmount > 0) {
    params.set('am', String(safeAmount));
  }
  if (safeInfo) {
    params.set('tn', safeInfo);
  }
  if (accountName.trim()) {
    params.set('bn', accountName.trim());
  }
  params.set('url', safeCallbackUrl);

  return `https://dl.vietqr.io/pay?${params.toString()}`;
}
