// ぎざぎざ：画面の部分。
// 計算は logic.js、保存は store.js、グラフは charts.js にある。

import { today, parts, toYmd, addDays, addMonths, diffDays, dow, lastDay, fmtMD, fmtLong, WEEK } from './dates.js';
import { holidayName } from './holidays.js';
import * as L from './logic.js';
import * as S from './store.js';
import { lineChart } from './charts.js';

const APP_NAME = 'ぎざぎざ';
const VERSION = '1.0.0';

const TABS = [
  { id: 'home', label: 'ホーム', icon: 'home' },
  { id: 'calendar', label: 'カレンダー', icon: 'calendar' },
  { id: 'records', label: '記録', icon: 'bars' },
  { id: 'savings', label: '貯金', icon: 'coin' },
  { id: 'memo', label: 'メモ', icon: 'memo' },
];

let state = null; // 保存するデータ
let stats = []; // 期間ごとの集計（描くたびに作り直す）
const view = { tab: 'home', calMonth: null, calDay: null, recIdx: null, recFilter: 'all', recCat: null };

// ---------- 小さな道具 ----------

const $ = (sel) => document.querySelector(sel);
const SVGNS = 'http://www.w3.org/2000/svg';
const ATTRS = new Set(['role', 'for', 'inputmode', 'enterkeyhint', 'autocomplete', 'maxlength']);

/** 要素を作る。文字は必ずテキストとして入れる（HTML としては入れない） */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k.startsWith('aria-') || k.startsWith('data-') || ATTRS.has(k)) el.setAttribute(k, v);
      else el[k] = v;
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false || c === '') continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  home: '<path d="M4 11 12 4.5 20 11"/><path d="M6 9.8V19h12V9.8"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  bars: '<path d="M6.5 19v-8M12 19V5M17.5 19v-6"/><path d="M3.5 19.5h17"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M9 8l3 4.2L15 8M9 12.2h6M9 14.8h6M12 12.2V17"/>',
  memo: '<path d="M6 3.5h8.5L18 7v13.5H6z"/><path d="M9 11h6M9 14.5h6M9 18h3"/>',
  settings:
    '<path d="M4 7h8M16 7h4M4 12h3M11 12h9M4 17h9M17 17h3"/><circle cx="14" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M6.5 14.5h4"/>',
  cash: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
  income: '<path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>',
  right: '<path d="M9.5 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10 10.5v5.5M14 10.5v5.5"/>',
};

function icon(name, size = 22) {
  const el = document.createElementNS(SVGNS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('width', size);
  el.setAttribute('height', size);
  el.setAttribute('fill', 'none');
  el.setAttribute('stroke', 'currentColor');
  el.setAttribute('stroke-width', '1.7');
  el.setAttribute('stroke-linecap', 'round');
  el.setAttribute('stroke-linejoin', 'round');
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('icon');
  el.innerHTML = ICONS[name] || ''; // ここに入るのは上の決まった絵だけ
  return el;
}

const yen = (n) => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n)).toLocaleString('ja-JP');
const signedYen = (n) => (n > 0 ? '+' : '') + yen(n);

/** 入力された文字から金額を取り出す（全角の数字もOK） */
function parseAmount(str) {
  const digits = String(str).normalize('NFKC').replace(/[^\d]/g, '');
  return digits ? Math.min(parseInt(digits, 10), 999999999) : 0;
}

const catName = (id) => (state.categories.find((c) => c.id === id) || {}).name || '分類なし';
const periodLabel = (s, withDow = true) => `${fmtMD(s.start, withDow)}〜${fmtMD(addDays(s.endEx, -1), withDow)}`;

let fid = 0;
const newId = () => 'f' + ++fid;

function field(label, control, hint) {
  if (!control.id) control.id = newId();
  return h('div', { class: 'field' }, h('label', { class: 'field-label', htmlFor: control.id }, label), control, hint && h('p', { class: 'hint' }, hint));
}

/** ラベルつきのまとまり（ボタンの集まりなど、1つの入力らんではないもの） */
function group(label, control, hint) {
  return h('div', { class: 'field' }, h('div', { class: 'field-label' }, label), control, hint && h('p', { class: 'hint' }, hint));
}

/** 金額の入力らん。数字だけ受けつけて、3けたごとにカンマを入れる */
function amountField(label, value, { hint, big } = {}) {
  const input = h('input', {
    class: 'amount-input',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'off',
    enterkeyhint: 'done',
    placeholder: '0',
    id: newId(),
  });
  if (value) input.value = value.toLocaleString('ja-JP');
  const fmt = () => {
    const n = parseAmount(input.value);
    const v = n ? n.toLocaleString('ja-JP') : '';
    if (input.value !== v) input.value = v;
  };
  input.addEventListener('input', (e) => {
    if (!e.isComposing) fmt();
  });
  input.addEventListener('compositionend', fmt);
  input.addEventListener('blur', fmt);
  const el = h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', htmlFor: input.id }, label),
    h('div', { class: 'amount-wrap' + (big ? ' big' : '') }, h('span', { class: 'amount-yen', 'aria-hidden': 'true' }, '¥'), input),
    hint && h('p', { class: 'hint' }, hint),
  );
  return {
    el,
    input,
    get value() {
      return parseAmount(input.value);
    },
    get empty() {
      return parseAmount(input.value) === 0;
    },
  };
}

/** えらぶボタンのならび（1つだけ選べる） */
function segmented(options, value, onChange, label) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  const btns = options.map((o) =>
    h(
      'button',
      {
        type: 'button',
        class: 'seg-btn',
        role: 'radio',
        'aria-checked': String(o.value === value),
        'data-value': o.value,
        onClick: () => {
          btns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === String(o.value))));
          onChange(o.value);
        },
      },
      o.swatch && h('span', { class: 'swatch m-' + o.swatch }),
      o.icon && icon(o.icon, 18),
      o.label,
    ),
  );
  wrap.append(...btns);
  return wrap;
}

function selectEl(options, value, onChange) {
  const sel = h('select', { class: 'input select', onChange: () => onChange(sel.value) });
  for (const o of options) sel.append(h('option', { value: String(o.value), selected: String(o.value) === String(value) }, o.label));
  return sel;
}

let toastTimer;
function toast(msg, bad) {
  let t = $('#toast');
  if (!t) {
    t = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.toggle('bad', !!bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), bad ? 6000 : 2200);
}

// ---------- 下から出るシート ----------

function openSheet(title, build, { onClose } = {}) {
  const prevFocus = document.activeElement;
  const backdrop = h('div', { class: 'backdrop' });
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const wrap = h('div', { class: 'sheet-wrap' }, backdrop, panel);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    if (!document.querySelector('.sheet-wrap')) document.documentElement.classList.remove('sheet-open');
    if (onClose) onClose();
    if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && wrap === $('#layer').lastElementChild) close();
  };
  wrap._close = close;
  panel.append(
    h(
      'div',
      { class: 'sheet-head' },
      h('h2', { class: 'sheet-title' }, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '閉じる', onClick: close }, icon('close')),
    ),
    h('div', { class: 'sheet-body' }, build(close)),
  );
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.documentElement.classList.add('sheet-open');
  $('#layer').append(wrap);
  return { close, panel };
}

function closeAllSheets() {
  document.querySelectorAll('.sheet-wrap').forEach((w) => w._close && w._close());
}

