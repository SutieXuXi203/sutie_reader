import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { scrambleImageBuffer } from './scramble-server';

describe('scrambleImageBuffer', () => {
  it('xáo trộn ảnh sRGB không alpha thành WebP lossy hợp lệ và giữ kích thước gọn', async () => {
    const w = 160;
    const h = 240;
    const raw = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        raw[i] = (x * 3) % 256;
        raw[i + 1] = (y * 2) % 256;
        raw[i + 2] = ((x + y) * 5) % 256;
      }
    }
    const input = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
      .webp({ quality: 85 })
      .toBuffer();

    const output = await scrambleImageBuffer(input, { seed: 'seed_srgb_1', quality: 90 });
    const meta = await sharp(output).metadata();

    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, w);
    assert.equal(meta.height, h);
    assert.equal(meta.hasAlpha, false);
    assert.ok(!output.equals(input));
  });

  it('xử lý an toàn ảnh có alpha (RGBA) và ảnh grayscale 1 kênh', async () => {
    const rgbaInput = await sharp({
      create: { width: 160, height: 160, channels: 4, background: { r: 255, g: 80, b: 20, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

    const rgbaOut = await scrambleImageBuffer(rgbaInput, { seed: 'seed_rgba_1', quality: 90 });
    const rgbaMeta = await sharp(rgbaOut).metadata();
    assert.equal(rgbaMeta.format, 'webp');
    assert.equal(rgbaMeta.hasAlpha, true);

    const grayInput = await sharp({
      create: { width: 160, height: 160, channels: 3, background: { r: 120, g: 120, b: 120 } },
    })
      .toColourspace('b-w')
      .png()
      .toBuffer();

    const grayOut = await scrambleImageBuffer(grayInput, { seed: 'seed_gray_1', quality: 90 });
    const grayMeta = await sharp(grayOut).metadata();
    assert.equal(grayMeta.format, 'webp');
    assert.equal(grayMeta.width, 160);
    assert.equal(grayMeta.height, 160);
  });

  it('từ chối ảnh quá nhỏ so với lưới xáo trộn thay vì ném lỗi nội bộ Sharp khó hiểu', async () => {
    const tiny = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    await assert.rejects(
      () => scrambleImageBuffer(tiny, { seed: 'tiny', rows: 8, cols: 8 }),
      /dimensions too small/i
    );
  });
});
