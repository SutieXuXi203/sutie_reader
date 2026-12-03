import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeGuestImage,
  authorizeReaderImage,
  authorizeThumbnailImage,
  locateImageInPost,
  type ImageOwnerPost,
} from './imageAccess';
import type { AuthUserContext } from './permissions';

const guest: AuthUserContext = { id: 'g1', email: 'guest@gmail.com', role: 'guest' };
const member: AuthUserContext = { id: 'u1', email: 'user@gmail.com', role: 'user' };
const admin: AuthUserContext = { id: 'a1', email: 'admin@gmail.com', role: 'admin' };
const url = (id: string) => `https://worker.example/image/${id}`;

const publicPost: ImageOwnerPost = {
  accessType: 'public',
  images: [url('PUBLICIMG0001')],
  chapters: [{ chapterNumber: 1, accessType: 'inherit', images: [url('PUBLICIMG0001'), url('PUBLICPAGE002')] }],
};

const restrictedPost: ImageOwnerPost = {
  accessType: 'restricted',
  sharedWith: [],
  images: [url('RESTRICTEDIMG1')],
  chapters: [{ chapterNumber: 1, accessType: 'inherit', images: [url('RESTRICTEDIMG1')] }],
};

const mixedPost: ImageOwnerPost = {
  accessType: 'restricted',
  sharedWith: [],
  chapters: [
    { chapterNumber: 1, accessType: 'public', images: [url('PREVIEWIMG001'), url('PREVIEWPAGE02')] },
    { chapterNumber: 2, accessType: 'inherit', images: [url('LOCKEDIMG0002')] },
  ],
};

describe('authorizeGuestImage — quyền xem ảnh của guest', () => {
  it('cho phép ảnh thuộc truyện công khai khi đọc thường (thumb: false)', () => {
    assert.equal(authorizeGuestImage(guest, publicPost, 'PUBLICIMG0001', { thumb: false }), true);
    assert.equal(authorizeGuestImage(guest, publicPost, 'PUBLICPAGE002', { thumb: false }), true);
  });

  it('từ chối ảnh thuộc truyện restricted (kể cả khi xin thumbnail)', () => {
    assert.equal(authorizeGuestImage(guest, restrictedPost, 'RESTRICTEDIMG1', { thumb: false }), false);
    assert.equal(authorizeGuestImage(guest, restrictedPost, 'RESTRICTEDIMG1', { thumb: true }), false);
  });

  it('IDOR: ảnh KHÔNG thuộc bài đã chọn bị từ chối (không thể dùng pid của bài công khai để đọc ảnh bài khác)', () => {
    assert.equal(authorizeGuestImage(guest, publicPost, 'RESTRICTEDIMG1', { thumb: false }), false);
    assert.equal(authorizeGuestImage(guest, publicPost, 'RESTRICTEDIMG1', { thumb: true }), false);
  });

  it('không tìm thấy bài chứa ảnh -> từ chối (fail-closed)', () => {
    assert.equal(authorizeGuestImage(guest, null, 'ANYIMAGE00001', { thumb: false }), false);
    assert.equal(authorizeGuestImage(guest, null, 'ANYIMAGE00001', { thumb: true }), false);
  });

  it('quyền kiểm theo TỪNG chương: chương preview công khai được, chương bị khóa thì không', () => {
    assert.equal(authorizeGuestImage(guest, mixedPost, 'PREVIEWIMG001', { thumb: false }), true);
    assert.equal(authorizeGuestImage(guest, mixedPost, 'LOCKEDIMG0002', { thumb: false }), false);
  });

  it('khách được chia sẻ riêng chương nào thì chỉ đọc được chương đó', () => {
    const shared: ImageOwnerPost = {
      ...mixedPost,
      chapters: [
        mixedPost.chapters![0],
        { ...mixedPost.chapters![1], sharedWith: [{ email: guest.email, role: 'viewer' }] },
      ],
    };
    assert.equal(authorizeGuestImage(guest, shared, 'LOCKEDIMG0002', { thumb: false }), true);
  });

  it('SEC-01: từ chối ?thumb=1 cho trang nội dung không phải ảnh bìa dù truyện/chương công khai', () => {
    assert.equal(authorizeGuestImage(guest, publicPost, 'PUBLICPAGE002', { thumb: true }), false);
    assert.equal(authorizeGuestImage(guest, mixedPost, 'PREVIEWPAGE02', { thumb: true }), false);
    // Ảnh bìa thật sự của chương công khai vẫn được phép
    assert.equal(authorizeGuestImage(guest, publicPost, 'PUBLICIMG0001', { thumb: true }), true);
    assert.equal(authorizeGuestImage(guest, mixedPost, 'PREVIEWIMG001', { thumb: true }), true);
  });

  it('SEC-01: từ chối ?thumb=1 cho ảnh bìa rơi về chapters[0].images[0] khi Chương 1 bị khóa (tránh lộ Chương 1)', () => {
    const lockedChapter1Cover: ImageOwnerPost = {
      accessType: 'restricted',
      sharedWith: [],
      chapters: [
        { chapterNumber: 1, accessType: 'inherit', images: [url('COVERIMG00001'), url('PAGE2IMG00001')] },
        { chapterNumber: 2, accessType: 'public', images: [url('FREEIMG000001')] },
      ],
    };
    // Chương 1 đang khóa với guest -> không được xem ảnh đầu chương 1 dưới dạng thumbnail
    assert.equal(authorizeGuestImage(guest, lockedChapter1Cover, 'COVERIMG00001', { thumb: true }), false);
    assert.equal(authorizeGuestImage(guest, lockedChapter1Cover, 'PAGE2IMG00001', { thumb: true }), false);

    // Kể cả khi post.images[0] là bản sao của chapters[0].images[0] và chương 1 bị đặt restricted riêng trên truyện public
    const publicWithLockedCh1: ImageOwnerPost = {
      accessType: 'public',
      images: [url('COVERIMG00001')],
      chapters: [
        { chapterNumber: 1, accessType: 'restricted', sharedWith: [], images: [url('COVERIMG00001'), url('PAGE2IMG00001')] },
        { chapterNumber: 2, accessType: 'public', images: [url('FREEIMG000001')] },
      ],
    };
    assert.equal(authorizeGuestImage(guest, publicWithLockedCh1, 'COVERIMG00001', { thumb: true }), false);

    // Ảnh bìa độc lập (không nằm trong chương nào) của truyện guest được xem -> vẫn cho phép thumbnail
    const standaloneCoverPost: ImageOwnerPost = {
      accessType: 'restricted',
      sharedWith: [],
      images: [url('STANDALONECOV1')],
      chapters: [
        { chapterNumber: 1, accessType: 'inherit', images: [url('CH1PAGE000001')] },
        { chapterNumber: 2, accessType: 'public', images: [url('FREEIMG000001')] },
      ],
    };
    assert.equal(authorizeGuestImage(guest, standaloneCoverPost, 'STANDALONECOV1', { thumb: true }), true);
  });
});