/** 「はい／やめる」をたずねる */
function confirmSheet(message, okLabel = 'はい', danger = false) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet(
      '確認',
      (close) =>
        h(
          'div',
          { class: 'form' },
          h('p', { class: 'lead' }, message),
          h(
            'button',
            {
              class: 'btn ' + (danger ? 'danger' : 'primary'),
              type: 'button',
              onClick: () => {
                answered = true;
                close();
                resolve(true);
              },
            },
            okLabel,
          ),
          h('button', { class: 'btn secondary', type: 'button', onClick: close }, 'やめる'),
        ),
      {
        onClose: () => {
          if (!answered) resolve(false);
        },
      },
    );
  });
}

// ---------- 保存して描き直す ----------

function commit(fn) {
  if (fn) fn(state);
  if (!S.save(state)) toast('保存できませんでした。スマホの空き容量を確かめてください。', true);
  render();
}

function render() {
  stats = L.buildStats(state);
  if (view.recIdx == null || view.recIdx >= stats.length) view.recIdx = stats.length - 1;
  renderHeader();
  renderNav();
  $('#main').replaceChildren(VIEWS[view.tab]());
  renderFab();
}

function renderHeader() {
  const cur = stats[stats.length - 1];
  $('#header').replaceChildren(
    h('div', { class: 'header-title' }, h('span', { class: 'app-name' }, APP_NAME), h('span', { class: 'header-period' }, periodLabel(cur))),
    h('button', { class: 'ghost-btn', type: 'button', onClick: () => openSettings() }, icon('settings', 20), '設定'),
  );
}

function renderNav() {
  $('#nav').replaceChildren(
    h(
      'div',
      { class: 'nav-inner' },
      TABS.map((t) =>
        h('a', { class: 'nav-btn', href: '#' + t.id, 'aria-current': view.tab === t.id ? 'page' : null }, icon(t.icon, 24), h('span', null, t.label)),
      ),
    ),
  );
}

function renderFab() {
  let fab = $('#fab');
  if (!fab) {
    fab = h(
      'button',
      {
        id: 'fab',
        class: 'fab',
        type: 'button',
        onClick: () => openEntry(null, view.tab === 'calendar' && view.calDay ? { date: view.calDay } : {}),
      },
      icon('plus', 22),
      '入力',
    );
    document.body.append(fab);
  }
  fab.hidden = !['home', 'calendar', 'records'].includes(view.tab);
}

const tabFromHash = () => {
  const id = location.hash.slice(1);
  return TABS.some((t) => t.id === id) ? id : 'home';
};

function go(tab) {
  if (tabFromHash() === tab) {
    view.tab = tab;
    render();
    window.scrollTo(0, 0);
  } else {
    location.hash = tab;
  }
}

// ---------- 部品 ----------

const cardTitle = (text, side) => h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, text), side);

/** 現金とカードの内わけ（細い帯 ＋ それぞれの金額） */
function cashCardBlock(s) {
  const total = s.cash + s.card;
  const bar = h('div', { class: 'segbar', role: 'img', 'aria-label': `現金 ${yen(s.cash)}、カード ${yen(s.card)}` });
  if (s.cash > 0) bar.append(h('span', { class: 'seg m-cash', style: `flex-grow:${s.cash}` }));
  if (s.card > 0) bar.append(h('span', { class: 'seg m-card', style: `flex-grow:${s.card}` }));
  const row = (cls, name, amount) =>
    h(
      'div',
      { class: 'kv' },
      h('span', { class: 'kv-key' }, h('span', { class: 'swatch m-' + cls }), icon(cls, 18), name),
      h('span', { class: 'kv-val' }, total > 0 && h('span', { class: 'kv-share' }, Math.round((amount / total) * 100) + '%'), yen(amount)),
    );
  return h('div', { class: 'cashcard' }, bar, row('cash', '現金', s.cash), row('card', 'カード', s.card));
}

/** 記録の1行 */
function entryRow(e, showDate) {
  const income = e.type === 'income';
  const cat = catName(e.categoryId);
  const kind = income ? 'income' : e.method === 'card' ? 'card' : 'cash';
  const sub = [showDate && fmtMD(e.date), income ? '入ってきたお金' : kind === 'card' ? 'カード' : '現金', !income && e.memo && cat].filter(Boolean).join('・');
  return h(
    'button',
    { class: 'entry', type: 'button', onClick: () => openEntry(e) },
    h('span', { class: 'entry-mark m-' + kind }, icon(kind, 18)),
    h('span', { class: 'entry-main' }, h('span', { class: 'entry-title' }, income ? e.memo || '臨時の収入' : e.memo || cat), h('span', { class: 'entry-sub' }, sub)),
    h('span', { class: 'entry-amount' }, (income ? '+' : '') + yen(e.amount)),
  );
}

// ---------- ホーム ----------

function viewHome() {
  const t = today();
  const cur = stats[stats.length - 1];
  const out = h('div', { class: 'stack' });
  const noSalary = cur.salary == null;
  const daysLeft = Math.max(1, diffDays(t, cur.endEx));

  if (noSalary) {
    out.append(
      h(
        'section',
        { class: 'card notice' },
        h('p', { class: 'notice-text' }, `${fmtMD(cur.start)} からの給料（手取り）がまだ入っていません。入れると「残りのお金」が出ます。`),
        h('button', { class: 'btn primary', type: 'button', onClick: () => openSalary(cur.period) }, '給料を入力する'),
      ),
    );
  }

  // 残りのお金
  const neg = !noSalary && cur.remaining < 0;
  const usedRatio = cur.base > 0 ? Math.min(1, cur.expense / cur.base) : cur.expense > 0 ? 1 : 0;
  out.append(
    h(
      'section',
      { class: 'card hero' },
      h('div', { class: 'label' }, '残りのお金'),
      h('div', { class: 'hero-value' + (neg ? ' neg' : '') + (noSalary ? ' blank' : '') }, noSalary ? '—' : yen(cur.remaining)),
      neg && h('div', { class: 'status-neg' }, '使いすぎています'),
      !noSalary &&
        h(
          'div',
          {
            class: 'meter' + (neg ? ' over' : ''),
            role: 'img',
            'aria-label': `はじめの金額のうち ${Math.round(usedRatio * 100)}% を使いました`,
          },
          h('span', { class: 'meter-fill', style: `width:${(usedRatio * 100).toFixed(1)}%` }),
        ),
      h(
        'div',
        { class: 'hero-sub' },
        h('span', null, '使った ', h('b', null, yen(cur.expense))),
        h('span', null, 'はじめ ', h('b', null, noSalary ? '—' : yen(cur.base))),
      ),
    ),
  );

  // 1日あたり
  out.append(
    h(
      'section',
      { class: 'card tile' },
      h('div', { class: 'label' }, '1日あたり使える額'),
      h('div', { class: 'tile-value' + (noSalary ? ' blank' : '') }, noSalary ? '—' : yen(Math.max(0, Math.floor(cur.remaining / daysLeft)))),
      h('div', { class: 'caption' }, `次の給料日 ${fmtMD(cur.endEx)} まで、あと${daysLeft}日`),
    ),
  );

  // 現金とカード
  out.append(h('section', { class: 'card' }, cardTitle('現金とカード', h('span', { class: 'caption' }, 'この期間に使った分')), cashCardBlock(cur)));

  // 最近の記録
  const recent = cur.entries.slice(0, 5);
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('最近の記録'),
      recent.length
        ? h('div', { class: 'list' }, recent.map((e) => entryRow(e, true)))
        : h('p', { class: 'empty' }, 'まだ記録がありません。右下の「入力」から、使ったお金を入れてみましょう。'),
      cur.entries.length > 5 &&
        h(
          'button',
          {
            class: 'btn text',
            type: 'button',
            onClick: () => {
              view.recIdx = stats.length - 1;
              view.recFilter = 'all';
              view.recCat = null;
              go('records');
            },
          },
          'すべて見る',
        ),
    ),
  );

  // バックアップのおすすめ
  const since = Date.now() - (state.settings.lastBackupAt || state.settings.createdAt || Date.now());
  if (state.entries.length >= 20 && since > 30 * 86400000) {
    out.append(
      h(
        'section',
        { class: 'card notice' },
        h('p', { class: 'notice-text' }, 'データはこのスマホの中だけにあります。1か月以上バックアップしていないので、書き出しておくと安心です。'),
        h('button', { class: 'btn secondary', type: 'button', onClick: () => openSettings('backup') }, 'バックアップする'),
      ),
    );
  }
  return out;
}

