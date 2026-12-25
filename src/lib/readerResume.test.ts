import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getChapterPageCount, resolveResumeTarget } from './readerResume';

const loaded = (n: number) => ({ images: Array.from({ length: n }, (_, i) => `img-${i}`), imagesLoaded: true });

describe('resolveResumeTarget', () => {
  it('trả về đúng chương và trang đã lưu', () => {
    assert.deepEqual(
      resolveResumeTarget({ chapterIndex: 1, currentPage: 25, totalPages: 40 }, [loaded(10), loaded(40)]),
      { chapterIndex: 1, page: 25 }
    );
  });

  it('trả về null khi không có bookmark hoặc chưa có chương', () => {
    assert.equal(resolveResumeTarget(null, [loaded(3)]), null);
    assert.equal(resolveResumeTarget(undefined, [loaded(3)]), null);
    assert.equal(resolveResumeTarget({ currentPage: 1, totalPages: 3 }, []), null);
  });

  it('không tiếp tục vào chương đang bị khóa', () => {
    assert.equal(
      resolveResumeTarget({ chapterIndex: 1, currentPage: 4, totalPages: 9 }, [loaded(9), { isLocked: true, images: [] }]),
      null
    );
  });

  it('kẹp chương và trang về giới hạn khi truyện bị rút ngắn', () => {
    assert.deepEqual(
      resolveResumeTarget({ chapterIndex: 9, currentPage: 99, totalPages: 120 }, [loaded(5), loaded(8)]),
      { chapterIndex: 1, page: 7 }
    );
    assert.deepEqual(
      resolveResumeTarget({ currentPage: -3, totalPages: 5 }, [loaded(5)]),
      { chapterIndex: 0, page: 0 }
    );
  });

  it('dùng imageCount khi ảnh của chương chưa được tải', () => {
    const pending = { images: [], imageCount: 30, imagesLoaded: false };
    assert.equal(getChapterPageCount(pending), 30);
    assert.deepEqual(resolveResumeTarget({ chapterIndex: 0, currentPage: 12, totalPages: 30 }, [pending]), {
      chapterIndex: 0,
      page: 12,
    });
  });
});
