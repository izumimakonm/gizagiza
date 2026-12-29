// アイコンの画像を作る。  node tools/make-icons.mjs
// ほかの道具を入れなくても動くように、形を計算で描いて PNG に書き出している。
// 絵がら：うすむらさき・水色・ミントのグラデーションの地に、
//         ふちが ぎざぎざ の白いコインと「¥」、まわりに きらきら。（アプリの「ゆめかわ」の色）

import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(outDir, { recursive: true });

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (t) => Math.max(0, Math.min(1, t));
/** 3つの色を、0〜1 の位置でなめらかにつなぐ */
const grad3 = (stops, t) => (t < 0.5 ? mix(stops[0], stops[1], clamp01(t * 2)) : mix(stops[1], stops[2], clamp01((t - 0.5) * 2)));

const BG = ['#b9a6ff', '#9fc4ff', '#8fe2d2'].map(hex); // 地：左上 → 右下
const COIN = hex('#ffffff');
const RIM = hex('#d6cbfa');
const YEN = ['#8a5cf0', '#3f86e8', '#0e9a8c'].map(hex); // 「¥」：左 → 右
const SHADOW = hex('#5a4bc8');
const SPARK = hex('#ffffff');

// 0〜1 の座標で形を決める
const coin = { cx: 0.5, cy: 0.5, r: 0.312, teeth: 20, toothH: 0.022 }; // ふちの ぎざぎざ
const rim = { r: 0.25, w: 0.014 }; // コインの内がわの線
const strokeW = 0.046;
const shadow = { dy: 0.022, blur: 0.05, alpha: 0.3 }; // コインの下のかげ
// きらきら（4つのとがりがある星）：[まん中のx, まん中のy, 大きさ]
const sparks = [
  [0.815, 0.185, 0.078],
  [0.195, 0.79, 0.056],
  [0.885, 0.36, 0.03],
];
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

/** コインのふちまでの きょり（中はマイナス、外はプラス） */
function coinDist(dx, dy) {
  const edge = coin.r + coin.toothH * tri((Math.atan2(dy, dx) / (2 * Math.PI)) * coin.teeth);
  return Math.hypot(dx, dy) - edge;
}

/** きらきら の中かどうか */
const inSpark = (x, y) => sparks.some(([cx, cy, s]) => Math.abs((x - cx) / s) ** 0.6 + Math.abs((y - cy) / s) ** 0.6 <= 1);

/** その点の色 */
function colorAt(x, y) {
  const dx = x - coin.cx;
  const dy = y - coin.cy;
  if (coinDist(dx, dy) > 0) {
    // コインの外：グラデーションの地 ＋ コインのかげ ＋ きらきら
    if (inSpark(x, y)) return SPARK;
    const bg = grad3(BG, (x + y) / 2);
    const d = coinDist(dx, dy - shadow.dy);
    const a = d <= 0 ? shadow.alpha : shadow.alpha * clamp01(1 - d / shadow.blur) ** 2;
    return mix(bg, SHADOW, a);
  }
  if (Math.abs(Math.hypot(dx, dy) - rim.r) <= rim.w / 2) return RIM;
  if (yen.some((s) => distSeg(x, y, s) <= strokeW / 2)) return grad3(YEN, (x - 0.388) / (0.612 - 0.388));
  return COIN;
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