// ---------- カレンダー ----------

function viewCalendar() {
  const t = today();
  if (!view.calMonth) {
    const p = parts(t);
    view.calMonth = { y: p.y, m: p.m };
    view.calDay = t;
  }
  const { y, m } = view.calMonth;
  const prefix = toYmd(y, m, 1).slice(0, 8);

  const totals = new Map();
  for (const e of state.entries) {
    if (e.type !== 'income' && e.date.startsWith(prefix)) totals.set(e.date, (totals.get(e.date) || 0) + e.amount);
  }
  const paydays = new Set(stats.map((s) => s.start));
  paydays.add(stats[stats.length - 1].endEx);

  const move = (n) => {
    view.calMonth = addMonths(y, m, n);
    const first = toYmd(view.calMonth.y, view.calMonth.m, 1);
    view.calDay = t.startsWith(first.slice(0, 8)) ? t : first;
    render();
  };

  const head = h(
    'div',
    { class: 'cal-head' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': '前の月', onClick: () => move(-1) }, icon('left')),
    h('h2', { class: 'cal-title' }, `${y}年${m}月`),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': '次の月', onClick: () => move(1) }, icon('right')),
  );

  const grid = h('div', { class: 'cal-grid' });
  WEEK.forEach((w, i) => grid.append(h('div', { class: 'cal-dow' + (i === 0 ? ' sun' : '') }, w)));
  for (let i = 0; i < dow(toYmd(y, m, 1)); i++) grid.append(h('div', { class: 'day blank' }));
  const cells = new Map();
  for (let d = 1; d <= lastDay(y, m); d++) {
    const date = toYmd(y, m, d);
    const hol = holidayName(date);
    const total = totals.get(date) || 0;
    const memo = !!state.dayMemos[date];
    const cls = ['day', date === t && 'today', date === view.calDay && 'selected', (dow(date) === 0 || hol) && 'sun', memo && 'has-memo'].filter(Boolean).join(' ');
    const label = [fmtLong(date), hol, paydays.has(date) && '給料日', total && `使った ${total.toLocaleString('ja-JP')}円`, memo && 'メモあり'].filter(Boolean).join('、');
    const cell = h(
      'button',
      {
        class: cls,
        type: 'button',
        'aria-label': label,
        'aria-pressed': String(date === view.calDay),
        onClick: () => {
          view.calDay = date;
          render();
        },
      },
      h('span', { class: 'num' }, d),
      h('span', { class: 'amt' }, total ? (total >= 100000 ? (Math.round(total / 1000) / 10).toLocaleString('ja-JP') + '万' : total.toLocaleString('ja-JP')) : ''),
      h('span', { class: 'memo-dot' }),
      paydays.has(date) && h('span', { class: 'pay' }, '給'),
    );
    cells.set(date, cell);
    grid.append(cell);
  }

  const out = h('div', { class: 'stack' }, h('section', { class: 'card' }, head, grid, h('p', { class: 'caption cal-legend' }, h('span', { class: 'pay inline' }, '給'), ' 給料日　', h('span', { class: 'memo-dot inline' }), ' メモあり')));

  // えらんだ日
  const day = view.calDay;
  if (day && day.startsWith(prefix)) {
    const list = state.entries.filter((e) => e.date === day).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const hol = holidayName(day);
    const ta = h('textarea', { class: 'input', rows: 2, placeholder: '例：飲み会、病院、家賃の日', value: state.dayMemos[day] || '', maxLength: 500 });
    let timer;
    ta.addEventListener('input', () => {
      const v = ta.value;
      if (v.trim()) state.dayMemos[day] = v;
      else delete state.dayMemos[day];
      const cell = cells.get(day);
      if (cell) cell.classList.toggle('has-memo', !!v.trim());
      clearTimeout(timer);
      timer = setTimeout(() => S.save(state), 300);
    });
    ta.addEventListener('blur', () => {
      clearTimeout(timer);
      S.save(state);
    });
    out.append(
      h(
        'section',
        { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, fmtLong(day)), h('span', { class: 'tags' }, hol && h('span', { class: 'tag' }, hol), paydays.has(day) && h('span', { class: 'tag strong' }, '給料日'))),
        field('この日のメモ', ta),
        list.length ? h('div', { class: 'list' }, list.map((e) => entryRow(e, false))) : h('p', { class: 'empty' }, 'この日の記録はありません。'),
        h('button', { class: 'btn secondary', type: 'button', onClick: () => openEntry(null, { date: day }) }, 'この日の分を入力する'),
      ),
    );
  }
  return out;
}

// ---------- 記録 ----------

