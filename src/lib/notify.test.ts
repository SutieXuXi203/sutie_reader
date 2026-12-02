import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dismissToast,
  getToastServerSnapshot,
  getToastSnapshot,
  notify,
  subscribeToast,
} from './notify';

describe('notify — store thông báo không reflow và hỗ trợ SSR/promise', () => {
  afterEach(() => {
    notify.dismiss();
  });

  it('tạo thông báo với đúng loại, mô tả, action và phát sự kiện tới subscriber', () => {
    let notified = 0;
    const unsubscribe = subscribeToast(() => {
      notified += 1;
    });

    const id = notify.warning('Chưa có quyền đọc', {
      description: 'Liên hệ admin để được cấp quyền.',
      action: { label: 'Liên hệ', onClick: () => {} },
      duration: 5000,
    });

    const snap = getToastSnapshot();
    assert.ok(snap);
    assert.equal(snap.id, id);
    assert.equal(snap.type, 'warning');
    assert.equal(snap.title, 'Chưa có quyền đọc');
    assert.equal(snap.description, 'Liên hệ admin để được cấp quyền.');
    assert.equal(snap.action?.label, 'Liên hệ');
    assert.equal(snap.duration, 5000);
    assert.equal(notified, 1);

    unsubscribe();
  });

  it('bỏ qua dismissToast nếu truyền id cũ, chỉ đóng khi khớp id hoặc không truyền id', () => {
    const firstId = notify.success('Thứ nhất', 'Mô tả 1');
    const secondId = notify.info('Thứ hai', 'Mô tả 2');

    dismissToast(firstId);
    assert.equal(getToastSnapshot()?.id, secondId);

    dismissToast(secondId);
    assert.equal(getToastSnapshot(), null);
  });

  it('hỗ trợ notify.promise chuyển trạng thái từ loading sang success và error', async () => {
    const okId = notify.promise(Promise.resolve(42), {
      loading: 'Đang tải...',
      loadingDescription: 'Vui lòng chờ',
      success: (n) => `Xong ${n}`,
      error: 'Thất bại',
      duration: 2500,
    });

    assert.equal(getToastSnapshot()?.type, 'loading');
    assert.equal(getToastSnapshot()?.duration, Infinity);

    await Promise.resolve();
    const afterOk = getToastSnapshot();
    assert.equal(afterOk?.id, okId);
    assert.equal(afterOk?.type, 'success');
    assert.equal(afterOk?.title, 'Xong 42');
    assert.equal(afterOk?.duration, 2500);
    assert.equal(afterOk?.progressVersion, 2);

    const failId = notify.promise(Promise.reject(new Error('boom')), {
      loading: 'Đang gửi...',
      success: 'OK',
      error: (err) => `Lỗi: ${(err as Error).message}`,
    });

    await Promise.resolve();
    const afterFail = getToastSnapshot();
    assert.equal(afterFail?.id, failId);
    assert.equal(afterFail?.type, 'error');
    assert.equal(afterFail?.title, 'Lỗi: boom');
  });

  it('luôn trả null cho getToastServerSnapshot để an toàn SSR', () => {
    notify.show('Client only');
    assert.equal(getToastServerSnapshot(), null);
  });
});
