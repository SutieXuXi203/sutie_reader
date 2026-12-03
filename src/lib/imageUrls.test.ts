import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeImages } from './imageUrls';
import { extractDriveImageId, getOptimizedImageUrl, protectedImageUrl } from './utils';

describe('normalizeImages', () => {
  it('loại bỏ v, thumb, type, pid, sig, exp, sub và scramble params khỏi URL nội bộ và worker', () => {
    const result = normalizeImages([
      '/api/image/DRIVEFILE0001.webp?v=2&thumb=1',
      '/api/image/DRIVEFILE0002?type=thumb&pid=64b7f0f2a1b2c3d4e5f60718&v=2',
      'https://w.example/image/DRIVEFILE0003?exp=1700000000&sub=user1&sig=abcd1234',
      '/api/image/DRIVEFILE0004.webp?v=2&scramble=1&seed=s&rows=4&cols=4',
      'https://w.example/image/DRIVEFILE0005?v=2&thumb=1&pid=abc',
    ]);

    assert.deepEqual(result, [
      '/api/image/DRIVEFILE0001.webp',
      '/api/image/DRIVEFILE0002',
      'https://w.example/image/DRIVEFILE0003',
      '/api/image/DRIVEFILE0004.webp',
      'https://w.example/image/DRIVEFILE0005',
    ]);
  });

  it('giữ nguyên bare Drive ID và tham số Google Drive uc?id=...&export=view', () => {
    const result = normalizeImages([
      'DRIVEFILE0001',
      '  DRIVEFILE0002  ',
      'https://drive.google.com/uc?id=DRIVEFILE0003&export=view',
      '/api/image/DRIVEFILE0004',
      '',
      null,
      123,
    ]);

    assert.deepEqual(result, [
      'DRIVEFILE0001',
      'DRIVEFILE0002',
      'https://drive.google.com/uc?id=DRIVEFILE0003&export=view',
      '/api/image/DRIVEFILE0004',
    ]);
  });

  it('giữ khả năng hiển thị thumbnail và ảnh đọc truyện từ URL sạch đã chuẩn hóa', () => {
    const [stored] = normalizeImages(['/api/image/DRIVEFILE0001?v=2&thumb=1&pid=post123']);
    assert.equal(stored, '/api/image/DRIVEFILE0001');
    assert.equal(extractDriveImageId(stored), 'DRIVEFILE0001');
    assert.equal(getOptimizedImageUrl(stored), '/api/image/DRIVEFILE0001?thumb=1');
    assert.equal(protectedImageUrl(stored, 'post123'), '/api/image/DRIVEFILE0001.webp?v=2&pid=post123');
  });
});
