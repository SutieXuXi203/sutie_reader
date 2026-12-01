import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getPostTranslationStatus,
  mergeStatusTags,
  resolveThumbnailLeftBadge,
} from './postStatus';

describe('getPostTranslationStatus — nhận diện trạng thái từ tag truyện', () => {
  it('trả về Đang dịch khi gắn tag Ongoing (không phân biệt hoa/thường và khoảng trắng)', () => {
    assert.deepEqual(getPostTranslationStatus(['Ongoing']), {
      status: 'ongoing',
      label: 'Đang dịch',
      tag: 'ongoing',
    });
    assert.deepEqual(getPostTranslationStatus(['  ongoing  ', 'romance']), {
      status: 'ongoing',
      label: 'Đang dịch',
      tag: 'ongoing',
    });
  });

  it('trả về Hoàn thành khi gắn tag Complete (không phân biệt hoa/thường và khoảng trắng)', () => {
    assert.deepEqual(getPostTranslationStatus(['Complete']), {
      status: 'complete',
      label: 'Hoàn thành',
      tag: 'complete',
    });
    assert.deepEqual(getPostTranslationStatus(['action', '  COMPLETE ']), {
      status: 'complete',
      label: 'Hoàn thành',
      tag: 'complete',
    });
  });

  it('ưu tiên Hoàn thành nếu truyện đồng thời gắn cả Ongoing và Complete', () => {
    assert.deepEqual(getPostTranslationStatus(['ongoing', 'complete']), {
      status: 'complete',
      label: 'Hoàn thành',
      tag: 'complete',
    });
  });

  it('trả null khi không gắn tag hoặc chỉ có các tag thể loại thông thường', () => {
    assert.equal(getPostTranslationStatus(undefined), null);
    assert.equal(getPostTranslationStatus(null), null);
    assert.equal(getPostTranslationStatus([]), null);
    assert.equal(getPostTranslationStatus(['action', '18+', 'manhwa']), null);
  });
});

describe('resolveThumbnailLeftBadge — badge góc trên bên trái ảnh bìa PostCard', () => {
  it('hiển thị "Đang dịch" khi gắn tag Ongoing (cho cả 1 chương và nhiều chương)', () => {
    assert.deepEqual(
      resolveThumbnailLeftBadge({
        tags: ['Ongoing'],
        accessibleChapterLabel: '1 chương',
        isPartialAccess: false,
      }),
      {
        kind: 'ongoing',
        label: 'Đang dịch',
        title: 'Trạng thái: Đang dịch',
      }
    );

    assert.deepEqual(
      resolveThumbnailLeftBadge({
        tags: ['ongoing', 'romance'],
        accessibleChapterLabel: '12 chương',
        isPartialAccess: false,
      }),
      {
        kind: 'ongoing',
        label: 'Đang dịch',
        title: 'Trạng thái: Đang dịch',
      }
    );
  });

  it('hiển thị "Hoàn thành" khi gắn tag Complete (cho cả 1 chương và nhiều chương)', () => {
    assert.deepEqual(
      resolveThumbnailLeftBadge({
        tags: ['Complete'],
        accessibleChapterLabel: '1 chương',
        isPartialAccess: false,
      }),
      {
        kind: 'complete',
        label: 'Hoàn thành',
        title: 'Trạng thái: Hoàn thành',
      }
    );

    assert.deepEqual(
      resolveThumbnailLeftBadge({
        tags: ['complete'],
        accessibleChapterLabel: '24 chương',
      }),
      {
        kind: 'complete',
        label: 'Hoàn thành',
        title: 'Trạng thái: Hoàn thành',
      }
    );
  });

  it('bình thường không hiển thị badge trên ảnh bìa khi chưa gắn tag Ongoing / Complete', () => {
    assert.equal(
      resolveThumbnailLeftBadge({
        tags: ['romance'],
        accessibleChapterLabel: '1 chương',
        isPartialAccess: false,
      }),
      null
    );

    assert.equal(
      resolveThumbnailLeftBadge({
        tags: [],
        accessibleChapterLabel: '5 chương',
      }),
      null
    );

    assert.equal(resolveThumbnailLeftBadge({ tags: [] }), null);
  });

  it('giữ nguyên nhãn phạm vi chương khi khách chỉ được cấp quyền đọc từng chương (isPartialAccess)', () => {
    assert.deepEqual(
      resolveThumbnailLeftBadge({
        tags: ['ongoing'],
        accessibleChapterLabel: 'Chương 2',
        isPartialAccess: true,
      }),
      {
        kind: 'partial',
        label: 'Chương 2',
        title: 'Bạn được cấp quyền: Chương 2',
      }
    );
  });
});

describe('mergeStatusTags — luôn sẵn có tag ongoing và complete khi chọn tag', () => {
  it('bổ sung ongoing và complete mà không tạo trùng lặp', () => {
    assert.deepEqual(mergeStatusTags(['Action', 'Ongoing', '  romance ']), [
      'action',
      'ongoing',
      'romance',
      'complete',
    ]);
    assert.deepEqual(mergeStatusTags([]), ['ongoing', 'complete']);
  });
});