function viewRecords() {
  const i = view.recIdx;
  const s = stats[i];
  const isCurrent = i === stats.length - 1;
  const out = h('div', { class: 'stack' });

  const movePeriod = (n) => {
    view.recIdx = Math.min(stats.length - 1, Math.max(0, i + n));
    view.recCat = null;
    render();
  };
  out.append(
    h(
      'div',
      { class: 'switcher' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '前の期間', disabled: i === 0, onClick: () => movePeriod(-1) }, icon('left')),
      h('div', { class: 'switcher-label' }, h('strong', null, periodLabel(s)), h('span', { class: 'caption' }, isCurrent ? '今の期間' : '終わった期間')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '次の期間', disabled: isCurrent, onClick: () => movePeriod(1) }, icon('right')),
    ),
  );

  // まとめ
  const kv = (k, v, cls) => h('div', { class: 'kv' + (cls ? ' ' + cls : '') }, h('span', { class: 'kv-key' }, k), h('span', { class: 'kv-val' }, v));
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('この期間のまとめ'),
      kv('給料（手取り）', s.salary == null ? h('button', { class: 'link', type: 'button', onClick: () => openSalary(s.period) }, '入力する') : yen(s.salary)),
      s.income > 0 && kv('入ってきたお金', '+' + yen(s.income)),
      kv('使った', s.expense ? '−' + yen(s.expense) : yen(0)),
      kv('残り', yen(s.remaining), 'total' + (s.remaining < 0 ? ' neg' : '')),
      s.closed && h('p', { class: 'caption' }, s.remaining >= 0 ? 'この残りは、次の給料日に貯金に入りました。' : 'マイナスの分は、次の給料日に貯金から引きました。'),
      h('button', { class: 'btn text', type: 'button', onClick: () => openPeriod(i) }, '給料や始まりの日を直す'),
    ),
  );

  // 現金とカード
  out.append(h('section', { class: 'card' }, cardTitle('現金とカード'), cashCardBlock(s)));
  if (isCurrent) out.append(cardDebitBlock());

  // 分類ごと
  const cats = [...s.byCat.entries()].map(([id, amount]) => ({ id, name: catName(id), amount })).sort((a, b) => b.amount - a.amount);
  if (cats.length) {
    const max = cats[0].amount;
    out.append(
      h(
        'section',
        { class: 'card' },
        cardTitle('分類ごと', h('span', { class: 'caption' }, 'タップでしぼりこみ')),
        h(
          'div',
          { class: 'catbars' },
          cats.map((c) =>
            h(
              'button',
              {
                class: 'catbar' + (view.recCat === c.id ? ' selected' : ''),
                type: 'button',
                'aria-pressed': String(view.recCat === c.id),
                onClick: () => {
                  view.recCat = view.recCat === c.id ? null : c.id;
                  render();
                },
              },
              h('span', { class: 'catbar-head' }, h('span', { class: 'catbar-name' }, c.name), h('span', { class: 'catbar-share' }, Math.round((c.amount / s.expense) * 100) + '%'), h('span', { class: 'catbar-val' }, yen(c.amount))),
              h('span', { class: 'catbar-track' }, h('span', { class: 'catbar-fill', style: `width:${Math.max(1.5, (c.amount / max) * 100).toFixed(1)}%` })),
            ),
          ),
        ),
      ),
    );
  }

  // 一覧
  let list = s.entries;
  if (view.recFilter === 'cash') list = list.filter((e) => e.type !== 'income' && e.method !== 'card');
  if (view.recFilter === 'card') list = list.filter((e) => e.type !== 'income' && e.method === 'card');
  if (view.recCat != null) list = list.filter((e) => e.type !== 'income' && (e.categoryId || '') === view.recCat);

  const filter = segmented(
    [
      { value: 'all', label: 'すべて' },
      { value: 'cash', label: '現金', swatch: 'cash' },
      { value: 'card', label: 'カード', swatch: 'card' },
    ],
    view.recFilter,
    (v) => {
      view.recFilter = v;
      render();
    },
    '払い方でしぼりこむ',
  );

  const groups = [];
  for (const e of list) {
    const g = groups[groups.length - 1];
    if (g && g.date === e.date) g.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  const body = groups.length
    ? groups.map((g) => {
        const sum = g.items.reduce((a, e) => a + (e.type === 'income' ? 0 : e.amount), 0);
        return h('div', { class: 'day-group' }, h('div', { class: 'day-group-head' }, h('span', null, fmtMD(g.date)), h('span', null, sum ? yen(sum) : '')), h('div', { class: 'list' }, g.items.map((e) => entryRow(e, false))));
      })
    : h('p', { class: 'empty' }, s.entries.length ? 'この条件に合う記録はありません。' : 'この期間の記録はまだありません。');

  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('記録の一覧', h('span', { class: 'caption' }, `${list.length}件`)),
      filter,
      view.recCat != null &&
        h(
          'button',
          {
            class: 'chip removable',
            type: 'button',
            onClick: () => {
              view.recCat = null;
              render();
            },
          },
          `分類：${catName(view.recCat)}`,
          icon('close', 14),
        ),
      body,
    ),
  );
  return out;
}

/** カードの引き落としの予定 */
function cardDebitBlock() {
  const card = state.settings.card;
  if (!card) {
    return h(
      'section',
      { class: 'card' },
      cardTitle('カードの引き落とし'),
      h('p', { class: 'caption' }, 'カードの締め日と引き落とし日を設定すると、次に口座から引き落とされる金額がここに出ます。'),
      h('button', { class: 'btn secondary', type: 'button', onClick: () => openSettings('card') }, 'カードを設定する'),
    );
  }
  const cycles = L.cardCycles(card, today(), state.entries);
  return h(
    'section',
    { class: 'card' },
    cardTitle('カードの引き落とし'),
    cycles.map((c, i) =>
      h(
        'div',
        { class: 'debit' },
        h('div', { class: 'kv' + (i === 0 ? ' total' : '') }, h('span', { class: 'kv-key' }, i === 0 ? '次の引き落とし ' : 'その次 ', fmtMD(c.pay)), h('span', { class: 'kv-val' }, yen(c.amount))),
        h('p', { class: 'caption' }, `${fmtMD(c.from, false)}〜${fmtMD(c.to, false)} に使った分`, c.fixed ? '（確定）' : '（まだ増えるかもしれません）'),
      ),
    ),
    h('p', { class: 'caption note' }, 'カードで使った分は、使った日に「残りのお金」からもう引いてあります。ここは、口座から実際に引き落とされる予定です。'),
  );
}

// ---------- 貯金 ----------

function viewSavings() {
  const sv = L.savings(state, stats);
  const cur = stats[stats.length - 1];
  const out = h('div', { class: 'stack' });

  let outlook = null;
  if (cur.salary != null) {
    outlook =
      cur.remaining >= 0
        ? `今の残り ${yen(cur.remaining)} は、次の給料日（${fmtMD(cur.endEx)}）に貯金に入ります。`
        : `今のままだと、次の給料日（${fmtMD(cur.endEx)}）に ${yen(-cur.remaining)} が貯金から引かれます。`;
  }
  out.append(
    h(
      'section',
      { class: 'card hero' },
      h('div', { class: 'label' }, '貯金の合計'),
      h('div', { class: 'hero-value' + (sv.total < 0 ? ' neg' : '') }, yen(sv.total)),
      outlook && h('p', { class: 'caption' }, outlook),
    ),
  );

  // グラフ
  const pts = sv.points.map((p) =>
    p.kind === 'start'
      ? { label: 'はじめ', tip: 'はじめの貯金', value: p.value }
      : p.kind === 'now'
        ? { label: '今', tip: '今の貯金', value: p.value }
        : { label: `${parts(p.date).m}月`, tip: `${fmtMD(p.date)} の給料日`, value: p.value },
  );
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('貯金の増え方'),
      pts.length >= 2
        ? lineChart(pts, { formatValue: yen, ariaLabel: `貯金の増え方のグラフ。はじめ ${yen(pts[0].value)}、今 ${yen(sv.total)}。` })
        : h('p', { class: 'empty' }, `次の給料日（${fmtMD(cur.endEx)}）が来ると、この期間の残りが貯金に入り、ここにグラフが出ます。`),
    ),
  );

  // これまでの動き（グラフと同じ内容を、表としても読める）
  const rows = sv.rows
    .slice()
    .reverse()
    .map((r) => {
      const isAdj = r.kind === 'adjust';
      const title = isAdj ? r.adjust.memo || (r.amount >= 0 ? '貯金に足した' : '貯金から出した') : `${periodLabel(r.stat, false)} の残り`;
      const inner = [
        h('span', { class: 'entry-main' }, h('span', { class: 'entry-title' }, title), h('span', { class: 'entry-sub' }, fmtMD(r.date), isAdj ? '・出し入れ' : '・給料日')),
        h('span', { class: 'entry-side' }, h('span', { class: 'entry-amount' }, signedYen(r.amount)), h('span', { class: 'entry-sub' }, `合計 ${yen(r.total)}`)),
      ];
      return isAdj ? h('button', { class: 'entry', type: 'button', onClick: () => openAdjust(r.adjust) }, inner) : h('div', { class: 'entry static' }, inner);
    });
  rows.push(
    h(
      'div',
      { class: 'entry static' },
      h('span', { class: 'entry-main' }, h('span', { class: 'entry-title' }, 'はじめの貯金'), h('span', { class: 'entry-sub' }, 'このアプリを使い始めたとき')),
      h('span', { class: 'entry-side' }, h('span', { class: 'entry-amount' }, yen(sv.start))),
    ),
  );
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('これまでの動き'),
      h('div', { class: 'list' }, rows),
      h('button', { class: 'btn secondary', type: 'button', onClick: () => openAdjust(null) }, '貯金を足す・出す'),
      h('p', { class: 'caption note' }, '貯金を使ったときや、別に貯金したときに記録します。「残りのお金」は変わりません。'),
    ),
  );
  return out;
}

