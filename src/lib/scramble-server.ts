import sharp from 'sharp';
import { generateTilePermutation, DEFAULT_SCRAMBLE_ROWS, DEFAULT_SCRAMBLE_COLS } from './scramble';

export interface ScrambleOptions {
  seed: string;
  rows?: number;
  cols?: number;
  quality?: number;
}

const DEFAULT_SCRAMBLE_QUALITY = 90;

/**
 * In-memory raw pixel scrambler using Sharp (giải mã -> hoán đổi ô -> mã hóa WebP chất lượng cao).
 * Dùng WebP lossy (mặc định quality 90, effort 1) giúp giảm mạnh dung lượng truyền tải (~4x–6x) và CPU encode
 * so với lossless, đồng thời giữ cache RAM `scrambledImageCache` cho các lượt đọc lặp lại.
 */
export async function scrambleImageBuffer(
  inputBuffer: Buffer,
  options: ScrambleOptions
): Promise<Buffer> {
  const rows = Math.min(Math.max(options.rows || DEFAULT_SCRAMBLE_ROWS, 2), 16);
  const cols = Math.min(Math.max(options.cols || DEFAULT_SCRAMBLE_COLS, 2), 16);
  const totalTiles = rows * cols;
  const requestedQuality =
    typeof options.quality === 'number' && Number.isFinite(options.quality)
      ? Math.round(options.quality)
      : DEFAULT_SCRAMBLE_QUALITY;
  const quality = Math.min(Math.max(requestedQuality, 50), 95);

  const metadata = await sharp(inputBuffer).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('Invalid image: missing dimensions');
  }

  const tileW = Math.floor(metadata.width / cols);
  const tileH = Math.floor(metadata.height / rows);
  if (tileW < 1 || tileH < 1) {
    throw new Error('Invalid image: dimensions too small for scramble grid');
  }
  const cleanW = tileW * cols;
  const cleanH = tileH * rows;

  // Giữ 3 kênh sRGB cho ảnh không có alpha để tránh phình RAM/payload bởi kênh alpha dư thừa
  const extracted = sharp(inputBuffer)
    .extract({ left: 0, top: 0, width: cleanW, height: cleanH })
    .toColorspace('srgb');
  const { data: srcData, info } = await (metadata.hasAlpha
    ? extracted.ensureAlpha()
    : extracted.removeAlpha())
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const permutation = generateTilePermutation(totalTiles, options.seed);
  const dstData = Buffer.alloc(cleanW * cleanH * channels);

  // Copy each tile into its scrambled destination
  for (let scramIndex = 0; scramIndex < totalTiles; scramIndex++) {
    const origIndex = permutation[scramIndex];

    const origCol = origIndex % cols;
    const origRow = Math.floor(origIndex / cols);
    const srcX = origCol * tileW;
    const srcY = origRow * tileH;

    const scramCol = scramIndex % cols;
    const scramRow = Math.floor(scramIndex / cols);
    const dstX = scramCol * tileW;
    const dstY = scramRow * tileH;

    for (let row = 0; row < tileH; row++) {
      const srcOffset = ((srcY + row) * cleanW + srcX) * channels;
      const dstOffset = ((dstY + row) * cleanW + dstX) * channels;
      const length = tileW * channels;
      srcData.copy(dstData, dstOffset, srcOffset, srcOffset + length);
    }
  }

  return sharp(dstData, {
    raw: {
      width: cleanW,
      height: cleanH,
      channels,
    },
  })
    .webp({ quality, effort: 1 })
    .toBuffer();
}
