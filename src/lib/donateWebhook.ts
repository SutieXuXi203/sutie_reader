import crypto from 'node:crypto';
import { getVietnamTimeString } from './telegramLogger';
import { normalizeSearchText } from './utils';
import { extractInvoiceCode } from './donateInvoice';

/**
 * Payload JSON chuẩn của SePay Webhook (https://docs.sepay.vn/tich-hop-webhooks.html).
 * Mọi trường đều `unknown` vì đến từ bên ngoài và phải được kiểm tra lại.
 */
export interface SepayWebhookPayload {
  id?: unknown;
  gateway?: unknown;
  transactionDate?: unknown;
  accountNumber?: unknown;
  subAccount?: unknown;
  code?: unknown;
  content?: unknown;
  transferType?: unknown;
  transferAmount?: unknown;
  referenceCode?: unknown;
  description?: unknown;
}

export type ParsedDonateNotification =
  | {
      kind: 'donation';
      amount: number;
      note: string;
      description: string;
      invoiceCode: string | null;
      matchedKeyword: boolean;
      gateway: string;
      accountNumber: string;
      source: 'sepay';
      transactionTimeText: string;
      dedupeHash: string;
    }
  | {
      kind: 'ignored';
      reason: 'outgoing' | 'unrecognized_format' | 'invalid_amount' | 'missing_transaction_id';
    };

export const MIN_WEBHOOK_SECRET_LENGTH = 16;
const MAX_NOTIFICATION_AMOUNT = 1_000_000_000_000;
const DONATE_KEYWORDS = ['ung ho', 'donate', 'sutie', 'lubu'];

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Cửa sổ thời gian chấp nhận chữ ký (theo khuyến nghị SePay: lệch quá 5 phút thì từ chối). */
export const SEPAY_SIGNATURE_MAX_SKEW_MS = 5 * 60 * 1000;

export type WebhookSignatureResult =
  | { ok: true }
  | { ok: false; reason: 'not_configured' | 'missing_signature' | 'malformed' | 'stale' | 'invalid_signature' };

/**
 * Tính chữ ký HMAC-SHA256 theo đặc tả SePay: hex( HMAC(secret, `${timestamp}.${rawBody}`) ).
 * Ký trên BYTE GỐC của body, không ký lại JSON đã parse.
 */
