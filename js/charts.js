// グラフ（貯金の増え方の折れ線）。
// 線は1本だけ。色は CSS の変数から取るので、明るい画面でも暗い画面でも同じコードで動く。

const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}

const round1 = (x) => (Math.round(x * 10) / 10).toLocaleString('ja-JP');

/** 目もり用の短い書き方：12,000 → 1.2万 */
export function compactYen(n) {
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e8) return sign + round1(a / 1e8) + '億';
  if (a >= 1e4) return sign + round1(a / 1e4) + '万';
  return sign + a.toLocaleString('ja-JP');
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

// 画面のほかの場所をさわったら、出ている吹き出しを消す
let current = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => {
    if (current && !current.root.contains(e.target)) current.hide();
  });
}

/**
 * 折れ線グラフを作る。
 * points: [{ label: 'よこ軸の文字', tip: '吹き出しの文字', value: 数字 }]
 */
export function lineChart(points, { formatValue, ariaLabel }) {
  const root = document.createElement('div');
  root.className = 'chart';

  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  const tipValue = document.createElement('strong');
  const tipLabel = document.createElement('span');
  tip.append(tipValue, tipLabel);

  let svg = null;
  let geom = null;
  let active = -1;
  let lastWidth = 0;

  function draw() {
    const W = Math.max(240, Math.round(root.clientWidth || 320));
    if (W === lastWidth && svg) return;
    lastWidth = W;
    const H = 200;
    const m = { t: 28, r: 18, b: 28, l: 48 };

    const vals = points.map((p) => p.value);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    // 0 から始めても動きが見えるときは 0 から。そうでなければ、動きが見える範囲にしぼる
    const fromZero = lo >= 0 && lo <= hi * 0.5;
    if (fromZero) lo = 0;
    if (hi === lo) {
      const padv = Math.max(1000, Math.abs(hi) * 0.1);
      hi += padv;
      lo = lo >= 0 ? Math.max(0, lo - padv) : lo - padv;
    }
    const step = niceStep((hi - lo) / 3);
    const y0 = Math.floor(lo / step) * step;
    const y1 = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = y0; v <= y1 + step * 1e-6; v += step) ticks.push(Math.round(v));

    const plotW = W - m.l - m.r;
    let plotH = H - m.t - m.b;
    const px = (i) => m.l + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1));
    const py = (v) => m.t + ((y1 - v) / (y1 - y0)) * plotH;

    // 最後の値の数字は、下がっているときは点の下に書く。
    // 点がいちばん下にあって書く場所がないときは、グラフを少し上につめて場所を作る
    const lastI = points.length - 1;
    const last = points[lastI];
    const falling = lastI > 0 && points[lastI - 1].value > last.value;
    const END_BELOW = 22;
    if (falling && py(last.value) + END_BELOW > m.t + plotH - 2) plotH -= END_BELOW + 2;
    const bottom = m.t + plotH;
    geom = { W, H, px, py, m };

    const s = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      width: W,
      height: H,
      role: 'img',
      'aria-label': ariaLabel,
      tabindex: 0,
      class: 'chart-svg',
    });

    // 目もり線と数字（たて軸は1種類の書き方にそろえる）
    const compact = Math.max(Math.abs(y0), Math.abs(y1)) >= 10000;
    for (const v of ticks) {
      const y = Math.round(py(v)) + 0.5;
      s.append(el('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: v === 0 ? 'chart-axis' : 'chart-grid' }));
      s.append(
        el('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end', class: 'chart-tick' }, compact ? compactYen(v) : v.toLocaleString('ja-JP')),
      );
    }

    // よこ軸の文字（多いときは間引く。いちばん右は必ず出す）
    const maxLabels = Math.max(2, Math.floor(plotW / 46));
    const every = Math.ceil(points.length / maxLabels);
    points.forEach((p, i) => {
      if ((points.length - 1 - i) % every !== 0) return;
      s.append(el('text', { x: px(i), y: H - 8, 'text-anchor': 'middle', class: 'chart-tick' }, p.label));
    });

    const d = points.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.value).toFixed(1)}`).join('');
    if (fromZero && points.length > 1) {
      const base = py(0).toFixed(1);
      s.append(el('path', { d: `${d}L${px(points.length - 1).toFixed(1)},${base}L${px(0).toFixed(1)},${base}Z`, class: 'chart-area' }));
    }
    s.append(el('path', { d, class: 'chart-line' }));

    // 点：少ないときは全部、多いときは最後だけ
    points.forEach((p, i) => {
      if (points.length > 12 && i !== lastI) return;
      s.append(el('circle', { cx: px(i), cy: py(p.value), r: i === lastI ? 4.5 : 4, class: 'chart-dot' }));
    });

    // 最後の値だけ、数字を直接書く
    s.append(
      el(
        'text',
        { x: px(lastI) + 4, y: py(last.value) + (falling ? END_BELOW : -12), 'text-anchor': 'end', class: 'chart-end' },
        formatValue(last.value),
      ),
    );

    // さわったときの線と点
    const cross = el('line', { y1: m.t, y2: bottom, class: 'chart-cross', visibility: 'hidden' });
    const hot = el('circle', { r: 6, class: 'chart-hot', visibility: 'hidden' });
    s.append(cross, hot);
    geom.cross = cross;
    geom.hot = hot;

    const nearest = (clientX) => {
      const r = s.getBoundingClientRect();
      const x = ((clientX - r.left) * W) / r.width;
      let best = 0;
      let bd = Infinity;
      points.forEach((_, i) => {
        const dist = Math.abs(px(i) - x);
        if (dist < bd) {
          bd = dist;
          best = i;
        }
      });
      return best;
    };
    s.addEventListener('pointermove', (e) => show(nearest(e.clientX)));
    s.addEventListener('pointerdown', (e) => show(nearest(e.clientX)));
    s.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') hide();
    });
    s.addEventListener('focus', () => {
      if (active < 0) show(lastI);
    });
    s.addEventListener('blur', hide);
    s.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') show(Math.max(0, (active < 0 ? lastI : active) - 1));
      else if (e.key === 'ArrowRight') show(Math.min(lastI, (active < 0 ? lastI : active) + 1));
      else if (e.key === 'Escape') hide();
      else return;
      e.preventDefault();
    });

    root.replaceChildren(s, tip);
    svg = s;
    if (active >= 0) show(active);
  }

  function show(i) {
    if (!geom) return;
    active = i;
    current = { root, hide };
    const p = points[i];
    const x = geom.px(i);
    const y = geom.py(p.value);
    geom.cross.setAttribute('x1', x);
    geom.cross.setAttribute('x2', x);
    geom.cross.setAttribute('visibility', 'visible');
    geom.hot.setAttribute('cx', x);
    geom.hot.setAttribute('cy', y);
    geom.hot.setAttribute('visibility', 'visible');
    tipValue.textContent = formatValue(p.value);
    tipLabel.textContent = p.tip || p.label;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const left = Math.min(Math.max(0, x - tw / 2), geom.W - tw);
    const top = y - th - 14 >= 0 ? y - th - 14 : y + 14;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function hide() {
    active = -1;
    tip.hidden = true;
    if (geom) {
      geom.cross.setAttribute('visibility', 'hidden');
      geom.hot.setAttribute('visibility', 'hidden');
    }
    if (current && current.root === root) current = null;
  }

  if (typeof ResizeObserver !== 'undefined') {
    let seen = false;
    const ro = new ResizeObserver(() => {
      if (root.isConnected) {
        seen = true;
        draw();
      } else if (seen) {
        ro.disconnect(); // 画面から外されたら見張りをやめる
      }
    });
    ro.observe(root);
  } else {
    requestAnimationFrame(draw);
  }

  return root;
}
