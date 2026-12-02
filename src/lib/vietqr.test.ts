import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIETQR_BANK_APPS,
  DEFAULT_DONATE_NOTE,
  MAX_DONATE_AMOUNT,
  findVietQrBankApp,
  parseDonateAmount,
  formatVndNumber,
  sanitizeTransferNote,
  buildVietQrImageUrl,
  buildVietQrDeeplink,
} from './vietqr';

describe('vietqr — xử lý số tiền, nội dung, QR động và deeplink', () => {
  it('chuẩn hóa số tiền nhập tay và giới hạn ở MAX_DONATE_AMOUNT', () => {
    assert.equal(parseDonateAmount(''), 0);
    assert.equal(parseDonateAmount('50.000 đ'), 50_000);
    assert.equal(parseDonateAmount('abc120000xyz'), 120_000);
    assert.equal(parseDonateAmount(-5000), 0);
    assert.equal(parseDonateAmount(999_999_999_999), MAX_DONATE_AMOUNT);
    assert.equal(formatVndNumber(50_000), '50.000');
    assert.equal(formatVndNumber(0), '');
  });

  it('chuẩn hóa nội dung chuyển khoản sang ASCII sạch và fallback về Ung Ho Sutie', () => {
    assert.equal(sanitizeTransferNote('Ủng hộ Sutie ❤️'), 'Ung ho Sutie');
    assert.equal(sanitizeTransferNote('   '), DEFAULT_DONATE_NOTE);
    assert.equal(sanitizeTransferNote('Đỗ Đình Mạnh'), 'Do Dinh Manh');
    assert.ok(sanitizeTransferNote('a'.repeat(80)).length <= 50);
  });

  it('tạo URL ảnh QR động đúng chuẩn img.vietqr.io với số tiền và nội dung', () => {
    const url = buildVietQrImageUrl({
      bankCode: 'BIDV',
      accountNumber: '2154001231',
      accountName: 'DO DINH MANH',
      amount: 50_000,
      addInfo: 'Ung Ho Sutie',
    });

    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://img.vietqr.io');
    assert.equal(parsed.pathname, '/image/BIDV-2154001231-compact2.png');
    assert.equal(parsed.searchParams.get('amount'), '50000');
    assert.equal(parsed.searchParams.get('addInfo'), 'Ung Ho Sutie');
    assert.equal(parsed.searchParams.get('accountName'), 'DO DINH MANH');
  });

  it('không gắn tham số amount khi số tiền bằng 0', () => {
    const url = buildVietQrImageUrl({
      bankCode: 'BIDV',
      accountNumber: '2154001231',
      accountName: 'DO DINH MANH',
      amount: 0,
    });

    const parsed = new URL(url);
    assert.equal(parsed.searchParams.has('amount'), false);
    assert.equal(parsed.searchParams.get('addInfo'), 'Ung Ho Sutie');
  });

  it('tạo deeplink dl.vietqr.io/pay đầy đủ tham số autofill và ép callbackUrl https://', () => {
    const url = buildVietQrDeeplink({
      appId: 'mb',
      recipientBankCode: 'BIDV',
      accountNumber: '2154001231',
      accountName: 'DO DINH MANH',
      amount: 100_000,
      addInfo: 'Ung Ho Sutie',
      callbackUrl: 'https://lubu.vn/donate',
    });

    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://dl.vietqr.io');
    assert.equal(parsed.pathname, '/pay');
    assert.equal(parsed.searchParams.get('app'), 'mb');
    assert.equal(parsed.searchParams.get('ba'), '2154001231@bidv');
    assert.equal(parsed.searchParams.get('am'), '100000');
    assert.equal(parsed.searchParams.get('tn'), 'Ung Ho Sutie');
    assert.equal(parsed.searchParams.get('bn'), 'DO DINH MANH');
    assert.equal(parsed.searchParams.get('url'), 'https://lubu.vn/donate');

    // Khi localhost http://, tự chuyển sang https fallback để không mất chế độ autofill
    const localFallbackUrl = new URL(
      buildVietQrDeeplink({
        appId: 'bidv',
        recipientBankCode: 'BIDV',
        accountNumber: '2154001231',
        accountName: 'DO DINH MANH',
        amount: 50_000,
        callbackUrl: 'http://localhost:3000/donate',
      })
    );
    assert.ok(localFallbackUrl.searchParams.get('url')?.startsWith('https://'));
  });

  it('hỗ trợ số tài khoản ảo (VA) chứa chữ cái như 96247GHX7B', () => {
    const qrUrl = buildVietQrImageUrl({
      bankCode: 'BIDV',
      accountNumber: '96247GHX7B',
      accountName: 'DO DINH MANH',
      amount: 20_000,
    });
    assert.ok(qrUrl.includes('/image/BIDV-96247GHX7B-compact2.png'));

    const dl = new URL(
      buildVietQrDeeplink({
        appId: 'bidv',
        recipientBankCode: 'BIDV',
        accountNumber: '96247GHX7B',
        accountName: 'DO DINH MANH',
        amount: 20_000,
        callbackUrl: 'https://lubu.vn/donate',
      })
    );
    assert.equal(dl.searchParams.get('ba'), '96247GHX7B@bidv');
  });

  it('đánh dấu chính xác 5 ngân hàng hỗ trợ autofill của VietQR', () => {
    const autofillIds = VIETQR_BANK_APPS.filter((a) => a.autofill)
      .map((a) => a.id)
      .sort();
    assert.deepEqual(autofillIds, ['acb', 'bidv', 'icb', 'mb', 'ocb']);
    assert.equal(findVietQrBankApp('vcb')?.autofill, false);
  });
});
