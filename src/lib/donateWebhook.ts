import crypto from 'node:crypto';
import { safeEqual } from './password';
import { getVietnamTimeString } from './telegramLogger';
import { normalizeSearchText } from './utils';
import { extractInvoiceCode } from './donateInvoice';

export type DonationWebhookSource = 'macrodroid' | 'tasker' | 'sepay' | 'webhook';

export interface DonateWebhookPayloadInput {
  id?: unknown;
  title?: unknown;
  text?: unknown;
  message?: unknown;
  content?: unknown;
  description?: unknown;
  code?: unknown;
  amount?: unknown;
  transferAmount?: unknown;
  accountNumber?: unknown;
  subAccount?: unknown;
  transactionId?: unknown;
  referenceCode?: unknown;
  gateway?: unknown;
  source?: unknown;
  transferType?: unknown;
  transactionDate?: unknown;
  receivedAt?: unknown;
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
      source: DonationWebhookSource;
      transactionTimeText: string;
      dedupeHash: string;
    }
  | {
      kind: 'ignored';
      reason: 'outgoing' | 'unrecognized_format' | 'invalid_amount';
    };

export const MIN_WEBHOOK_SECRET_LENGTH = 16;
const MAX_NOTIFICATION_TEXT_LENGTH = 1500;
const DONATE_KEYWORDS = ['ung ho', 'donate', 'sutie', 'lubu'];

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Lấy secret từ header `x-webhook-secret` hoặc `Authorization: Bearer/Apikey <secret>`.
 */
export function extractWebhookSecret(headers: Headers): string | null {
  const customHeader = headers.get('x-webhook-secret')?.trim();
  if (customHeader) return customHeader;

  const authHeader = headers.get('authorization')?.trim();
  if (!authHeader) return null;

  const match = authHeader.match(/^(?:Bearer|Apikey)\s+(.+)$/i);
  if (!match?.[1]) return null;
  const token = match[1].trim();
  return token || null;
}

export function verifyDonateWebhookSecret(
  headers: Headers,
  envSecret: string | undefined = process.env.DONATE_WEBHOOK_SECRET
): { ok: true } | { ok: false; reason: 'not_configured' | 'unauthorized' } {
  const expected = envSecret?.trim() || '';
  if (expected.length < MIN_WEBHOOK_SECRET_LENGTH) {
    return { ok: false, reason: 'not_configured' };
  }

  const provided = extractWebhookSecret(headers);
  if (!provided) {
    return { ok: false, reason: 'unauthorized' };
  }

  if (!safeEqual(provided, expected)) {
    return { ok: false, reason: 'unauthorized' };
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
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1_000_000_000_000) return 0;
  return parsed;
}

