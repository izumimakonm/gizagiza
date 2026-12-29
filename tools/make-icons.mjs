// アイコンの画像を作る。  node tools/make-icons.mjs
// ほかの道具を入れなくても動くように、形を計算で描いて PNG に書き出している。
// 絵がら：こい色の地に、白い丸（コイン）と「¥」。

import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(outDir, { recursive: true });

const BG = [0x1f, 0x29, 0x2e];
const FG = [0xf6, 0xf6, 0xf4];

// 0〜1 の座標で形を決める
const ring = { cx: 0.5, cy: 0.5, r: 0.3, w: 0.045 };
const strokeW = 0.042;
const segs = [
  [0.4, 0.365, 0.5, 0.505], // 左ななめ
  [0.6, 0.365, 0.5, 0.505], // 右ななめ
  [0.5, 0.505, 0.5, 0.655], // たて棒
  [0.425, 0.525, 0.575, 0.525], // よこ棒 上
  [0.425, 0.59, 0.575, 0.59], // よこ棒 下
];

function distSeg(px, py, [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** 形までの距離（中なら マイナス） */
function sdf(x, y) {
  let d = Math.abs(Math.hypot(x - ring.cx, y - ring.cy) - ring.r) - ring.w / 2;
  for (const s of segs) d = Math.min(d, distSeg(x, y, s) - strokeW / 2);
  return d;
}

function png(size) {
  const row = size * 4 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0; // フィルターなし
    for (let x = 0; x < size; x++) {
      const d = sdf((x + 0.5) / size, (y + 0.5) / size) * size;
      const a = Math.max(0, Math.min(1, 0.5 - d)); // ふちをなめらかに
      const o = y * row + 1 + x * 4;
      for (let c = 0; c < 3; c++) raw[o + c] = Math.round(BG[c] + (FG[c] - BG[c]) * a);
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