describe('authorizeThumbnailImage — chống vượt DRM qua ?thumb=1 cho cả role user', () => {
  it('user thường được xem thumbnail ảnh bìa hợp lệ nhưng bị chặn nếu xin ?thumb=1 cho trang bên trong chương', () => {
    assert.equal(authorizeThumbnailImage(member, publicPost, 'PUBLICIMG0001'), true);
    assert.equal(authorizeThumbnailImage(member, restrictedPost, 'RESTRICTEDIMG1'), true);

    // Trang thứ 2 trong chương KHÔNG phải ảnh bìa -> chặn ?thumb=1 với role user
    assert.equal(authorizeThumbnailImage(member, publicPost, 'PUBLICPAGE002'), false);
    assert.equal(authorizeThumbnailImage(member, mixedPost, 'PREVIEWPAGE02'), false);
    assert.equal(authorizeThumbnailImage(member, mixedPost, 'LOCKEDIMG0002'), false);
  });

  it('user thường cũng bị chặn thumbnail nếu ảnh bìa thuộc chương 1 bị đặt restricted riêng (trừ khi được share)', () => {
    const restrictedCh1Post: ImageOwnerPost = {
      accessType: 'public',
      images: [url('COVERIMG00001')],
      chapters: [{ chapterNumber: 1, accessType: 'restricted', sharedWith: [], images: [url('COVERIMG00001')] }],
    };
    assert.equal(authorizeThumbnailImage(member, restrictedCh1Post, 'COVERIMG00001'), false);

    const sharedCh1Post: ImageOwnerPost = {
      accessType: 'public',
      images: [url('COVERIMG00001')],
      chapters: [
        {
          chapterNumber: 1,
          accessType: 'restricted',
          sharedWith: [{ email: member.email, role: 'viewer' }],
          images: [url('COVERIMG00001')],
        },
      ],
    };
    assert.equal(authorizeThumbnailImage(member, sharedCh1Post, 'COVERIMG00001'), true);
  });

  it('admin được phép xem thumbnail mọi ảnh thuộc bài viết (phục vụ màn hình quản trị)', () => {
    assert.equal(authorizeThumbnailImage(admin, publicPost, 'PUBLICPAGE002'), true);
    assert.equal(authorizeThumbnailImage(admin, null, 'PUBLICPAGE002'), false);
  });
});

describe('authorizeReaderImage — kiểm soát quyền đọc ảnh đầy đủ cho cả role user', () => {
  it('user thường được đọc ảnh truyện restricted/inherit nhưng bị chặn ở chương đặt restricted riêng', () => {
    const postWithLockedChapter: ImageOwnerPost = {
      accessType: 'restricted',
      sharedWith: [],
      chapters: [
        { chapterNumber: 1, accessType: 'inherit', images: [url('USERINHERIT01')] },
        { chapterNumber: 2, accessType: 'restricted', sharedWith: [], images: [url('USERRESTRICT2')] },
        {
          chapterNumber: 3,
          accessType: 'restricted',
          sharedWith: [{ email: member.email, role: 'viewer' }],
          images: [url('USERSHARED003')],
        },
      ],
    };

    assert.equal(authorizeReaderImage(member, postWithLockedChapter, 'USERINHERIT01', { thumb: false }), true);
    assert.equal(authorizeReaderImage(member, postWithLockedChapter, 'USERRESTRICT2', { thumb: false }), false);
    assert.equal(authorizeReaderImage(member, postWithLockedChapter, 'USERSHARED003', { thumb: false }), true);
    // Ảnh lạ không thuộc bài viết -> từ chối
    assert.equal(authorizeReaderImage(member, postWithLockedChapter, 'ARBITRARYFILE', { thumb: false }), false);
    assert.equal(authorizeReaderImage(member, null, 'USERINHERIT01', { thumb: false }), false);
  });
});

describe('locateImageInPost', () => {
  it('so khớp chính xác theo file id, không so khớp chuỗi con', () => {
    assert.equal(locateImageInPost(publicPost, 'PUBLICIMG').found, false);
    assert.equal(locateImageInPost(publicPost, 'PUBLICIMG0001').found, true);
  });
});