// ---------- メモ ----------

const noteTitle = (body) => (body.split('\n').find((l) => l.trim()) || '').trim() || '（何も書いていないメモ）';

function viewMemo() {
  const out = h('div', { class: 'stack' });
  const notes = state.notes.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('メモ帳'),
      notes.length
        ? h(
            'div',
            { class: 'list' },
            notes.map((n) => {
              const lines = n.body.split('\n').filter((l) => l.trim());
              const d = new Date(n.updatedAt || Date.now());
              return h(
                'button',
                { class: 'entry', type: 'button', onClick: () => openNote(n) },
                h('span', { class: 'entry-main' }, h('span', { class: 'entry-title' }, noteTitle(n.body)), h('span', { class: 'entry-sub' }, [`${d.getMonth() + 1}/${d.getDate()}`, lines[1]].filter(Boolean).join('　'))),
                icon('right', 18),
              );
            }),
          )
        : h('p', { class: 'empty' }, '買う物リストや覚え書きなど、好きなことを書けます。'),
      h('button', { class: 'btn secondary', type: 'button', onClick: () => openNote(null) }, icon('plus', 18), '新しいメモ'),
    ),
  );

  const days = Object.keys(state.dayMemos)
    .filter((d) => state.dayMemos[d] && state.dayMemos[d].trim())
    .sort()
    .reverse()
    .slice(0, 60);
  out.append(
    h(
      'section',
      { class: 'card' },
      cardTitle('日付ごとのメモ'),
      days.length
        ? h(
            'div',
            { class: 'list' },
            days.map((d) =>
              h(
                'button',
                {
                  class: 'entry',
                  type: 'button',
                  onClick: () => {
                    const p = parts(d);
                    view.calMonth = { y: p.y, m: p.m };
                    view.calDay = d;
                    go('calendar');
                  },
                },
                h('span', { class: 'entry-main' }, h('span', { class: 'entry-title' }, state.dayMemos[d].split('\n')[0]), h('span', { class: 'entry-sub' }, `${parts(d).y}年 ${fmtLong(d)}`)),
                icon('right', 18),
              ),
            ),
          )
        : h('p', { class: 'empty' }, 'カレンダーで日をえらぶと、その日のメモを書けます。'),
    ),
  );
  return out;
}

function openNote(note) {
  const isNew = !note;
  const n = note || { id: S.uid(), body: '', updatedAt: Date.now() };
  let timer;
  const persist = () => {
    const i = state.notes.findIndex((x) => x.id === n.id);
    if (n.body.trim()) {
      if (i < 0) state.notes.push(n);
    } else if (i >= 0) {
      state.notes.splice(i, 1);
    }
    S.save(state);
  };
  let ta;
  openSheet(
    isNew ? '新しいメモ' : 'メモ',
    (close) => {
      ta = h('textarea', { class: 'input note-area', rows: 10, value: n.body, placeholder: 'ここに書きます。1行目がタイトルになります。', 'aria-label': 'メモの内容' });
      ta.addEventListener('input', () => {
        n.body = ta.value;
        n.updatedAt = Date.now();
        clearTimeout(timer);
        timer = setTimeout(persist, 400);
      });
      return h(
        'div',
        { class: 'form' },
        ta,
        h('p', { class: 'hint' }, '書いた内容は自動で保存されます。'),
        h('button', { class: 'btn primary', type: 'button', onClick: close }, '閉じる'),
        !isNew &&
          h(
            'button',
            {
              class: 'btn text danger-text',
              type: 'button',
              onClick: async () => {
                if (!(await confirmSheet('このメモを消しますか？', '消す', true))) return;
                n.body = '';
                close();
                toast('メモを消しました');
              },
            },
            icon('trash', 18),
            'このメモを消す',
          ),
      );
    },
    {
      onClose: () => {
        clearTimeout(timer);
        persist();
        render();
      },
    },
  );
  // 新しいメモは、すぐ書けるように入力らんを選んでおく（タップの中で呼ぶとキーボードが出る）
  if (isNew && ta) ta.focus({ preventScroll: true });
}

// ---------- 入力（使った・入ってきた） ----------

function openEntry(existing, preset = {}) {
  const isEdit = !!existing;
  const firstStart = state.periods[0].start;
  const lastCat = state.categories.some((c) => c.id === state.settings.lastCategory) ? state.settings.lastCategory : null;
  const d = existing
    ? { ...existing }
    : {
        type: 'expense',
        amount: 0,
        method: state.settings.lastMethod === 'card' ? 'card' : 'cash',
        categoryId: lastCat || (state.categories[0] ? state.categories[0].id : null),
        date: preset.date || today(),
        memo: '',
      };
  if (!d.method) d.method = 'cash';
  let focusEl = null;

  openSheet(isEdit ? '記録を直す' : '入力する', (close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const amt = amountField('金額', d.amount, { big: true });

    const methodSeg = segmented(
      [
        { value: 'cash', label: '現金', icon: 'cash', swatch: 'cash' },
        { value: 'card', label: 'カード', icon: 'card', swatch: 'card' },
      ],
      d.method,
      (v) => (d.method = v),
      '払い方',
    );

    // 分類
    const catBox = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': '分類' });
    const addChip = h('button', { type: 'button', class: 'chip add', onClick: () => startAddCat() }, icon('plus', 14), '追加');
    const drawCats = () => {
      catBox.replaceChildren(
        ...state.categories.map((c) =>
          h(
            'button',
            {
              type: 'button',
              class: 'chip',
              role: 'radio',
              'aria-checked': String(c.id === d.categoryId),
              onClick: () => {
                d.categoryId = c.id;
                drawCats();
              },
            },
            c.name,
          ),
        ),
        addChip,
      );
    };
    function startAddCat() {
      const inp = h('input', { type: 'text', class: 'input', placeholder: '新しい分類の名前', maxLength: 20, 'aria-label': '新しい分類の名前' });
      const add = () => {
        const name = inp.value.trim();
        row.remove();
        addChip.hidden = false;
        if (!name) return;
        const c = { id: 'c-' + S.uid(), name };
        state.categories.push(c);
        S.save(state);
        d.categoryId = c.id;
        drawCats();
      };
      const row = h('div', { class: 'inline-add' }, inp, h('button', { type: 'button', class: 'btn small', onClick: add }, '追加'));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          add();
        }
      });
      addChip.hidden = true;
      catBox.after(row);
      inp.focus();
    }
    drawCats();

    const date = h('input', { type: 'date', class: 'input', value: d.date, min: firstStart });
    const memo = h('input', { type: 'text', class: 'input', value: d.memo || '', maxLength: 100, enterkeyhint: 'done' });
    const expenseOnly = h('div', { class: 'form-part' }, group('払い方', methodSeg), group('分類', catBox));
    const incomeHint = h('p', { class: 'hint' }, 'ボーナスなど、給料とは別に入ってきたお金です。「残りのお金」に足されます。');
    const sync = () => {
      expenseOnly.hidden = d.type === 'income';
      incomeHint.hidden = d.type !== 'income';
      memo.placeholder = d.type === 'income' ? '例：ボーナス、おこづかい' : '例：スーパー、ランチ';
    };
    const typeSeg = segmented(
      [
        { value: 'expense', label: '使った' },
        { value: 'income', label: '入ってきた' },
      ],
      d.type,
      (v) => {
        d.type = v;
        sync();
      },
      '記録の種類',
    );
    sync();

    const submit = () => {
      const amount = amt.value;
      if (!amount) {
        err.textContent = '金額を入れてください。';
        amt.input.focus();
        return;
      }
      if (!date.value) {
        err.textContent = '日付をえらんでください。';
        return;
      }
      if (date.value < firstStart) {
        err.textContent = `日付は ${fmtMD(firstStart)} 以降にしてください（このアプリの最初の給料日です）。`;
        return;
      }
      const rec = { id: isEdit ? existing.id : S.uid(), type: d.type, date: date.value, amount, memo: memo.value.trim(), createdAt: isEdit ? existing.createdAt || Date.now() : Date.now() };
      if (d.type === 'expense') {
        rec.method = d.method;
        rec.categoryId = d.categoryId;
      }
      commit((st) => {
        const i = isEdit ? st.entries.findIndex((e) => e.id === existing.id) : -1;
        if (i >= 0) st.entries[i] = rec;
        else st.entries.push(rec);
        if (d.type === 'expense') {
          st.settings.lastMethod = d.method;
          st.settings.lastCategory = d.categoryId;
        }
      });
      close();
      toast(isEdit ? '直しました' : '記録しました');
    };

    const form = h(
      'form',
      {
        class: 'form',
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          submit();
        },
      },
      typeSeg,
      amt.el,
      incomeHint,
      expenseOnly,
      field('日付', date),
      field('メモ（書かなくてもOK）', memo),
      err,
      h('button', { class: 'btn primary', type: 'submit' }, isEdit ? '保存する' : '記録する'),
      isEdit &&
        h(
          'button',
          {
            class: 'btn text danger-text',
            type: 'button',
            onClick: async () => {
              if (!(await confirmSheet('この記録を消しますか？', '消す', true))) return;
              commit((st) => (st.entries = st.entries.filter((e) => e.id !== existing.id)));
              close();
              toast('記録を消しました');
            },
          },
          icon('trash', 18),
          'この記録を消す',
        ),
    );
    if (!isEdit) focusEl = amt.input;
    return form;
  });
  // タップした流れの中でフォーカスを当てる（iPhone で数字キーボードをすぐ出すため）
  if (focusEl) focusEl.focus({ preventScroll: true });
}

