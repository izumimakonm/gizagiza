// お金の計算。画面とは切りはなしてあり、テストできる。
//
// 考え方：
// ・「期間」は給料日から次の給料日の前の日まで。
// ・期間の残り = 給料 + 臨時の収入 − 使った分（現金もカードも、使った日に引く）。
// ・次の期間が始まると、前の期間の残りが貯金に入る（マイナスなら貯金から引く）。
// ・記録がどの期間に入るかは日付で決まる。だから後から記録を直しても、貯金は自動で合う。

import { toYmd, parts, addDays, addMonths, lastDay, pad2 } from './dates.js';
import { prevBusinessDay, nextBusinessDay } from './holidays.js';

export const keyOf = (y, m) => `${y}-${pad2(m)}`;

export function nextKey(key) {
  const [y, m] = key.split('-').map(Number);
  const n = addMonths(y, m, 1);
  return keyOf(n.y, n.m);
}

/** その月の給料日。cfg.shift が 'before' なら、土日祝のとき前の平日にずらす */
export function payDate(key, cfg) {
  const [y, m] = key.split('-').map(Number);
  const day = toYmd(y, m, Math.min(cfg.payDay, lastDay(y, m)));
  return cfg.shift === 'before' ? prevBusinessDay(day) : day;
}

/** 今日をふくむ期間の月：給料日が今日以前で、いちばん新しい月 */
export function currentKey(todayYmd, cfg) {
  const { y, m } = parts(todayYmd);
  for (let back = -1; back <= 3; back++) {
    const t = addMonths(y, m, -back);
    const key = keyOf(t.y, t.m);
    if (payDate(key, cfg) <= todayYmd) return key;
  }
  const t = addMonths(y, m, -1);
  return keyOf(t.y, t.m);
}

/** いちばん新しい期間の、次の給料日（予定） */
export function expectedNext(state) {
  const last = state.periods[state.periods.length - 1];
  let key = nextKey(last.key);
  for (let i = 0; i < 36; i++) {
    const start = payDate(key, state.settings);
    if (start > last.start) return { key, start };
    key = nextKey(key);
  }
  return { key, start: addDays(last.start, 30) };
}

/** 給料日が来ていたら、新しい期間を作る。作った期間を返す */
export function ensurePeriods(state, todayYmd, makeId) {
  const created = [];
  if (!state.periods.length) return created;
  for (let guard = 0; guard < 600; guard++) {
    const next = expectedNext(state);
    if (next.start > todayYmd) break;
    const p = { id: makeId(), key: next.key, start: next.start, salary: null };
    state.periods.push(p);
    created.push(p);
  }
  return created;
}

const byNewest = (a, b) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0);

/** 期間ごとの集計を作る */
export function buildStats(state) {
  const periods = state.periods;
  if (!periods.length) return [];
  const next = expectedNext(state);
  const stats = periods.map((p, i) => ({
    period: p,
    index: i,
    start: p.start,
    endEx: i + 1 < periods.length ? periods[i + 1].start : next.start, // この日の前の日まで
    closed: i + 1 < periods.length,
    salary: p.salary,
    income: 0,
    expense: 0,
    cash: 0,
    card: 0,
    byCat: new Map(),
    entries: [],
  }));

  for (const e of state.entries) {
    let i = periods.length - 1;
    while (i > 0 && periods[i].start > e.date) i--;
    const s = stats[i];
    s.entries.push(e);
    if (e.type === 'income') {
      s.income += e.amount;
    } else {
      s.expense += e.amount;
      if (e.method === 'card') s.card += e.amount;
      else s.cash += e.amount;
      const c = e.categoryId || '';
      s.byCat.set(c, (s.byCat.get(c) || 0) + e.amount);
    }
  }

  for (const s of stats) {
    s.base = (s.salary || 0) + s.income; // スタートの金額
    s.remaining = s.base - s.expense;
    s.entries.sort(byNewest);
  }
  return stats;
}

/** 貯金の合計と、その動き */
export function savings(state, stats) {
  const events = [];
  for (const s of stats) {
    if (s.closed) events.push({ kind: 'close', date: s.endEx, amount: s.remaining, stat: s, order: 0 });
  }
  for (const a of state.adjusts) {
    events.push({ kind: 'adjust', date: a.date, amount: a.amount, adjust: a, order: 1 });
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));

  let total = state.settings.savingsStart || 0;
  const startDate = stats[0] ? stats[0].start : null;
  const points = [{ kind: 'start', date: startDate, value: total }];
  const rows = [];
  for (const ev of events) {
    total += ev.amount;
    rows.push({ ...ev, total });
    if (ev.kind === 'close') points.push({ kind: 'close', date: ev.date, value: total });
  }
  // 最後の給料日のあとに貯金の出し入れがあれば、「今」の点を足す
  if (points[points.length - 1].value !== total) points.push({ kind: 'now', date: null, value: total });

  return { total, rows, points, start: state.settings.savingsStart || 0 };
}

function closeDate(y, m, closeDay) {
  const last = lastDay(y, m);
  return toYmd(y, m, closeDay === 0 ? last : Math.min(closeDay, last));
}

/**
 * カードの引き落とし。今日以降でいちばん近い引き落としと、その次を返す。
 * card = { closeDay: 0(月末) か 1〜30, payDay: 1〜31, payOffset: 1(翌月) か 2(翌々月) }
 */
export function cardCycles(card, todayYmd, entries) {
  if (!card) return [];
  const t = parts(todayYmd);
  let { y, m } = addMonths(t.y, t.m, -(card.payOffset + 1));
  const out = [];
  for (let i = 0; i < 8 && out.length < 2; i++) {
    const to = closeDate(y, m, card.closeDay);
    const pm = addMonths(y, m, -1);
    const from = addDays(closeDate(pm.y, pm.m, card.closeDay), 1);
    const pay0 = addMonths(y, m, card.payOffset);
    const pay = nextBusinessDay(toYmd(pay0.y, pay0.m, Math.min(card.payDay, lastDay(pay0.y, pay0.m))));
    if (pay >= todayYmd) {
      let amount = 0;
      for (const e of entries) {
        if (e.type !== 'income' && e.method === 'card' && e.date >= from && e.date <= to) amount += e.amount;
      }
      out.push({ from, to, pay, amount, fixed: to < todayYmd });
    }
    ({ y, m } = addMonths(y, m, 1));
  }
  return out;
}
