import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeSepaySignature,
  verifySepaySignature,
  parseVndAmountString,
  parseSepayWebhook,
  parseWebhookBody,
  formatDonateTelegramMessage,
  isDonationKeywordMatched,
} from './donateWebhook';
import { Donation } from '@/models/Donation';

const VALID_SECRET = 'sutie-sepay-hmac-secret-123456';
const NOW_MS = 1_764_662_100_000;
const NOW_TS = String(NOW_MS / 1000);

const signedHeaders = (body: string, { secret = VALID_SECRET, ts = NOW_TS } = {}) =>
  new Headers({
    'x-sepay-timestamp': ts,
    'x-sepay-signature': `sha256=${computeSepaySignature(secret, ts, body)}`,
  });

const sepayIn = (overrides: Record<string, unknown> = {}) => ({
  id: 92704,
  gateway: 'BIDV',
  transactionDate: '2026-12-02 14:55:00',
  accountNumber: '2154001231',
  subAccount: '96247GHX7B',
  code: null,
  content: '159788875226 0343064599 ST7K9P2M Ung Ho Sutie',
  transferType: 'in',
  transferAmount: 50_000,
  accumulated: 19_077_000,
  referenceCode: '208V009252001511',
  description: 'NGUYEN VAN A chuyen tien ST7K9P2M Ung Ho Sutie',
  ...overrides,
});

