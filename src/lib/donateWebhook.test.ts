import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractWebhookSecret,
  verifyDonateWebhookSecret,
  parseVndAmountString,
  parseBidvNotification,
  parseWebhookBody,
  formatDonateTelegramMessage,
  isDonationKeywordMatched,
} from './donateWebhook';
import { Donation } from '@/models/Donation';
import { getDonateTelegramConfig } from './telegramLogger';

const VALID_SECRET = 'sutie-macrodroid-secret-123456';

describe('donateWebhook — xác thực secret, phân tích BIDV OTT/SMS và định dạng Telegram', () => {
  it('từ chối khi chưa cấu hình hoặc secret quá ngắn (< 16 ký tự)', () => {
    const headers = new Headers({ 'x-webhook-secret': 'short-secret' });
    assert.deepEqual(verifyDonateWebhookSecret(headers, undefined), {
      ok: false,
      reason: 'not_configured',
    });
    assert.deepEqual(verifyDonateWebhookSecret(headers, 'short-secret'), {
      ok: false,
      reason: 'not_configured',
    });
  });

  it('chấp nhận secret qua x-webhook-secret, Bearer hoặc Apikey và từ chối khi sai', () => {
    assert.deepEqual(
      verifyDonateWebhookSecret(
        new Headers({ 'x-webhook-secret': VALID_SECRET }),
        VALID_SECRET
      ),
      { ok: true }
    );
    assert.deepEqual(
      verifyDonateWebhookSecret(
        new Headers({ authorization: `Bearer ${VALID_SECRET}` }),
        VALID_SECRET
      ),
      { ok: true }
    );
    assert.deepEqual(
      verifyDonateWebhookSecret(
        new Headers({ authorization: `Apikey ${VALID_SECRET}` }),
        VALID_SECRET
      ),
      { ok: true }
    );
    assert.equal(extractWebhookSecret(new Headers()), null);
    assert.deepEqual(
      verifyDonateWebhookSecret(
        new Headers({ 'x-webhook-secret': 'wrong-secret-value-123456' }),
        VALID_SECRET
      ),
      { ok: false, reason: 'unauthorized' }
    );
  });

  it('chuyển đúng các định dạng tiền VNĐ sang số nguyên', () => {
    assert.equal(parseVndAmountString('50,000'), 50_000);
    assert.equal(parseVndAmountString('50.000'), 50_000);
    assert.equal(parseVndAmountString('1,250,000.00'), 1_250_000);
    assert.equal(parseVndAmountString('100000'), 100_000);
    assert.equal(parseVndAmountString('0'), 0);
  });

  it('phân tích đúng thông báo tiền vào BIDV OTT và loại bỏ Số dư khỏi nội dung', () => {
    const parsed = parseBidvNotification(
      {
        title: 'BIDV SmartBanking',
        text: 'Tài khoản 2154001231 vào + 50,000 VND lúc 14:45 02/12/2026. Số dư: 12,500,000 VND. ND: Ung Ho Sutie',
        source: 'macrodroid',
      },
      1_700_000_000_000
    );

    assert.equal(parsed.kind, 'donation');
    if (parsed.kind !== 'donation') return;
    assert.equal(parsed.amount, 50_000);
    assert.equal(parsed.accountNumber, '2154001231');
    assert.equal(parsed.note, 'Ung Ho Sutie');
    assert.equal(parsed.matchedKeyword, true);
    assert.equal(parsed.transactionTimeText, '14:45 02/12/2026');
    assert.equal(parsed.source, 'macrodroid');

    const msg = formatDonateTelegramMessage(parsed);
    assert.ok(msg.includes('[NHẬN DONATE] +50.000đ'));
    assert.ok(!msg.includes('12,500,000'));
    assert.ok(!msg.includes('Số dư'));
  });

  it('lọc bỏ Số dư ngay cả khi Số dư đứng sau ND:', () => {
    const parsed = parseBidvNotification({
      text: 'TK 2154001231 +100.000 VND luc 02/12/2026 15:00. ND: Cam on nhom dich. So du: 9,999,000 VND',
    });

    assert.equal(parsed.kind, 'donation');
    if (parsed.kind !== 'donation') return;
    assert.equal(parsed.amount, 100_000);
    assert.equal(parsed.note, 'Cam on nhom dich');
    assert.equal(parsed.matchedKeyword, false);

    const msg = formatDonateTelegramMessage(parsed);
    assert.ok(msg.includes('[TIỀN VÀO BIDV] +100.000đ'));
    assert.ok(!msg.includes('9,999,000'));
  });

  it('bỏ qua giao dịch tiền ra và thông báo quảng cáo không phải giao dịch', () => {
    assert.deepEqual(
      parseBidvNotification({
        text: 'Tài khoản 2154001231 ra - 50,000 VND lúc 14:45 02/12/2026. Số dư: 1,500,000 VND. ND: Mua hang',
      }),
      { kind: 'ignored', reason: 'outgoing' }
    );

    assert.deepEqual(
      parseBidvNotification({
        amount: 50_000,
        transferType: 'out',
      }),
      { kind: 'ignored', reason: 'outgoing' }
    );

    assert.deepEqual(
      parseBidvNotification({
        title: 'BIDV SmartBanking',
        text: 'Ưu đãi hoàn tiền đến 50% khi thanh toán hóa đơn cuối tuần này!',
      }),
      { kind: 'ignored', reason: 'unrecognized_format' }
    );
  });

  it('tạo dedupeHash giống nhau cho thông báo trùng lặp và khác nhau cho giao dịch khác', () => {
    const first = parseBidvNotification({
      text: 'TK 2154001231 vào + 50,000 VND lúc 14:45 02/12/2026. ND: Ung Ho Sutie',
    });
    const duplicate = parseBidvNotification({
      text: 'TK 2154001231 vào + 50,000 VND lúc 14:45 02/12/2026. ND: Ung Ho Sutie',
    });
    const differentTime = parseBidvNotification({
      text: 'TK 2154001231 vào + 50,000 VND lúc 14:46 02/12/2026. ND: Ung Ho Sutie',
    });

    assert.equal(first.kind, 'donation');
    assert.equal(duplicate.kind, 'donation');
    assert.equal(differentTime.kind, 'donation');
    if (first.kind !== 'donation' || duplicate.kind !== 'donation' || differentTime.kind !== 'donation') return;

    assert.equal(first.dedupeHash, duplicate.dedupeHash);
    assert.notEqual(first.dedupeHash, differentTime.dedupeHash);
  });

  it('nhận diện từ khóa donate không phân biệt hoa thường và dấu tiếng Việt', () => {
    assert.equal(isDonationKeywordMatched('Ủng hộ Sutie 1 ly cà phê'), true);
    assert.equal(isDonationKeywordMatched('Chuyen tien thanh toan'), false);
  });

  it('hỗ trợ đọc cả payload JSON lẫn application/x-www-form-urlencoded (MacroDroid)', () => {
    const jsonPayload = parseWebhookBody(
      JSON.stringify({ title: 'BIDV', text: 'TK 2154001231 +50,000 VND. ND: Ung Ho Sutie' }),
      'application/json'
    );
    assert.equal(jsonPayload?.title, 'BIDV');

    const formPayload = parseWebhookBody(
      'title=BIDV&text=TK+2154001231+%2B50%2C000+VND.+ND%3A+%22Ung+Ho+Sutie%22&source=macrodroid',
      'application/x-www-form-urlencoded; charset=utf-8'
    );
    assert.equal(formPayload?.source, 'macrodroid');
    const parsed = parseBidvNotification(formPayload!);
    assert.equal(parsed.kind, 'donation');
    if (parsed.kind === 'donation') {
      assert.equal(parsed.amount, 50_000);
      assert.equal(parsed.note, '"Ung Ho Sutie"');
    }

    assert.equal(parseWebhookBody('not json', 'application/json'), null);
  });

  it('hỗ trợ payload JSON chuẩn của SePay Webhook (transferAmount, id, referenceCode) và bỏ qua số dư accumulated', () => {
    const sepayIncoming = parseBidvNotification({
      id: 92704,
      gateway: 'BIDV',
      transactionDate: '2026-12-02 14:55:00',
      accountNumber: '2154001231',
      subAccount: '96247GHX7B',
      content: 'Ung Ho Sutie',
      transferType: 'in',
      transferAmount: 50_000,
      accumulated: 19_077_000,
      referenceCode: '208V009252001511',
    } as Record<string, unknown>);

    assert.equal(sepayIncoming.kind, 'donation');
    if (sepayIncoming.kind === 'donation') {
      assert.equal(sepayIncoming.amount, 50_000);
      assert.equal(sepayIncoming.source, 'sepay');
      assert.equal(sepayIncoming.accountNumber, '96247GHX7B');
      assert.equal(sepayIncoming.matchedKeyword, true);
      const msg = formatDonateTelegramMessage(sepayIncoming);
      assert.ok(msg.includes('SePay Webhook'));
      assert.ok(!msg.includes('19,077,000'));
    }

    const vaFromText = parseBidvNotification({
      text: 'TK 96247GHX7B vào + 20,000 VND lúc 15:10 02/12/2026. ND: Ung Ho Sutie',
    });
    assert.equal(vaFromText.kind, 'donation');
    if (vaFromText.kind === 'donation') {
      assert.equal(vaFromText.accountNumber, '96247GHX7B');
    }

    assert.deepEqual(
      parseBidvNotification({
        id: 92705,
        gateway: 'BIDV',
        transferType: 'out',
        transferAmount: 50_000,
      }),
      { kind: 'ignored', reason: 'outgoing' }
    );
  });

  it('ràng buộc Donation schema đúng chuẩn', () => {
    const amountPath = Donation.schema.path('amount') as { options?: { min?: number; required?: boolean } };
    const sourcePath = Donation.schema.path('source') as { enumValues?: unknown[] };
    assert.equal(amountPath.options?.min, 1);
    assert.deepEqual(sourcePath.enumValues, ['macrodroid', 'tasker', 'sepay', 'webhook']);
  });

  it('ưu tiên MONEY_TLG_* cho thông báo nhận tiền donate và fallback về TELEGRAM_* khi trống', () => {
    const prev = {
      MONEY_TLG_BOT_TOKEN: process.env.MONEY_TLG_BOT_TOKEN,
      MONEY_TLG_CHAT_ID: process.env.MONEY_TLG_CHAT_ID,
      TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
    };

    try {
      process.env.TELEGRAM_BOT_TOKEN = 'main-bot-token';
      process.env.TELEGRAM_CHAT_ID = 'main-chat-id';
      delete process.env.MONEY_TLG_BOT_TOKEN;
      delete process.env.MONEY_TLG_CHAT_ID;
      assert.deepEqual(getDonateTelegramConfig(), {
        token: 'main-bot-token',
        chatId: 'main-chat-id',
      });

      process.env.MONEY_TLG_BOT_TOKEN = 'money-bot-token';
      process.env.MONEY_TLG_CHAT_ID = 'money-chat-id';
      assert.deepEqual(getDonateTelegramConfig(), {
        token: 'money-bot-token',
        chatId: 'money-chat-id',
      });
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k as keyof typeof prev];
        else process.env[k as keyof typeof prev] = v;
      }
    }
  });
});
