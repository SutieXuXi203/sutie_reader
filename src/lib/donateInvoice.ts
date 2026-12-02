import crypto from 'node:crypto';
import { z } from 'zod';
import { DEFAULT_DONATE_NOTE, MAX_DONATE_AMOUNT } from './vietqr';

const INVOICE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVOICE_CODE_REGEX = /\b(ST[A-Z0-9]{6})\b/i;

export const createDonationInvoiceSchema = z.object({
  donorName: z
    .string()
    .trim()
    .max(80, 'Tên hiển thị tối đa 80 ký tự')
    .optional()
    .default(''),
  donorMessage: z
    .string()
    .trim()
    .max(160, 'Lời nhắn tối đa 160 ký tự')
    .optional()
    .default(''),
  amount: z
    .number()
    .int('Số tiền phải là số nguyên')
    .min(0, 'Số tiền không hợp lệ')
    .max(MAX_DONATE_AMOUNT, 'Số tiền vượt quá giới hạn cho phép')
    .refine((val) => val === 0 || val >= 1000, 'Số tiền tối thiểu là 1.000đ (hoặc để 0 nếu tự nhập)')
    .optional()
    .default(0),
});

export function generateInvoiceCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += INVOICE_CODE_ALPHABET[bytes[i] % INVOICE_CODE_ALPHABET.length];
  }
  return `ST${suffix}`;
}

export function generateInvoiceToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashInvoiceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function buildInvoiceTransferContent(code: string): string {
  return `${code.trim().toUpperCase()} ${DEFAULT_DONATE_NOTE}`.slice(0, 50);
}

/**
 * Tách mã hóa đơn dạng STxxxxxx (8 ký tự) từ nội dung chuyển khoản hoặc trường code của SePay.
 */
export function extractInvoiceCode(text: string): string | null {
  if (!text) return null;
  const match = text.match(INVOICE_CODE_REGEX);
  return match?.[1] ? match[1].toUpperCase() : null;
}
