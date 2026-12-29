// 日本の祝日を、決まりから計算する。
// もとにした決まり：「国民の祝日に関する法律」（2022年以降の形）。
// 春分の日・秋分の日は計算式で出している（1980〜2099年で使える近似式）。
// 2027年分は内閣府の発表と同じになることをテストで確かめてある。
// 法律が変わったときは、このファイルを直す。

import { toYmd, addDays, dow, parts } from './dates.js';

const cache = new Map();

/** その月の n 番目の月曜日 */
function nthMonday(y, m, n) {
  const first = dow(toYmd(y, m, 1));
  return toYmd(y, m, 1 + ((8 - first) % 7) + (n - 1) * 7);
}

const shunbun = (y) => Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
const shubun = (y) => Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));

/** その年の祝日・休日。Map<'YYYY-MM-DD', 名前> */
export function holidaysOf(y) {
  if (cache.has(y)) return cache.get(y);

  const base = new Map([
    [toYmd(y, 1, 1), '元日'],
    [nthMonday(y, 1, 2), '成人の日'],
    [toYmd(y, 2, 11), '建国記念の日'],
    [toYmd(y, 2, 23), '天皇誕生日'],
    [toYmd(y, 3, shunbun(y)), '春分の日'],
    [toYmd(y, 4, 29), '昭和の日'],
    [toYmd(y, 5, 3), '憲法記念日'],
    [toYmd(y, 5, 4), 'みどりの日'],
    [toYmd(y, 5, 5), 'こどもの日'],
    [nthMonday(y, 7, 3), '海の日'],
    [toYmd(y, 8, 11), '山の日'],
    [nthMonday(y, 9, 3), '敬老の日'],
    [toYmd(y, 9, shubun(y)), '秋分の日'],
    [nthMonday(y, 10, 2), 'スポーツの日'],
    [toYmd(y, 11, 3), '文化の日'],
    [toYmd(y, 11, 23), '勤労感謝の日'],
  ]);

  const all = new Map(base);

  // 振替休日：祝日が日曜なら、そのあと最初の「祝日でない日」が休みになる
  for (const date of base.keys()) {
    if (dow(date) !== 0) continue;
    let d = addDays(date, 1);
    while (base.has(d)) d = addDays(d, 1);
    all.set(d, '振替休日');
  }

  // 国民の休日：前の日と次の日が祝日にはさまれた日
  for (const date of base.keys()) {
    const mid = addDays(date, 1);
    if (!base.has(mid) && base.has(addDays(date, 2)) && !all.has(mid)) all.set(mid, '国民の休日');
  }

  cache.set(y, all);
  return all;
}

/** 祝日・休日の名前。ふつうの日は null */
export function holidayName(ymd) {
  return holidaysOf(parts(ymd).y).get(ymd) || null;
}

/** 銀行が休みの日（土日・祝日・12/31〜1/3） */
export function isClosedDay(ymd) {
  const w = dow(ymd);
  if (w === 0 || w === 6) return true;
  if (holidayName(ymd)) return true;
  const { m, d } = parts(ymd);
  return (m === 12 && d === 31) || (m === 1 && d <= 3);
}

/** 休みなら、前の平日までもどす */
export function prevBusinessDay(ymd) {
  let d = ymd;
  while (isClosedDay(d)) d = addDays(d, -1);
  return d;
}

/** 休みなら、次の平日まで進める */
export function nextBusinessDay(ymd) {
  let d = ymd;
  while (isClosedDay(d)) d = addDays(d, 1);
  return d;
}