// ---------- 給料・期間 ----------

function openSalary(p, isNew) {
  const i = state.periods.indexOf(p);
  const prev = i > 0 ? stats[i - 1] : null;
  openSheet(isNew ? '新しい期間が始まりました' : '給料を入力する', (close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const amt = amountField('今回の給料（手取り）', p.salary, { big: true, hint: '口座に入った金額を、そのまま入れます。' });
    const lead = [];
    if (isNew) {
      lead.push(`${fmtLong(p.start)} から新しい期間です。`);
      if (prev && prev.salary != null) {
        lead.push(prev.remaining >= 0 ? `前の期間の残り ${yen(prev.remaining)} は貯金に入りました。` : `前の期間は ${yen(-prev.remaining)} の使いすぎだったので、その分を貯金から引きました。`);
      }
    } else {
      lead.push(`${fmtLong(p.start)} からの期間の給料です。`);
    }
    return h(
      'form',
      {
        class: 'form',
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          if (amt.empty) {
            err.textContent = '金額を入れてください。';
            amt.input.focus();
            return;
          }
          commit(() => (p.salary = amt.value));
          close();
          toast('給料を入れました');
        },
      },
      h('p', { class: 'lead' }, lead.join('')),
      amt.el,
      err,
      h('button', { class: 'btn primary', type: 'submit' }, '保存する'),
      h('button', { class: 'btn secondary', type: 'button', onClick: close }, 'あとで入力する'),
    );
  });
}

function openPeriod(i) {
  const s = stats[i];
  const p = s.period;
  const isLast = i === stats.length - 1;
  const prevStart = i > 0 ? stats[i - 1].start : null;
  const t = today();
  openSheet('この期間を直す', (close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const date = h('input', { type: 'date', class: 'input', value: p.start, max: addDays(s.endEx, -1) });
    if (prevStart) date.min = addDays(prevStart, 1);
    const amt = amountField('この期間の給料（手取り）', p.salary);

    const form = h(
      'form',
      {
        class: 'form',
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          const v = date.value;
          if (!v || (prevStart && v <= prevStart) || v >= s.endEx) {
            err.textContent = '始まりの日は、前の期間より後で、次の期間より前の日にしてください。';
            return;
          }
          commit(() => {
            p.start = v;
            p.salary = amt.empty ? null : amt.value;
          });
          close();
          toast('直しました');
        },
      },
      field('始まりの日（給料日）', date, '給料がいつもとちがう日に入ったときに直します。'),
      amt.el,
      err,
      h('button', { class: 'btn primary', type: 'submit' }, '保存する'),
    );

    // 給料が数日早く入ったとき用。次の給料日の10日前から出す
    if (isLast && t > p.start && t < s.endEx && diffDays(t, s.endEx) <= 10) {
      form.append(
        h(
          'div',
          { class: 'form-extra' },
          h('p', { class: 'hint' }, `次の給料日の予定は ${fmtMD(s.endEx)} です。それより早く給料が入ったときは、今日から新しい期間を始められます。`),
          h(
            'button',
            {
              class: 'btn secondary',
              type: 'button',
              onClick: async () => {
                if (!(await confirmSheet(`今日（${fmtMD(t)}）から新しい期間を始めますか？ 今の期間の残りは貯金に入ります。`, '始める'))) return;
                const next = L.expectedNext(state);
                const np = { id: S.uid(), key: next.key, start: t, salary: null, manual: true };
                commit((st) => st.periods.push(np));
                close();
                openSalary(np, true);
              },
            },
            '今日から新しい期間を始める',
          ),
        ),
      );
    }
    if (isLast && i > 0 && p.manual) {
      form.append(
        h(
          'button',
          {
            class: 'btn text danger-text',
            type: 'button',
            onClick: async () => {
              if (!(await confirmSheet('この期間をやめて、前の期間につなげますか？ 記録は消えません。', 'つなげる', true))) return;
              commit((st) => st.periods.splice(i, 1));
              close();
            },
          },
          'この期間をやめて、前の期間につなげる',
        ),
      );
    }
    return form;
  });
}

// ---------- 貯金の出し入れ ----------

