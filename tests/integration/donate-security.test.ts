/**
 * Kiểm thử tích hợp bảo mật DONATE: gọi TRỰC TIẾP route handler thật trên MongoDB thật.
 *
 * Chạy:  MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sutie_test npm run test:integration
 * Dùng database riêng `<tên>_donate` và xóa sau khi chạy. Telegram bị tắt (không gửi tin thật).
 * Không có giao dịch tiền thật: webhook được ký HMAC-SHA256 đúng đặc tả SePay (X-SePay-Signature / X-SePay-Timestamp).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';

const BASE_URI = process.env.MONGODB_TEST_URI;
const skip = BASE_URI ? false : 'MONGODB_TEST_URI chưa được đặt';

const WEBHOOK_SECRET = 'donate-test-secret-0123456789abcdef';
let ipCounter = 0;
const nextIp = () => `10.77.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

function withDbSuffix(uri: string, suffix: string): string {
  const url = new URL(uri);
  const name = url.pathname.replace(/^\//, '') || 'sutie_test';
  url.pathname = `/${name}${suffix}`;
  return url.toString();
}

function webhookRequest(
  body: unknown,
  {
    secret = WEBHOOK_SECRET as string | null,
    ip = nextIp(),
    raw = false,
    timestamp = Math.floor(Date.now() / 1000),
    tamper,
  }: { secret?: string | null; ip?: string; raw?: boolean; timestamp?: number; tamper?: (b: string) => string } = {}
) {
  const payload = raw ? String(body) : JSON.stringify({ transferType: 'in', gateway: 'BIDV', ...(body as object) });
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-forwarded-for': ip,
  };
  if (secret !== null) {
    const ts = String(timestamp);
    const sig = createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
    headers['x-sepay-timestamp'] = ts;
    headers['x-sepay-signature'] = `sha256=${sig}`;
  }
  return new NextRequest('http://localhost:3000/api/donate/webhook', {
    method: 'POST',
    headers,
    body: tamper ? tamper(payload) : payload,
  });
}

function invoiceRequest(body: unknown, ip = nextIp()) {
  return new NextRequest('http://localhost:3000/api/donate/invoices', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
}

describe('Tích hợp: bảo mật Donate (route thật + MongoDB)', { skip }, () => {
  let mongoose: typeof import('mongoose').default;
  let webhook: typeof import('@/app/api/donate/webhook/route').POST;
  let createInvoice: typeof import('@/app/api/donate/invoices/route').POST;
  let getInvoice: typeof import('@/app/api/donate/invoices/[code]/route').GET;
  let Donation: typeof import('@/models/Donation').Donation;
  let DonationInvoice: typeof import('@/models/DonationInvoice').DonationInvoice;

  async function newInvoice(amount: number, donorName = 'Tester') {
    const res = await createInvoice(invoiceRequest({ amount, donorName, donorMessage: 'hi' }));
    assert.equal(res.status, 201);
    return (await res.json()) as { code: string; token: string; amount: number; status: string };
  }

  function poll(code: string, token: string) {
    return getInvoice(
      new NextRequest(
        `http://localhost:3000/api/donate/invoices/${code}?token=${encodeURIComponent(token)}`,
        { headers: { 'x-forwarded-for': nextIp() } }
      ),
      { params: Promise.resolve({ code }) }
    );
  }

  before(async () => {
    process.env.MONGODB_URI = withDbSuffix(BASE_URI!, '_donate');
    process.env.JWT_SECRET = 'integration-secret-integration-secret-1234';
    process.env.DONATE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;

    mongoose = (await import('mongoose')).default;
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    await mongoose.connection.dropDatabase();
    ({ Donation } = await import('@/models/Donation'));
    ({ DonationInvoice } = await import('@/models/DonationInvoice'));
    const { RateLimit } = await import('@/models/RateLimit');
    await Promise.all([Donation.init(), DonationInvoice.init(), RateLimit.init()]);

    ({ POST: webhook } = await import('@/app/api/donate/webhook/route'));
    ({ POST: createInvoice } = await import('@/app/api/donate/invoices/route'));
    ({ GET: getInvoice } = await import('@/app/api/donate/invoices/[code]/route'));
  });

  after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  // ---------- Tạo hóa đơn ----------
  it('tạo hóa đơn: từ chối số tiền âm, thập phân, dưới tối thiểu, quá lớn, sai kiểu', async () => {
    for (const amount of [-1000, 1500.5, 999, 500_000_001, '100000', Number.MAX_SAFE_INTEGER]) {
      const res = await createInvoice(invoiceRequest({ amount }));
      assert.equal(res.status, 400, `amount=${String(amount)} phải bị từ chối`);
    }
    assert.equal(await DonationInvoice.countDocuments(), 0);
  });

  it('tạo hóa đơn: mass-assignment status/paidAmount/code/userId bị bỏ qua', async () => {
    const res = await createInvoice(
      invoiceRequest({
        amount: 50_000,
        status: 'paid',
        paidAmount: 999_999,
        code: 'STAAAAAA',
        userId: 'admin',
        accessTokenHash: 'x',
      })
    );
    assert.equal(res.status, 201);
    const body = await res.json();
    const doc = await DonationInvoice.findOne({ code: body.code }).lean();
    assert.equal(doc!.status, 'pending');
    assert.equal(doc!.paidAmount, 0);
    assert.notEqual(doc!.code, 'STAAAAAA');
    assert.equal(doc!.userId, '');
    assert.notEqual(doc!.accessTokenHash, 'x');
  });

  it('tạo hóa đơn: double-click / 10 request song song tạo 10 hóa đơn mã khác nhau, không 500', async () => {
    const ip = nextIp();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => createInvoice(invoiceRequest({ amount: 10_000 }, ip)))
    );
    assert.deepEqual([...new Set(results.map((r) => r.status))], [201]);
    const codes = await Promise.all(results.map(async (r) => (await r.json()).code));
    assert.equal(new Set(codes).size, 10);
  });

  it('tạo hóa đơn: rate limit 20 req/phút/IP', async () => {
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await createInvoice(invoiceRequest({ amount: 0 }, ip))).status);
    assert.equal(statuses.filter((s) => s === 201).length, 20);
    assert.equal(statuses.filter((s) => s === 429).length, 2);
  });

  // ---------- Tra cứu hóa đơn (IDOR) ----------
  it('tra cứu hóa đơn: thiếu token / sai token / token của hóa đơn khác đều 404; không lộ hash', async () => {
    const a = await newInvoice(20_000);
    const b = await newInvoice(30_000);
    assert.equal((await poll(a.code, '')).status, 404);
    assert.equal((await poll(a.code, 'deadbeef')).status, 404);
    assert.equal((await poll(a.code, b.token)).status, 404, 'không dùng token của B để xem A');
    const ok = await poll(a.code, a.token);
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.accessTokenHash, undefined);
    assert.equal(body.userId, undefined);
    assert.equal(body.status, 'pending');
  });

  // ---------- Xác thực webhook ----------
  it('webhook: không secret / sai secret → 401, không ghi DB', async () => {
    const before = await Donation.countDocuments();
    const payload = { transferAmount: 100_000, content: 'ung ho sutie', referenceCode: 'fake-1' };
    assert.equal((await webhook(webhookRequest(payload, { secret: null }))).status, 401);
    assert.equal((await webhook(webhookRequest(payload, { secret: 'wrong-secret-wrong-secret' }))).status, 401);
    assert.equal(
      (await webhook(webhookRequest(payload, { secret: WEBHOOK_SECRET.slice(0, -1) + 'X' }))).status,
      401
    );
    assert.equal(await Donation.countDocuments(), before);
  });

  it('HMAC: sửa số tiền sau khi ký → 401, không ghi DB, không đổi trạng thái hóa đơn', async () => {
    const inv = await newInvoice(500_000);
    const before = await Donation.countDocuments();
    const res = await webhook(
      webhookRequest(
        { transferAmount: 2_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-TAMPER' },
        { tamper: (b) => b.replace('"transferAmount":2000', '"transferAmount":500000') }
      )
    );
    assert.equal(res.status, 401);
    assert.equal(await Donation.countDocuments(), before);
    assert.equal((await DonationInvoice.findOne({ code: inv.code }).lean())!.status, 'pending');
  });

  it('HMAC: chữ ký hợp lệ nhưng timestamp cũ hơn 5 phút (replay) → 401', async () => {
    const before = await Donation.countDocuments();
    const old = Math.floor(Date.now() / 1000) - 6 * 60;
    const res = await webhook(
      webhookRequest({ transferAmount: 10_000, content: 'ung ho', referenceCode: 'REF-STALE' }, { timestamp: old })
    );
    assert.equal(res.status, 401);
    const future = Math.floor(Date.now() / 1000) + 6 * 60;
    const res2 = await webhook(
      webhookRequest({ transferAmount: 10_000, content: 'ung ho', referenceCode: 'REF-FUTURE' }, { timestamp: future })
    );
    assert.equal(res2.status, 401);
    assert.equal(await Donation.countDocuments(), before);
  });

  it('HMAC: body chứa ký tự Unicode (tiếng Việt) vẫn xác thực đúng trên byte gốc', async () => {
    const res = await webhook(
      webhookRequest({ transferAmount: 3_000, content: 'Ủng hộ Sutie — cảm ơn nhóm dịch', referenceCode: 'REF-UNICODE' })
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
  });

  it('webhook: chưa cấu hình secret (hoặc quá ngắn) → 503 fail-closed', async () => {
    process.env.DONATE_WEBHOOK_SECRET = 'short';
    try {
      const res = await webhook(webhookRequest({ transferAmount: 1000 }, { secret: 'short' }));
      assert.equal(res.status, 503);
    } finally {
      process.env.DONATE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    }
  });

  it('webhook: brute-force secret bị khóa sau 10 lần sai/IP', async () => {
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await webhook(webhookRequest({ transferAmount: 1 }, { secret: `guess-${i}-xxxxxxxxxxxx`, ip }))).status);
    }
    assert.equal(statuses.filter((s) => s === 401).length, 10);
    assert.ok(statuses.slice(10).every((s) => s === 429));
    // Đúng secret cũng bị chặn khi đang khóa
    assert.equal((await webhook(webhookRequest({ transferAmount: 1000 }, { ip }))).status, 429);
  });

  // ---------- Thanh toán hợp lệ + idempotency ----------
  it('webhook hợp lệ: đánh dấu hóa đơn paid đúng số tiền, gắn donationId', async () => {
    const inv = await newInvoice(50_000, 'Alice');
    const res = await webhook(
      webhookRequest({ transferAmount: 50_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-OK-1', transferType: 'in' })
    );
    assert.equal(res.status, 200);
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(doc!.status, 'paid');
    assert.equal(doc!.paidAmount, 50_000);
    assert.ok(doc!.donationId);
    const donation = await Donation.findById(doc!.donationId).lean();
    assert.equal(donation!.donorName, 'Alice');
    assert.equal(donation!.invoiceCode, inv.code);
    const polled = await (await poll(inv.code, inv.token)).json();
    assert.equal(polled.status, 'paid');
  });

  it('replay: gửi lại cùng callback 5 lần → 1 Donation, hóa đơn không bị cập nhật lại', async () => {
    const inv = await newInvoice(20_000);
    const payload = { transferAmount: 20_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-REPLAY' };
    const first = await (await webhook(webhookRequest(payload))).json();
    const paidAt1 = (await DonationInvoice.findOne({ code: inv.code }).lean())!.paidAt;
    for (let i = 0; i < 4; i++) {
      const body = await (await webhook(webhookRequest(payload))).json();
      assert.equal(body.duplicate, true);
    }
    assert.equal(await Donation.countDocuments({ invoiceCode: inv.code }), 1);
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(String(doc!.donationId), first.id);
    assert.equal(doc!.paidAt!.getTime(), paidAt1!.getTime());
  });

  it('đồng thời: 20 callback giống nhau từ 20 IP cùng lúc → đúng 1 Donation, không 500', async () => {
    const inv = await newInvoice(30_000);
    const payload = { transferAmount: 30_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-CONCURRENT' };
    const results = await Promise.all(Array.from({ length: 20 }, () => webhook(webhookRequest(payload))));
    assert.ok(results.every((r) => r.status === 200), `statuses: ${results.map((r) => r.status)}`);
    const bodies = await Promise.all(results.map((r) => r.json()));
    assert.equal(bodies.filter((b) => !b.duplicate).length, 1);
    assert.equal(await Donation.countDocuments({ dedupeHash: { $exists: true }, invoiceCode: inv.code }), 1);
    assert.equal((await DonationInvoice.findOne({ code: inv.code }).lean())!.status, 'paid');
  });

  it('hóa đơn đã paid: giao dịch thứ hai cùng mã không ghi đè paidAmount/donationId', async () => {
    const inv = await newInvoice(10_000);
    await webhook(webhookRequest({ transferAmount: 10_000, content: `${inv.code} ung ho`, referenceCode: 'REF-P1' }));
    const firstDoc = await DonationInvoice.findOne({ code: inv.code }).lean();
    await webhook(webhookRequest({ transferAmount: 999_000, content: `${inv.code} ung ho`, referenceCode: 'REF-P2' }));
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(doc!.paidAmount, 10_000);
    assert.equal(String(doc!.donationId), String(firstDoc!.donationId));
  });

  // ---------- Gian lận số tiền ----------
  it('chuyển thiếu: hóa đơn 100.000đ nhưng chỉ chuyển 1.000đ → hóa đơn KHÔNG được đánh dấu paid', async () => {
    const inv = await newInvoice(100_000, 'Mallory');
    const res = await webhook(
      webhookRequest({ transferAmount: 1_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-UNDERPAY' })
    );
    assert.equal(res.status, 200);
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(doc!.status, 'pending', 'chuyển thiếu không được coi là đã thanh toán');
    const polled = await (await poll(inv.code, inv.token)).json();
    assert.equal(polled.status, 'pending');
    // Sau đó chuyển đủ thì hóa đơn mới paid
    await webhook(
      webhookRequest({ transferAmount: 100_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-FULLPAY' })
    );
    const after = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(after!.status, 'paid');
    assert.equal(after!.paidAmount, 100_000);
  });

  it('hóa đơn tự nhập (amount=0): số tiền bất kỳ ≥ 1đ đều hợp lệ', async () => {
    const inv = await newInvoice(0);
    await webhook(webhookRequest({ transferAmount: 2_000, content: `${inv.code} ung ho`, referenceCode: 'REF-FREE' }));
    assert.equal((await DonationInvoice.findOne({ code: inv.code }).lean())!.status, 'paid');
  });

  it('số tiền bất thường trong callback: âm, 0, chuỗi âm, tiền ra, NaN → bị bỏ qua, không ghi DB', async () => {
    const before = await Donation.countDocuments();
    const cases = [
      { transferAmount: -50_000, content: 'ung ho', referenceCode: 'neg-num' },
      { transferAmount: 0, content: 'ung ho', referenceCode: 'zero' },
      { transferAmount: '-50000', content: 'ung ho', referenceCode: 'neg-str' },
      { transferAmount: 50_000, transferType: 'out', content: 'ung ho', referenceCode: 'out' },
      { transferAmount: 'NaN', content: 'ung ho', referenceCode: 'nan' },
    ];
    for (const c of cases) {
      const body = await (await webhook(webhookRequest(c))).json();
      assert.equal(body.ignored, true, JSON.stringify(c));
    }
    assert.equal(await Donation.countDocuments(), before);
  });

  it('chỉ nhận chữ ký HMAC: header x-webhook-secret / Bearer / Apikey bị 401 dù secret đúng', async () => {
    const before = await Donation.countDocuments();
    const legacyHeaders: Record<string, string>[] = [
      { 'x-webhook-secret': WEBHOOK_SECRET },
      { authorization: `Bearer ${WEBHOOK_SECRET}` },
      { authorization: `Apikey ${WEBHOOK_SECRET}` },
    ];
    for (const header of legacyHeaders) {
      const res = await webhook(
        new NextRequest('http://localhost:3000/api/donate/webhook', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': nextIp(), ...header },
          body: JSON.stringify({ transferType: 'in', transferAmount: 50_000, content: 'ung ho', referenceCode: 'legacy-hdr' }),
        })
      );
      assert.equal(res.status, 401);
    }
    assert.equal(await Donation.countDocuments(), before);
  });

  it('đã gỡ MacroDroid/Tasker: payload text thông báo / form-urlencoded không được ghi nhận', async () => {
    const before = await Donation.countDocuments();
    const textPayload = await (
      await webhook(
        webhookRequest(
          { title: 'BIDV SmartBanking', text: 'TK 2154001231 vào + 50,000 VND lúc 14:45 02/12/2026. ND: Ung Ho Sutie', source: 'macrodroid', transferType: undefined },
        )
      )
    ).json();
    assert.equal(textPayload.ignored, true);
    const formRes = await webhook(
      webhookRequest('title=BIDV&text=TK+2154001231+%2B50%2C000+VND&source=macrodroid', { raw: true })
    );
    assert.equal(formRes.status, 400);
    assert.equal(await Donation.countDocuments(), before);
  });

  it('thiếu mã giao dịch (referenceCode/id) → bỏ qua, không dedupe theo thời gian', async () => {
    const before = await Donation.countDocuments();
    const body = await (await webhook(webhookRequest({ transferAmount: 50_000, content: 'ung ho sutie' }))).json();
    assert.equal(body.ignored, true);
    assert.equal(body.reason, 'missing_transaction_id');
    assert.equal(await Donation.countDocuments(), before);
  });

  it('hai khoản ủng hộ giống hệt nhau nhưng khác mã giao dịch → ghi đủ 2 bản', async () => {
    const before = await Donation.countDocuments();
    for (const id of [777001, 777002]) {
      await webhook(webhookRequest({ id, transferAmount: 20_000, content: 'Ung Ho Sutie', transactionDate: '2026-12-02 10:15:00' }));
    }
    assert.equal(await Donation.countDocuments(), before + 2);
  });

  it('số tiền cực lớn dạng number (1e20) bị từ chối giống dạng chuỗi', async () => {
    const before = await Donation.countDocuments();
    const body = await (await webhook(webhookRequest({ transferAmount: 1e20, content: 'ung ho', referenceCode: 'huge' }))).json();
    assert.equal(body.ignored, true);
    assert.equal(await Donation.countDocuments(), before);
  });

  // ---------- Toàn vẹn dữ liệu ----------
  it('khôi phục: Donation đã ghi nhưng server chết trước khi cập nhật hóa đơn → callback gửi lại vẫn đối soát hóa đơn', async () => {
    const inv = await newInvoice(40_000, 'Bob');
    const payload = { transferAmount: 40_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-CRASH' };
    // Mô phỏng crash: chạy parser thật để có dedupeHash, ghi Donation nhưng không cập nhật hóa đơn
    const { parseSepayWebhook } = await import('@/lib/donateWebhook');
    const parsed = parseSepayWebhook({ transferType: 'in', gateway: 'BIDV', ...payload });
    assert.equal(parsed.kind, 'donation');
    if (parsed.kind !== 'donation') return;
    await Donation.create({ dedupeHash: parsed.dedupeHash, amount: parsed.amount, note: parsed.note, gateway: parsed.gateway, source: parsed.source });

    const body = await (await webhook(webhookRequest(payload))).json();
    assert.equal(body.duplicate, true);
    assert.equal(await Donation.countDocuments({ dedupeHash: parsed.dedupeHash }), 1, 'không ghi trùng');
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    assert.equal(doc!.status, 'paid', 'hóa đơn phải được đối soát khi callback retry');
    const donation = await Donation.findOne({ dedupeHash: parsed.dedupeHash }).lean();
    assert.equal(String(doc!.donationId), String(donation!._id));
    assert.equal(donation!.donorName, 'Bob');
  });

  it('mã STxxxxxx không tồn tại (vd "STANDARD") không được tính là donate', async () => {
    const body = await (
      await webhook(webhookRequest({ transferAmount: 75_000, content: 'thanh toan goi STANDARD thang 12', referenceCode: 'not-donate' }))
    ).json();
    const donation = await Donation.findById(body.id).lean();
    assert.equal(donation!.matchedKeyword, false, 'chuyển khoản thường không được thống kê là donate');
  });

  it('callback mã hóa đơn đến trước khi hóa đơn tồn tại: Donation vẫn ghi, không tạo hóa đơn ma', async () => {
    const before = await DonationInvoice.countDocuments();
    const res = await webhook(webhookRequest({ transferAmount: 5_000, content: 'STZZZZ99 ung ho', referenceCode: 'early' }));
    assert.equal(res.status, 200);
    assert.equal(await DonationInvoice.countDocuments(), before);
  });

  // ---------- DON-06: hóa đơn pending tự hết hạn sau 72 giờ ----------
  it('TTL: hóa đơn mới có expiresAt = tạo + 72 giờ và MongoDB có TTL index', async () => {
    const t0 = Date.now();
    const inv = await newInvoice(15_000);
    const doc = await DonationInvoice.findOne({ code: inv.code }).lean();
    const delta = doc!.expiresAt!.getTime() - t0;
    assert.ok(Math.abs(delta - 72 * 3600_000) < 60_000, `expiresAt lệch: ${delta}`);
    const indexes = await DonationInvoice.collection.indexes();
    const ttl = indexes.find((i) => i.key.expiresAt === 1);
    assert.ok(ttl, 'TTL index chưa được tạo trên MongoDB');
    assert.equal(ttl!.expireAfterSeconds, 0);
  });

  it('TTL: hóa đơn đã thanh toán bị bỏ expiresAt (không bao giờ tự xóa); chuyển thiếu thì giữ hạn', async () => {
    const paid = await newInvoice(25_000);
    await webhook(webhookRequest({ transferAmount: 25_000, content: `${paid.code} ung ho`, referenceCode: 'REF-TTL-PAID' }));
    const paidDoc = await DonationInvoice.findOne({ code: paid.code }).lean();
    assert.equal(paidDoc!.status, 'paid');
    assert.equal(paidDoc!.expiresAt, undefined);

    const under = await newInvoice(90_000);
    await webhook(webhookRequest({ transferAmount: 1_000, content: `${under.code} ung ho`, referenceCode: 'REF-TTL-UNDER' }));
    const underDoc = await DonationInvoice.findOne({ code: under.code }).lean();
    assert.equal(underDoc!.status, 'pending');
    assert.ok(underDoc!.expiresAt instanceof Date);
  });

  it('TTL: hóa đơn pending đã quá hạn (TTL chưa kịp quét) trả 404 khi tra cứu', async () => {
    const inv = await newInvoice(12_000);
    assert.equal((await poll(inv.code, inv.token)).status, 200);
    await DonationInvoice.updateOne({ code: inv.code }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await poll(inv.code, inv.token)).status, 404);
  });

  it('TTL: giao dịch đến sau khi hóa đơn đã bị xóa vẫn được ghi nhận (chỉ thiếu tên người ủng hộ)', async () => {
    const inv = await newInvoice(18_000);
    await DonationInvoice.deleteOne({ code: inv.code }); // mô phỏng TTL đã xóa
    const body = await (
      await webhook(webhookRequest({ transferAmount: 18_000, content: `${inv.code} Ung Ho Sutie`, referenceCode: 'REF-TTL-LATE' }))
    ).json();
    assert.equal(body.ok, true);
    assert.equal(body.invoiceStatus, 'not_found');
    const donation = await Donation.findById(body.id).lean();
    assert.equal(donation!.amount, 18_000);
    assert.equal(donation!.matchedKeyword, true, 'nội dung có từ khóa ủng hộ');
  });

  // ---------- Không có API đổi trạng thái / cấp quyền lợi ----------
  it('không tồn tại endpoint ghi trạng thái hóa đơn (PATCH/PUT/DELETE) phía người dùng', async () => {
    const byCode = await import('@/app/api/donate/invoices/[code]/route');
    const list = await import('@/app/api/donate/invoices/route');
    for (const mod of [byCode, list] as Record<string, unknown>[]) {
      for (const m of ['PATCH', 'PUT', 'DELETE']) assert.equal(mod[m], undefined);
    }
    assert.equal((list as Record<string, unknown>).GET, undefined, 'không có API liệt kê hóa đơn công khai');
  });

  it('admin/donations: không đăng nhập → 403', async () => {
    const { GET } = await import('@/app/api/admin/donations/route');
    const res = await GET(new NextRequest('http://localhost:3000/api/admin/donations'));
    assert.equal(res.status, 403);
  });
});