function normalizeSource(raw: unknown, isSepayPayload = false): DonationWebhookSource {
  const s = cleanText(raw, 20).toLowerCase();
  if (s === 'tasker') return 'tasker';
  if (s === 'sepay') return 'sepay';
  if (s === 'webhook') return 'webhook';
  if (s === 'macrodroid') return 'macrodroid';
  return isSepayPayload ? 'sepay' : 'macrodroid';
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

function extractNoteFromNotification(fullText: string): string {
  const noteMatch = fullText.match(/(?:\bND|\bNoi\s*dung|\bNội\s*dung)\s*[:\-]\s*(.+)$/i);
  if (!noteMatch?.[1]) return '';

  const withoutBalance = stripBalanceSegment(noteMatch[1]);
  return withoutBalance.replace(/[.\s]+$/, '').slice(0, 300).trim();
}

function extractTransactionTime(fullText: string): string {
  const match = fullText.match(
    /(?:lúc|luc)?\s*(\d{1,2}:\d{2}(?::\d{2})?\s+\d{1,2}\/\d{1,2}\/\d{2,4}|\d{1,2}\/\d{1,2}\/\d{2,4}\s+\d{1,2}:\d{2}(?::\d{2})?)/i
  );
  return match?.[1]?.trim().slice(0, 64) || '';
}

function extractAccountNumber(fullText: string): string {
  const match = fullText.match(/(?:Tài\s*khoản|Tai\s*khoan|TK)\s*[:.]?\s*([A-Za-z0-9xX*]{4,24})/i);
  return match?.[1]?.trim().slice(0, 32) || '';
}

export function isDonationKeywordMatched(note: string): boolean {
  if (!note.trim()) return false;
  const normalized = normalizeSearchText(note);
  return DONATE_KEYWORDS.some((kw) => normalized.includes(kw));
}

/**
 * Phân tích thông báo OTT/SMS từ app BIDV SmartBanking (hoặc payload JSON có sẵn)
 * thành giao dịch tiền vào chuẩn hóa, bỏ qua tiền ra và thông báo quảng cáo.
 */
export function parseBidvNotification(
  input: DonateWebhookPayloadInput,
  nowMs = Date.now()
): ParsedDonateNotification {
  const title = cleanText(input.title, 200);
  const bodyText = cleanText(input.text ?? input.message, MAX_NOTIFICATION_TEXT_LENGTH);
  const combinedText = [title, bodyText].filter(Boolean).join(' ').trim();

  const explicitType = cleanText(input.transferType, 16).toLowerCase();
  if (explicitType === 'out') {
    return { kind: 'ignored', reason: 'outgoing' };
  }

  const isSepayPayload = input.transferAmount !== undefined || input.referenceCode !== undefined;
  let amount = 0;

  const rawStructuredAmount = input.amount ?? input.transferAmount;
  if (typeof rawStructuredAmount === 'number' && Number.isFinite(rawStructuredAmount) && rawStructuredAmount > 0) {
    amount = Math.floor(rawStructuredAmount);
  } else if (typeof rawStructuredAmount === 'string' && rawStructuredAmount.trim()) {
    const rawAmount = rawStructuredAmount.trim();
    if (rawAmount.startsWith('-')) {
      return { kind: 'ignored', reason: 'outgoing' };
    }
    amount = parseVndAmountString(rawAmount);
  }

  if (amount <= 0 && combinedText) {
    // Kiểm tra giao dịch tiền vào: "+ 50,000 VND" hoặc "vào 50,000 VND"
    const incomingMatch = combinedText.match(
      /(?:^|[\s:(])(?:\+|(?:tiền\s+)?vào\s*\+?|(?:tien\s+)?vao\s*\+?)\s*([\d.,]+)\s*(?:VND|VNĐ|đ|d(?=\s|[.,;]|$))/i
    );

    if (incomingMatch?.[1]) {
      amount = parseVndAmountString(incomingMatch[1]);
    } else {
      // Nếu là giao dịch tiền ra ("ra - 50,000 VND" hoặc "-50,000 VND") -> bỏ qua rõ ràng
      const outgoingMatch = combinedText.match(
        /(?:^|[\s:(])(?:ra\s*-?|-\s*)([\d.,]+)\s*(?:VND|VNĐ|đ|d(?=\s|[.,;]|$))/i
      );
      if (outgoingMatch) {
        return { kind: 'ignored', reason: 'outgoing' };
      }
      return { kind: 'ignored', reason: 'unrecognized_format' };
    }
  }

  if (amount <= 0) {
    return {
      kind: 'ignored',
      reason: combinedText ? 'invalid_amount' : 'unrecognized_format',
    };
  }

  const explicitContent = cleanText(input.content, 300);
  const note = explicitContent
    ? stripBalanceSegment(explicitContent)
    : extractNoteFromNotification(combinedText);

  const rawDescription = cleanText(input.description, 400);
  const cleanedDescription = rawDescription ? stripBalanceSegment(rawDescription) : '';
  const description =
    cleanedDescription && normalizeSearchText(cleanedDescription) !== normalizeSearchText(note)
      ? cleanedDescription
      : '';

  const accountNumber =
    cleanText(input.subAccount, 32) ||
    cleanText(input.accountNumber, 32) ||
    extractAccountNumber(combinedText);
  const gateway = cleanText(input.gateway, 32).toUpperCase() || 'BIDV';
  const source = normalizeSource(input.source, isSepayPayload);
  const transactionTimeText =
    cleanText(input.transactionDate, 64) ||
    cleanText(input.receivedAt, 64) ||
    extractTransactionTime(combinedText);

  const explicitCodeField = cleanText(input.code, 32);
  const invoiceCode =
    extractInvoiceCode(explicitCodeField) ||
    extractInvoiceCode(note) ||
    extractInvoiceCode(cleanedDescription);

  const transactionId =
    cleanText(input.transactionId, 128) ||
    cleanText(input.referenceCode, 128) ||
    (typeof input.id === 'number' && Number.isFinite(input.id)
      ? String(input.id)
      : cleanText(input.id, 128));
  const timeBucket = transactionTimeText || String(Math.floor(nowMs / 15_000));
  const dedupeRaw = transactionId
    ? `tx:${gateway}:${transactionId}`
    : [gateway, accountNumber, amount, normalizeSearchText(note), timeBucket].join('|');
  const dedupeHash = crypto.createHash('sha256').update(dedupeRaw).digest('hex');

  return {
    kind: 'donation',
    amount,
    note,
    description,
    invoiceCode,
    matchedKeyword: Boolean(invoiceCode) || isDonationKeywordMatched(note || description),
    gateway,
    accountNumber,
    source,
    transactionTimeText,
    dedupeHash,
  };
}

function parseFormParams(rawBody: string): DonateWebhookPayloadInput | null {
  const params = new URLSearchParams(rawBody);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function parseWebhookBody(
  rawBody: string,
  contentType: string | null
): DonateWebhookPayloadInput | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const isForm = Boolean(
    contentType?.toLowerCase().includes('application/x-www-form-urlencoded')
  );

  if (isForm) {
    return parseFormParams(rawBody);
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as DonateWebhookPayloadInput;
    }
  } catch {
    // Fallback sang form-urlencoded nếu client gửi dạng key=value nhưng thiếu header
    if (!trimmed.startsWith('{') && trimmed.includes('=')) {
      return parseFormParams(rawBody);
    }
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
    matchedKeyword: boolean;
    gateway: string;
    accountNumber: string;
    source: DonationWebhookSource;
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

  const sourceLabel =
    donation.source === 'macrodroid'
      ? 'MacroDroid (Android)'
      : donation.source === 'tasker'
        ? 'Tasker (Android)'
        : donation.source === 'sepay'
          ? 'SePay Webhook'
          : 'Webhook';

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
  lines.push(`Ngân hàng: ${accountLabel}`);
  lines.push(`Nội dung CK: ${donation.note || '(Không có nội dung)'}`);
  if (donation.description && donation.description !== donation.note) {
    lines.push(`Chi tiết NH: ${donation.description}`);
  }
  lines.push(`Thời gian: ${donation.transactionTimeText || getVietnamTimeString(date)}`);
  lines.push(`Nguồn: ${sourceLabel}`);

  return lines.join('\n');
}