function openAdjust(existing) {
  const isEdit = !!existing;
  let sign = existing && existing.amount < 0 ? -1 : 1;
  openSheet(isEdit ? '貯金の出し入れを直す' : '貯金を足す・出す', (close) => {
    const err = h('p', { class: 'error', role: 'alert' });
    const seg = segmented(
      [
        { value: 1, label: '貯金に足す' },
        { value: -1, label: '貯金から出す' },
      ],
      sign,
      (v) => (sign = Number(v)),
      '足すか出すか',
    );
    const amt = amountField('金額', existing ? Math.abs(existing.amount) : 0, { big: true });
    const date = h('input', { type: 'date', class: 'input', value: existing ? existing.date : today() });
    const memo = h('input', { type: 'text', class: 'input', value: existing ? existing.memo || '' : '', maxLength: 100, placeholder: '例：旅行、定期預金' });
    return h(
      'form',
      {
        class: 'form',
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          if (amt.empty) {
            err.textContent = '金額を入れてください。';
            amt.input.focus();
            return;
          }
          if (!date.value) {
            err.textContent = '日付をえらんでください。';
            return;
          }
          const rec = { id: isEdit ? existing.id : S.uid(), date: date.value, amount: sign * amt.value, memo: memo.value.trim() };
          commit((st) => {
            const i = isEdit ? st.adjusts.findIndex((a) => a.id === existing.id) : -1;
            if (i >= 0) st.adjusts[i] = rec;
            else st.adjusts.push(rec);
          });
          close();
          toast(isEdit ? '直しました' : '記録しました');
        },
      },
      seg,
      amt.el,
      field('日付', date),
      field('メモ（書かなくてもOK）', memo),
      err,
      h('button', { class: 'btn primary', type: 'submit' }, isEdit ? '保存する' : '記録する'),
      isEdit &&
        h(
          'button',
          {
            class: 'btn text danger-text',
            type: 'button',
            onClick: async () => {
              if (!(await confirmSheet('この出し入れの記録を消しますか？', '消す', true))) return;
              commit((st) => (st.adjusts = st.adjusts.filter((a) => a.id !== existing.id)));
              close();
            },
          },
          icon('trash', 18),
          'この記録を消す',
        ),
    );
  });
}

// ---------- 設定 ----------

const dayOptions = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => ({ value: from + k, label: `${from + k}日` }));

function openSettings(focus) {
  openSheet('設定', (close) => {
    const sections = {};
    const sec = (id, title, ...kids) => (sections[id] = h('section', { class: 'set-section', id: 'set-' + id }, h('h3', { class: 'set-title' }, title), kids));

    // 給料日
    const payHint = h('p', { class: 'hint' });
    const drawPayHint = () => (payHint.textContent = `次の給料日の予定：${fmtLong(L.expectedNext(state).start)}。変えた内容は、次の期間から使われます。`);
    const paySel = selectEl(dayOptions(1, 31), state.settings.payDay, (v) => {
      commit((st) => (st.settings.payDay = Number(v)));
      drawPayHint();
    });
    const shiftBox = h('input', {
      type: 'checkbox',
      id: newId(),
      checked: state.settings.shift === 'before',
      onChange: () => {
        commit((st) => (st.settings.shift = shiftBox.checked ? 'before' : 'none'));
        drawPayHint();
      },
    });
    drawPayHint();
    sec('pay', '給料日', field('毎月の給料日', paySel), h('label', { class: 'check', htmlFor: shiftBox.id }, shiftBox, h('span', null, '土日・祝日のときは、前の平日にする')), payHint);

    // カード
    const card = state.settings.card;
    const draft = { closeDay: card ? card.closeDay : '', payDay: card ? card.payDay : 27, payOffset: card ? card.payOffset : 1 };
    const saveCard = () => {
      commit((st) => (st.settings.card = draft.closeDay === '' ? null : { closeDay: Number(draft.closeDay), payDay: Number(draft.payDay), payOffset: Number(draft.payOffset) }));
      paySel2.disabled = offSel.disabled = draft.closeDay === '';
    };
    const closeSel = selectEl([{ value: '', label: '設定しない' }, ...dayOptions(1, 30), { value: 0, label: '月末' }], draft.closeDay, (v) => {
      draft.closeDay = v;
      saveCard();
    });
    const paySel2 = selectEl(dayOptions(1, 31), draft.payDay, (v) => {
      draft.payDay = v;
      saveCard();
    });
    const offSel = selectEl(
      [
        { value: 1, label: '翌月' },
        { value: 2, label: '翌々月' },
      ],
      draft.payOffset,
      (v) => {
        draft.payOffset = v;
        saveCard();
      },
    );
    paySel2.disabled = offSel.disabled = draft.closeDay === '';
    sec(
      'card',
      'クレジットカード',
      field('締め日', closeSel),
      h('div', { class: 'row2' }, field('引き落としの月', offSel), field('引き落とし日', paySel2)),
      h('p', { class: 'hint' }, '例：「月末締め・翌月27日払い」なら、締め日＝月末、翌月、27日。引き落とし日が土日・祝日のときは、次の平日として出します。カード会社の案内で確かめてください。'),
    );

    // 分類
    const catList = h('div', { class: 'cat-edit' });
    const drawCats = () => {
      catList.replaceChildren(
        ...state.categories.map((c) => {
          const inp = h('input', {
            type: 'text',
            class: 'input',
            value: c.name,
            maxLength: 20,
            'aria-label': '分類の名前',
            onChange: () => {
              const name = inp.value.trim();
              if (!name) {
                inp.value = c.name;
                return;
              }
              commit(() => (c.name = name));
            },
          });
          return h(
            'div',
            { class: 'cat-row' },
            inp,
            h(
              'button',
              {
                class: 'icon-btn',
                type: 'button',
                'aria-label': `「${c.name}」を消す`,
                onClick: async () => {
                  const used = state.entries.filter((e) => e.categoryId === c.id).length;
                  const msg = used ? `「${c.name}」を消しますか？ この分類の記録 ${used}件は「分類なし」になります（記録は消えません）。` : `「${c.name}」を消しますか？`;
                  if (!(await confirmSheet(msg, '消す', true))) return;
                  commit((st) => (st.categories = st.categories.filter((x) => x.id !== c.id)));
                  drawCats();
                },
              },
              icon('trash', 20),
            ),
          );
        }),
      );
    };
    drawCats();
    const newCat = h('input', { type: 'text', class: 'input', placeholder: '新しい分類の名前', maxLength: 20, 'aria-label': '新しい分類の名前' });
    const addCat = () => {
      const name = newCat.value.trim();
      if (!name) return;
      commit((st) => st.categories.push({ id: 'c-' + S.uid(), name }));
      newCat.value = '';
      drawCats();
    };
    newCat.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCat();
      }
    });
    sec('cats', '分類', catList, h('div', { class: 'inline-add' }, newCat, h('button', { class: 'btn small', type: 'button', onClick: addCat }, '追加')));

    // 貯金
    const sav = amountField('使い始めたときの貯金', state.settings.savingsStart, { hint: 'このアプリを使い始めたときに、もう持っていた貯金の金額です。' });
    sav.input.addEventListener('change', () => commit((st) => (st.settings.savingsStart = sav.value)));
    sec('savings', '貯金', sav.el);

    // バックアップ
    const last = state.settings.lastBackupAt;
    const lastText = h('p', { class: 'hint' }, last ? `最後のバックアップ：${new Date(last).toLocaleDateString('ja-JP')}` : 'まだバックアップしていません。');
    const fileInput = h('input', {
      type: 'file',
      accept: '.json,.txt,application/json,text/plain',
      class: 'visually-hidden',
      tabIndex: -1,
      'aria-hidden': 'true',
      id: newId(),
      onChange: async () => {
        const f = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (f) restoreFrom(await f.text());
      },
    });
    sec(
      'backup',
      'バックアップ',
      h('p', { class: 'hint' }, 'データはこのスマホの中だけにあり、どこにも送られません。機種変更の前や、月に1回くらい、バックアップを書き出しておくと安心です。'),
      lastText,
      h(
        'button',
        {
          class: 'btn secondary',
          type: 'button',
          onClick: async () => {
            if (await exportBackup()) lastText.textContent = `最後のバックアップ：${new Date().toLocaleDateString('ja-JP')}`;
          },
        },
        'バックアップを書き出す',
      ),
      fileInput,
      h('button', { class: 'btn secondary', type: 'button', onClick: () => fileInput.click() }, 'バックアップから戻す'),
    );

    // このアプリ
    sec(
      'about',
      'このアプリについて',
      h('p', { class: 'hint' }, `${APP_NAME}　バージョン ${VERSION}`),
      h(
        'button',
        {
          class: 'btn text danger-text',
          type: 'button',
          onClick: async () => {
            if (!(await confirmSheet('このスマホに入っているデータをすべて消します。元にもどせません。本当に消しますか？', 'すべて消す', true))) return;
            S.clearAll();
            location.hash = '';
            location.reload();
          },
        },
        'データをすべて消す',
      ),
    );

    const body = h('div', { class: 'settings' }, Object.values(sections), h('button', { class: 'btn primary', type: 'button', onClick: close }, '閉じる'));
    if (focus && sections[focus]) requestAnimationFrame(() => sections[focus].scrollIntoView({ block: 'start' }));
    return body;
  });
}