describe('donateWebhook — xác thực chữ ký HMAC SePay, phân tích payload SePay và định dạng Telegram', () => {
  it('chữ ký HMAC-SHA256 khớp vector tính độc lập theo đặc tả SePay ({timestamp}.{raw_body}, hex)', () => {
    // Vector cố định, tính bằng crypto chuẩn: HMAC-SHA256("secret-0123456789", "1700000000.{\"id\":1}")
    const expected = crypto.createHmac('sha256', 'secret-0123456789').update('1700000000.{"id":1}').digest('hex');
    assert.equal(computeSepaySignature('secret-0123456789', '1700000000', '{"id":1}'), expected);
    assert.equal(computeSepaySignature('secret-0123456789', '1700000000', Buffer.from('{"id":1}')), expected);
    assert.match(expected, /^[0-9a-f]{64}$/);
  });

  it('chấp nhận chữ ký đúng (kể cả hex viết hoa), từ chối khi chưa cấu hình secret', () => {
    const body = JSON.stringify(sepayIn());
    assert.deepEqual(verifySepaySignature(signedHeaders(body), body, VALID_SECRET, NOW_MS), { ok: true });
    const upper = new Headers({
      'x-sepay-timestamp': NOW_TS,
      'x-sepay-signature': `sha256=${computeSepaySignature(VALID_SECRET, NOW_TS, body).toUpperCase()}`,
    });
    assert.deepEqual(verifySepaySignature(upper, body, VALID_SECRET, NOW_MS), { ok: true });
    for (const secret of [undefined, '', 'short-secret']) {
      assert.deepEqual(verifySepaySignature(signedHeaders(body), body, secret, NOW_MS), {
        ok: false,
        reason: 'not_configured',
      });
    }
  });

  it('từ chối khi sửa body, sửa timestamp, sai secret hoặc thiếu/sai định dạng header', () => {
    const body = JSON.stringify(sepayIn());
    const headers = signedHeaders(body);
    const fail = (h: Headers, b: string | Buffer = body) => verifySepaySignature(h, b, VALID_SECRET, NOW_MS);

    // Sửa số tiền 50.000 → 5.000.000 sau khi ký
    assert.deepEqual(fail(headers, body.replace('50000', '5000000')), { ok: false, reason: 'invalid_signature' });
    // Đổi timestamp nhưng giữ chữ ký cũ
    const shifted = new Headers(headers);
    shifted.set('x-sepay-timestamp', String(Number(NOW_TS) + 1));
    assert.deepEqual(fail(shifted), { ok: false, reason: 'invalid_signature' });
    // Ký bằng secret khác
    assert.deepEqual(fail(signedHeaders(body, { secret: 'attacker-secret-123456789' })), {
      ok: false,
      reason: 'invalid_signature',
    });
    // Thiếu header / sai định dạng / header API key kiểu cũ
    assert.deepEqual(fail(new Headers()), { ok: false, reason: 'missing_signature' });
    assert.deepEqual(fail(new Headers({ authorization: `Apikey ${VALID_SECRET}` })), {
      ok: false,
      reason: 'missing_signature',
    });
    for (const sig of ['abc', `sha1=${'a'.repeat(64)}`, `sha256=${'z'.repeat(64)}`, `sha256=${'a'.repeat(63)}`]) {
      assert.deepEqual(fail(new Headers({ 'x-sepay-timestamp': NOW_TS, 'x-sepay-signature': sig })), {
        ok: false,
        reason: 'malformed',
      });
    }
    for (const ts of ['abc', '-1', '1.5', '1'.repeat(13)]) {
      assert.deepEqual(fail(signedHeaders(body, { ts })), { ok: false, reason: 'malformed' });
    }
  });

  it('chống replay: timestamp lệch quá 5 phút (quá khứ hoặc tương lai) bị từ chối', () => {
    const body = JSON.stringify(sepayIn());
    const at = (offsetSec: number) => signedHeaders(body, { ts: String(Number(NOW_TS) + offsetSec) });
    assert.deepEqual(verifySepaySignature(at(-300), body, VALID_SECRET, NOW_MS), { ok: true });
    assert.deepEqual(verifySepaySignature(at(300), body, VALID_SECRET, NOW_MS), { ok: true });
    assert.deepEqual(verifySepaySignature(at(-301), body, VALID_SECRET, NOW_MS), { ok: false, reason: 'stale' });
    assert.deepEqual(verifySepaySignature(at(301), body, VALID_SECRET, NOW_MS), { ok: false, reason: 'stale' });
    assert.deepEqual(verifySepaySignature(at(-3600), body, VALID_SECRET, NOW_MS), { ok: false, reason: 'stale' });
  });

  it('chuyển đúng các định dạng tiền VNĐ sang số nguyên', () => {
    assert.equal(parseVndAmountString('50,000'), 50_000);
    assert.equal(parseVndAmountString('50.000'), 50_000);
    assert.equal(parseVndAmountString('1,250,000.00'), 1_250_000);
    assert.equal(parseVndAmountString('100000'), 100_000);
    assert.equal(parseVndAmountString('0'), 0);
  });

  it('phân tích payload SePay chuẩn và không làm lộ số dư accumulated', () => {
    const parsed = parseSepayWebhook(sepayIn());
    assert.equal(parsed.kind, 'donation');
    if (parsed.kind !== 'donation') return;
    assert.equal(parsed.amount, 50_000);
    assert.equal(parsed.source, 'sepay');
    assert.equal(parsed.accountNumber, '96247GHX7B');
    assert.equal(parsed.invoiceCode, 'ST7K9P2M');
    assert.equal(parsed.transactionTimeText, '2026-12-02 14:55:00');
    assert.equal(parsed.description, 'NGUYEN VAN A chuyen tien ST7K9P2M Ung Ho Sutie');
    assert.equal(parsed.matchedKeyword, true);

    const msg = formatDonateTelegramMessage({ ...parsed, donorName: 'Minh', donorMessage: 'Chúc nhóm khỏe' });
    assert.ok(msg.includes('[NHẬN DONATE] +50.000đ'));
    assert.ok(msg.includes('Người ủng hộ: Minh'));
    assert.ok(msg.includes('Lời nhắn: Chúc nhóm khỏe'));
    assert.ok(msg.includes('Mã hóa đơn: ST7K9P2M'));
    assert.ok(msg.includes('Nguồn: SePay Webhook'));
    assert.ok(!msg.includes('19.077.000') && !msg.includes('19,077,000'));
  });

  it('lọc bỏ "Số dư" trong content/description và nhận transferAmount dạng chuỗi', () => {
    const parsed = parseSepayWebhook(
      sepayIn({
        transferAmount: '100,000',
        content: 'Cam on nhom dich. So du: 9,999,000 VND',
        description: 'TK 2154001231 +100,000 VND. SD: 9,999,000 VND. ND: Cam on nhom dich',
      })
    );
    assert.equal(parsed.kind, 'donation');
    if (parsed.kind !== 'donation') return;
    assert.equal(parsed.amount, 100_000);
    assert.equal(parsed.matchedKeyword, false);
    const msg = formatDonateTelegramMessage(parsed);
    assert.ok(msg.includes('[TIỀN VÀO BIDV] +100.000đ'));
    assert.ok(!msg.includes('9,999,000'));
  });

  it('bỏ qua tiền ra, thiếu transferType, số tiền không hợp lệ và payload kiểu cũ (text/title)', () => {
    assert.deepEqual(parseSepayWebhook(sepayIn({ transferType: 'out' })), { kind: 'ignored', reason: 'outgoing' });
    assert.deepEqual(parseSepayWebhook(sepayIn({ transferType: undefined })), {
      kind: 'ignored',
      reason: 'unrecognized_format',
    });
    for (const transferAmount of [0, -50_000, '-50000', 'abc', null, 1e20, Number.NaN]) {
      assert.deepEqual(parseSepayWebhook(sepayIn({ transferAmount })), { kind: 'ignored', reason: 'invalid_amount' });
    }
    // Định dạng MacroDroid/Tasker cũ (chỉ có text thông báo) không còn được xử lý
    assert.deepEqual(
      parseSepayWebhook({
        title: 'BIDV SmartBanking',
        text: 'TK 2154001231 vào + 50,000 VND lúc 14:45 02/12/2026. ND: Ung Ho Sutie',
      } as Record<string, unknown>),
      { kind: 'ignored', reason: 'unrecognized_format' }
    );
  });

  it('bắt buộc có mã giao dịch (referenceCode hoặc id), không dedupe theo thời gian', () => {
    assert.deepEqual(parseSepayWebhook(sepayIn({ id: undefined, referenceCode: undefined })), {
      kind: 'ignored',
      reason: 'missing_transaction_id',
    });
    assert.deepEqual(parseSepayWebhook(sepayIn({ id: '', referenceCode: '  ' })), {
      kind: 'ignored',
      reason: 'missing_transaction_id',
    });
    const onlyId = parseSepayWebhook(sepayIn({ referenceCode: undefined }));
    assert.equal(onlyId.kind, 'donation');
  });

  it('dedupeHash chỉ phụ thuộc gateway + mã giao dịch', () => {
    const first = parseSepayWebhook(sepayIn());
    const retryLater = parseSepayWebhook(sepayIn({ transactionDate: '2026-12-02 18:00:00' }));
    const otherTx = parseSepayWebhook(sepayIn({ referenceCode: '208V009252001512' }));
    // Hai khoản ủng hộ giống hệt nhau nhưng khác mã giao dịch không bị gộp
    const twin = parseSepayWebhook(sepayIn({ id: 92705, referenceCode: '208V009252009999' }));
    assert.ok(first.kind === 'donation' && retryLater.kind === 'donation');
    assert.ok(otherTx.kind === 'donation' && twin.kind === 'donation');
    if (first.kind !== 'donation' || retryLater.kind !== 'donation') return;
    if (otherTx.kind !== 'donation' || twin.kind !== 'donation') return;
    assert.equal(first.dedupeHash, retryLater.dedupeHash);
    assert.notEqual(first.dedupeHash, otherTx.dedupeHash);
    assert.notEqual(first.dedupeHash, twin.dedupeHash);
  });

  it('nhận diện từ khóa donate không phân biệt hoa thường và dấu tiếng Việt', () => {
    assert.equal(isDonationKeywordMatched('Ủng hộ Sutie 1 ly cà phê'), true);
    assert.equal(isDonationKeywordMatched('Chuyen tien thanh toan'), false);
  });

  it('chỉ đọc body JSON object (không còn form-urlencoded)', () => {
    assert.equal(parseWebhookBody(JSON.stringify(sepayIn()))?.id, 92704);
    assert.equal(parseWebhookBody('title=BIDV&text=abc'), null);
    assert.equal(parseWebhookBody('not json'), null);
    assert.equal(parseWebhookBody('[1,2]'), null);
    assert.equal(parseWebhookBody(''), null);
  });

  it('ràng buộc Donation schema đúng chuẩn', () => {
    const amountPath = Donation.schema.path('amount') as { options?: { min?: number; required?: boolean } };
    const sourcePath = Donation.schema.path('source') as {
      enumValues?: unknown[];
      options?: { default?: unknown };
    };
    assert.equal(amountPath.options?.min, 1);
    // Giữ giá trị cũ cho bản ghi lịch sử; bản ghi mới mặc định là sepay
    assert.deepEqual(sourcePath.enumValues, ['macrodroid', 'tasker', 'sepay', 'webhook']);
    assert.equal(sourcePath.options?.default, 'sepay');
  });

  it('số tiền quá lớn (> 1.000 tỷ) bị bỏ qua cho cả dạng number và chuỗi', () => {
    for (const transferAmount of [1e20, 1_000_000_000_001, Number.MAX_VALUE, '1000000000001']) {
      const parsed = parseSepayWebhook(sepayIn({ transferAmount }));
      assert.equal(parsed.kind, 'ignored', `amount=${transferAmount}`);
    }
    assert.equal(parseSepayWebhook(sepayIn({ transferAmount: 1_000_000_000_000 })).kind, 'donation');
  });

  it('Telegram cảnh báo chuyển thiếu khi số tiền nhỏ hơn hóa đơn', () => {
    const base = {
      amount: 1_000,
      note: 'STABCDEF Ung Ho Sutie',
      invoiceCode: 'STABCDEF',
      matchedKeyword: true,
      gateway: 'BIDV',
      accountNumber: '',
      transactionTimeText: '',
    };
    assert.match(
      formatDonateTelegramMessage({ ...base, underpaidInvoiceAmount: 100_000 }),
      /Chuyển thiếu: hóa đơn yêu cầu 100\.000đ/
    );
    assert.doesNotMatch(formatDonateTelegramMessage(base), /Chuyển thiếu/);
  });
});
