// アイコンの画像を作る。  node tools/make-icons.mjs
// ほかの道具を入れなくても動くように、形を計算で描いて PNG に書き出している。
// 絵がら：こい色の地に、ふちが ぎざぎざ の白いコインと「¥」。

import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(outDir, { recursive: true });

const BG = [0x1f, 0x29, 0x2e];
const FG = [0xf6, 0xf6, 0xf4];

// 0〜1 の座標で形を決める
const coin = { cx: 0.5, cy: 0.5, r: 0.312, teeth: 20, toothH: 0.022 }; // ふちの ぎざぎざ
const rim = { r: 0.25, w: 0.014 }; // コインの内がわの線
const strokeW = 0.046;
const yen = [
  [0.388, 0.343, 0.5, 0.499], // 左ななめ
  [0.612, 0.343, 0.5, 0.499], // 右ななめ
  [0.5, 0.499, 0.5, 0.667], // たて棒
  [0.416, 0.522, 0.584, 0.522], // よこ棒 上
  [0.416, 0.595, 0.584, 0.595], // よこ棒 下
];

/** -1〜1 を行き来する三角の波 */
const tri = (t) => 1 - 4 * Math.abs((((t % 1) + 1) % 1) - 0.5);

function distSeg(px, py, [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** その点の色 */
function colorAt(x, y) {
  const dx = x - coin.cx;
  const dy = y - coin.cy;
  const r = Math.hypot(dx, dy);
  const edge = coin.r + coin.toothH * tri((Math.atan2(dy, dx) / (2 * Math.PI)) * coin.teeth);
  if (r > edge) return BG;
  if (Math.abs(r - rim.r) <= rim.w / 2) return BG;
  if (yen.some((s) => distSeg(x, y, s) <= strokeW / 2)) return BG;
  return FG;
}

function png(size) {
  const SS = 4; // 1つの点を 4×4 に分けて色をならす（ふちをなめらかに）
  const row = size * 4 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0; // フィルターなし
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0];
      for (let j = 0; j < SS; j++) {
        for (let i = 0; i < SS; i++) {
          const c = colorAt((x + (i + 0.5) / SS) / size, (y + (j + 0.5) / SS) / size);
          acc[0] += c[0];
          acc[1] += c[1];
          acc[2] += c[2];
        }
      }
      const o = y * row + 1 + x * 4;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(acc[c] / (SS * SS));
      raw[o + 3] = 255;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8ビット
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

for (const size of [180, 192, 512]) {
  const file = join(outDir, `icon-${size}.png`);
  writeFileSync(file, png(size));
  console.log('作りました:', file);
}
