import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapAdminAggregatePosts, mapAdminTags } from './adminCatalog';

describe('adminCatalog — ánh xạ dữ liệu SSR cho trang quản trị', () => {
  it('chuyển đổi URL ảnh bìa sang /api/image (kèm pid), không bao giờ lộ host Worker', () => {
    const createdAt = new Date('2026-11-27T10:00:00.000Z');
    const posts = mapAdminAggregatePosts(
      [
        {
          _id: '64b7f0f2a1b2c3d4e5f60718',
          title: 'Truyện A',
          tags: ['ongoing'],
          author: 'Tác giả A',
          accessType: 'public',
          createdAt,
          coverImage: 'https://worker.example/image/DRIVECOVER0001?exp=123&sig=abc',
        },
        {
          _id: { toString: () => '64b7f0f2a1b2c3d4e5f60719' },
          title: 'Truyện B',
          images: ['https://worker.example/image/DRIVECOVER0002'],
        },
        {
          _id: '64b7f0f2a1b2c3d4e5f60720',
          title: 'Truyện C không ảnh',
        },
      ],
      'admin-user-1'
    );

    assert.equal(posts.length, 3);
    assert.ok(posts[0].images[0].startsWith('/api/image/DRIVECOVER0001'));
    assert.ok(posts[0].images[0].includes('pid=64b7f0f2a1b2c3d4e5f60718'));
    assert.ok(!posts[0].images[0].includes('worker.example'));
    assert.equal(posts[0].createdAt, '2026-11-27T10:00:00.000Z');
    assert.equal(posts[0].content, '');

    assert.ok(posts[1].images[0].startsWith('/api/image/DRIVECOVER0002'));
    assert.ok(posts[1].images[0].includes('pid=64b7f0f2a1b2c3d4e5f60719'));
    assert.equal(posts[1].author, 'Không rõ tác giả');
    assert.equal(posts[1].accessType, 'restricted');

    assert.deepEqual(posts[2].images, []);
  });

  it('lọc bỏ tag rỗng và chuẩn hóa _id thành chuỗi', () => {
    const tags = mapAdminTags([
      { _id: { toString: () => 't1' }, name: 'action' },
      { _id: 't2', name: '   ' },
      { _id: 't3', name: 'ongoing' },
    ]);

    assert.deepEqual(tags, [
      { _id: 't1', name: 'action' },
      { _id: 't3', name: 'ongoing' },
    ]);
  });
});
