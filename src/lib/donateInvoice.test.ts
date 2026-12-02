import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceTransferContent,
  createDonationInvoiceSchema,
  extractInvoiceCode,
  generateInvoiceCode,
  generateInvoiceToken,
  hashInvoiceToken,
} from './donateInvoice';
import { DonationInvoice } from '@/models/DonationInvoice';

describe('donateInvoice — mã hóa đơn, schema và tách mã từ nội dung ngân hàng', () => {
  it('sinh mã hóa đơn STxxxxxx đúng định dạng 8 ký tự và không chứa ký tự dễ nhầm', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateInvoiceCode();
      assert.match(code, /^ST[A-HJ-NP-Z2-9]{6}$/);
      assert.equal(buildInvoiceTransferContent(code), `${code} Ung Ho Sutie`);
    }
  });

  it('tách chính xác mã hóa đơn từ nội dung SePay BIDV có tiền tố trace và STK', () => {
    assert.equal(
      extractInvoiceCode('159788875226 0343064599 ST7K9P2M Ung Ho Sutie'),
      'ST7K9P2M'
    );
    assert.equal(extractInvoiceCode('st7k9p2m ung ho sutie'), 'ST7K9P2M');
    assert.equal(extractInvoiceCode('159788875226 0343064599 Ung Ho Sutie'), null);
  });

  it('kiểm tra ràng buộc createDonationInvoiceSchema', () => {
    assert.equal(
      createDonationInvoiceSchema.safeParse({
        donorName: 'Minh',
        donorMessage: 'Chúc nhóm dịch khỏe',
        amount: 50_000,
      }).success,
      true
    );
    assert.equal(
      createDonationInvoiceSchema.safeParse({ amount: 0 }).success,
      true
    );
    assert.equal(
      createDonationInvoiceSchema.safeParse({ amount: 500 }).success,
      false
    );
    assert.equal(
      createDonationInvoiceSchema.safeParse({ amount: 900_000_000 }).success,
      false
    );
  });

  it('băm token nhất quán bằng SHA-256 và schema DonationInvoice hợp lệ', () => {
    const token = generateInvoiceToken();
    assert.equal(token.length, 32);
    assert.equal(hashInvoiceToken(token).length, 64);
    assert.equal(hashInvoiceToken(token), hashInvoiceToken(token));

    const statusPath = DonationInvoice.schema.path('status') as {
      enumValues?: unknown[];
      defaultValue?: unknown;
    };
    assert.deepEqual(statusPath.enumValues, ['pending', 'paid']);
    assert.equal(statusPath.defaultValue, 'pending');
  });
});