/** バックアップを書き出す。できたら true */
async function exportBackup() {
  const text = S.exportText(state);
  const name = `gizagiza-backup-${today()}.json`;
  const done = () => {
    state.settings.lastBackupAt = Date.now();
    S.save(state);
    toast('バックアップを書き出しました');
    return true;
  };
  try {
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: `${APP_NAME}のバックアップ` });
      return done();
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false; // 自分でやめた
  }
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return done();
  } catch {
    toast('バックアップを書き出せませんでした。', true);
    return false;
  }
}

async function restoreFrom(text) {
  const data = S.importText(text);
  if (!data || !data.periods.length) {
    toast('このファイルは、ぎざぎざのバックアップではないようです。', true);
    return;
  }
  const msg = `バックアップの内容（記録 ${data.entries.length}件）に入れかえます。今このスマホにあるデータは消えます。よいですか？`;
  if (state && state.periods.length && !(await confirmSheet(msg, '入れかえる', true))) return;
  state = data;
  S.save(state);
  closeAllSheets();
  start();
  toast('バックアップから戻しました');
}

// ---------- はじめの設定 ----------

function showOnboarding() {
  document.body.classList.add('onboarding');
  const draft = S.defaultState();
  const t = today();

  const periodHint = h('p', { class: 'hint strong-hint' });
  const drawHint = () => {
    const key = L.currentKey(t, draft.settings);
    const start = L.payDate(key, draft.settings);
    const end = addDays(L.payDate(L.nextKey(key), draft.settings), -1);
    periodHint.textContent = `今の期間は ${fmtMD(start)} から ${fmtMD(end)} までです。`;
  };
  const paySel = selectEl(dayOptions(1, 31), draft.settings.payDay, (v) => {
    draft.settings.payDay = Number(v);
    drawHint();
  });
  const shiftBox = h('input', {
    type: 'checkbox',
    id: newId(),
    checked: true,
    onChange: () => {
      draft.settings.shift = shiftBox.checked ? 'before' : 'none';
      drawHint();
    },
  });
  drawHint();
  const salary = amountField('今回の給料（手取り）', 0, { big: true, hint: 'あとからでも入れられます。' });
  const sav = amountField('今ある貯金', 0, { hint: 'なければ、空のままでOKです。' });

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const fileInput = h('input', {
    type: 'file',
    accept: '.json,.txt,application/json,text/plain',
    class: 'visually-hidden',
    tabIndex: -1,
    'aria-hidden': 'true',
    id: newId(),
    onChange: async () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (f) restoreFrom(await f.text());
    },
  });

  $('#main').replaceChildren(
    h(
      'div',
      { class: 'onboard stack' },
      h('div', { class: 'onboard-head' }, h('h1', { class: 'onboard-title' }, APP_NAME), h('p', { class: 'lead' }, '給料日からスタートして、使った分を引いていく、かんたんなお金のメモです。')),
      isIOS &&
        !standalone &&
        h(
          'section',
          { class: 'card notice' },
          h('p', { class: 'notice-text' }, h('b', null, '先にホーム画面に追加してください。'), ' Safari のメニューにある「共有」（四角から矢印が出ているマーク）→「ホーム画面に追加」→「ウェブアプリとして開く」をオンにして「追加」。そのあと、ホーム画面のアイコンから開いて、ここから先の設定をします。'),
          h('p', { class: 'caption' }, 'Safari のまま入れたデータは、ホーム画面のアプリには引きつがれないことがあります。'),
        ),
      h(
        'form',
        {
          class: 'card form',
          noValidate: true,
          onSubmit: (e) => {
            e.preventDefault();
            const key = L.currentKey(t, draft.settings);
            draft.periods = [{ id: S.uid(), key, start: L.payDate(key, draft.settings), salary: salary.empty ? null : salary.value }];
            draft.settings.savingsStart = sav.value;
            state = draft;
            if (!S.save(state)) toast('保存できませんでした。ブラウザの「プライベートモード」では使えないことがあります。', true);
            if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
            start();
          },
        },
        h('h2', { class: 'card-title' }, 'はじめの設定'),
        field('毎月の給料日', paySel),
        h('label', { class: 'check', htmlFor: shiftBox.id }, shiftBox, h('span', null, '土日・祝日のときは、前の平日にする')),
        periodHint,
        salary.el,
        sav.el,
        h('button', { class: 'btn primary', type: 'submit' }, 'はじめる'),
      ),
      h('div', { class: 'onboard-foot' }, fileInput, h('button', { class: 'btn text', type: 'button', onClick: () => fileInput.click() }, '前に使っていた方：バックアップから戻す'), h('p', { class: 'caption' }, '入れたデータはこのスマホの中だけに保存され、どこにも送られません。')),
    ),
  );
}

// ---------- 起動 ----------

const VIEWS = { home: viewHome, calendar: viewCalendar, records: viewRecords, savings: viewSavings, memo: viewMemo };

function start() {
  document.body.classList.remove('onboarding');
  view.tab = tabFromHash();
  const created = L.ensurePeriods(state, today(), S.uid);
  if (created.length) S.save(state);
  render();
  window.scrollTo(0, 0);
  const cur = state.periods[state.periods.length - 1];
  if (created.length && cur.salary == null) openSalary(cur, true);
}

/** 日付が変わっていたら、期間を進めて描き直す */
function refreshDay() {
  if (!state || !state.periods.length) return;
  const created = L.ensurePeriods(state, today(), S.uid);
  if (created.length) S.save(state);
  if (document.querySelector('.sheet-wrap')) return; // 入力のとちゅうは描き直さない
  render();
  if (created.length) openSalary(state.periods[state.periods.length - 1], true);
}

/** キーボードが出たとき、シートがかくれないようにする */
function setupViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const upd = () => {
    const root = document.documentElement.style;
    root.setProperty('--kb', Math.max(0, window.innerHeight - vv.height - vv.offsetTop) + 'px');
    root.setProperty('--vvh', vv.height + 'px');
  };
  vv.addEventListener('resize', upd);
  vv.addEventListener('scroll', upd);
  upd();
}

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) return;
  if (local && !new URLSearchParams(location.search).has('sw')) return; // 作っている間はキャッシュしない
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

function boot() {
  state = S.load();
  setupViewport();
  window.addEventListener('hashchange', () => {
    const tab = tabFromHash();
    if (!state || !state.periods.length || tab === view.tab) return;
    view.tab = tab;
    render();
    window.scrollTo(0, 0);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshDay();
  });
  if (state && state.periods.length) start();
  else showOnboarding();
  registerSW();
}

boot();