export function computeSepaySignature(secret: string, timestamp: string, rawBody: Buffer | string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.`)
    .update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody)
    .digest('hex');
}

/**
 * Xác thực webhook SePay bằng HMAC-SHA256 (header `X-SePay-Signature: sha256=<hex>` và `X-SePay-Timestamp`).
 * - Secret không bao giờ đi qua mạng; sửa body/timestamp đều làm hỏng chữ ký.
 * - Timestamp lệch quá 5 phút bị từ chối để chống replay request cũ.
 * - So sánh hằng thời gian (timingSafeEqual).
 */
export function verifySepaySignature(
  headers: Pick<Headers, 'get'>,
  rawBody: Buffer | string,
  envSecret: string | undefined = process.env.DONATE_WEBHOOK_SECRET,
  nowMs = Date.now()
): WebhookSignatureResult {
  const secret = envSecret?.trim() || '';
  if (secret.length < MIN_WEBHOOK_SECRET_LENGTH) {
    return { ok: false, reason: 'not_configured' };
  }

  const signatureHeader = headers.get('x-sepay-signature')?.trim() || '';
  const timestampHeader = headers.get('x-sepay-timestamp')?.trim() || '';
  if (!signatureHeader || !timestampHeader) {
    return { ok: false, reason: 'missing_signature' };
  }

  const sigMatch = signatureHeader.match(/^sha256=([0-9a-fA-F]{64})$/);
  if (!sigMatch || !/^\d{1,12}$/.test(timestampHeader)) {
    return { ok: false, reason: 'malformed' };
  }

  const timestampMs = Number(timestampHeader) * 1000;
  if (!Number.isSafeInteger(timestampMs) || Math.abs(nowMs - timestampMs) > SEPAY_SIGNATURE_MAX_SKEW_MS) {
    return { ok: false, reason: 'stale' };
  }

  const expected = Buffer.from(computeSepaySignature(secret, timestampHeader, rawBody), 'hex');
  const provided = Buffer.from(sigMatch[1].toLowerCase(), 'hex');
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  return { ok: true };
}

/**
 * Phân tích chuỗi tiền VNĐ (vd: "50,000", "50.000", "1,250,000.00") thành số nguyên VNĐ.
 */
export function parseVndAmountString(raw: string): number {
  const cleaned = raw.trim();
  if (!cleaned) return 0;

  let whole = cleaned;
  // Bỏ phần thập phân .00 hoặc ,00 nếu có (vd: 50,000.00)
  if (/^\d+(?:[.,]\d{3})+[.,]\d{2}$/.test(cleaned)) {
    whole = cleaned.slice(0, -3);
  } else if (/^\d+[.,]\d{2}$/.test(cleaned)) {
    whole = cleaned.slice(0, -3);
  }

  const digits = whole.replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_NOTIFICATION_AMOUNT) return 0;
  return parsed;
}

function stripBalanceSegment(text: string): string {
  // Loại bỏ thông tin "Số dư" cá nhân để không lưu hoặc gửi lên Telegram
  return text
    .replace(
      /[.;,\s]*(?:Số\s*dư|So\s*du|SD)(?:\s*(?:TK|cuối|cuoi|hiện\s*tại|hien\s*tai))?\s*[:.]?\s*[\d.,]+\s*(?:VND|VNĐ|đ|d\b)?[.;,\s]*/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDonationKeywordMatched(note: string): boolean {
  if (!note.trim()) return false;
  const normalized = normalizeSearchText(note);
  return DONATE_KEYWORDS.some((kw) => normalized.includes(kw));
}

function parseTransferAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0 || raw > MAX_NOTIFICATION_AMOUNT) return 0;
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('-')) return 0;
    return parseVndAmountString(trimmed);
  }
  return 0;
}

/**
 * Chuẩn hóa payload SePay Webhook thành giao dịch tiền vào.
 * - Chỉ nhận `transferType: "in"`; tiền ra hoặc định dạng lạ bị bỏ qua.
 * - Bắt buộc có mã giao dịch (`referenceCode` hoặc `id`) để chống ghi trùng tuyệt đối,
 *   không bao giờ dedupe theo thời gian.
 */
export function parseSepayWebhook(input: SepayWebhookPayload): ParsedDonateNotification {
  const transferType = cleanText(input.transferType, 16).toLowerCase();
  if (transferType === 'out') {
    return { kind: 'ignored', reason: 'outgoing' };
  }
  if (transferType !== 'in') {
    return { kind: 'ignored', reason: 'unrecognized_format' };
  }

  const amount = parseTransferAmount(input.transferAmount);
  if (amount <= 0) {
    return { kind: 'ignored', reason: 'invalid_amount' };
  }

  const gateway = cleanText(input.gateway, 32).toUpperCase() || 'BIDV';
  const transactionId =
    cleanText(input.referenceCode, 128) ||
    (typeof input.id === 'number' && Number.isFinite(input.id)
      ? String(input.id)
      : cleanText(input.id, 128));
  if (!transactionId) {
    return { kind: 'ignored', reason: 'missing_transaction_id' };
  }

  const note = stripBalanceSegment(cleanText(input.content, 300));
  const rawDescription = cleanText(input.description, 400);
  const cleanedDescription = rawDescription ? stripBalanceSegment(rawDescription) : '';
  const description =
    cleanedDescription && normalizeSearchText(cleanedDescription) !== normalizeSearchText(note)
      ? cleanedDescription
      : '';

  const accountNumber = cleanText(input.subAccount, 32) || cleanText(input.accountNumber, 32);
  const transactionTimeText = cleanText(input.transactionDate, 64);

  const invoiceCode =
    extractInvoiceCode(cleanText(input.code, 32)) ||
    extractInvoiceCode(note) ||
    extractInvoiceCode(cleanedDescription);

  // Giữ nguyên công thức cũ `tx:<gateway>:<mã>` để tương thích với bản ghi SePay đã có trong DB
  const dedupeHash = crypto
    .createHash('sha256')
    .update(`tx:${gateway}:${transactionId}`)
    .digest('hex');

  return {
    kind: 'donation',
    amount,
    note,
    description,
    invoiceCode,
    matchedKeyword: Boolean(invoiceCode) || isDonationKeywordMatched(note || description),
    gateway,
    accountNumber,
    source: 'sepay',
    transactionTimeText,
    dedupeHash,
  };
}

/** SePay luôn gửi JSON object; mọi định dạng khác bị từ chối. */
export function parseWebhookBody(rawBody: string): SepayWebhookPayload | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as SepayWebhookPayload;
    }
  } catch {
    // JSON không hợp lệ
  }

  return null;
}

export function formatDonateTelegramMessage(
  donation: {
    amount: number;
    note: string;
    description?: string;
    invoiceCode?: string | null;
    donorName?: string;
    donorMessage?: string;
    /** Số tiền hóa đơn yêu cầu khi giao dịch chuyển thiếu (hóa đơn vẫn pending) */
    underpaidInvoiceAmount?: number;
    matchedKeyword: boolean;
    gateway: string;
    accountNumber: string;
    transactionTimeText: string;
  },
  date = new Date()
): string {
  const formattedAmount = donation.amount.toLocaleString('vi-VN');
  const header = donation.matchedKeyword
    ? `💚 [NHẬN DONATE] +${formattedAmount}đ`
    : `💰 [TIỀN VÀO ${donation.gateway}] +${formattedAmount}đ`;

  const accountLabel = donation.accountNumber
    ? `${donation.gateway} (${donation.accountNumber})`
    : donation.gateway;

  const lines = [header];
  if (donation.donorName) {
    lines.push(`Người ủng hộ: ${donation.donorName}`);
  }
  if (donation.donorMessage) {
    lines.push(`Lời nhắn: ${donation.donorMessage}`);
  }
  if (donation.invoiceCode) {
    lines.push(`Mã hóa đơn: ${donation.invoiceCode}`);
  }
  if (donation.underpaidInvoiceAmount && donation.underpaidInvoiceAmount > donation.amount) {
    lines.push(
      `⚠️ Chuyển thiếu: hóa đơn yêu cầu ${donation.underpaidInvoiceAmount.toLocaleString('vi-VN')}đ, hóa đơn vẫn chờ thanh toán`
    );
  }
  lines.push(`Ngân hàng: ${accountLabel}`);
  lines.push(`Nội dung CK: ${donation.note || '(Không có nội dung)'}`);
  if (donation.description && donation.description !== donation.note) {
    lines.push(`Chi tiết NH: ${donation.description}`);
  }
  lines.push(`Thời gian: ${donation.transactionTimeText || getVietnamTimeString(date)}`);
  lines.push('Nguồn: SePay Webhook');

  return lines.join('\n');
}
