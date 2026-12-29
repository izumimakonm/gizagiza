// 日付の道具。
// 日付は 'YYYY-MM-DD' の文字で持ち、計算は UTC で行う（時差や夏時間の影響を受けないようにするため）。

export const pad2 = (n) => String(n).padStart(2, '0');

/** 年・月(1〜12)・日 から 'YYYY-MM-DD' を作る */
export const toYmd = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

export function parts(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { y, m, d };
}

const DAY = 86400000;
const utc = (ymd) => {
  const { y, m, d } = parts(ymd);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (t) => {
  const dt = new Date(t);
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
};

export const addDays = (ymd, n) => fromUtc(utc(ymd) + n * DAY);

/** b − a の日数 */
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / DAY);

/** 曜日。0 = 日曜 */
export const dow = (ymd) => new Date(utc(ymd)).getUTCDay();

/** その月の最後の日 */
export const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** 月を n か月ずらす */
export function addMonths(y, m, n) {
  const t = y * 12 + (m - 1) + n;
  return { y: Math.floor(t / 12), m: (((t % 12) + 12) % 12) + 1 };
}

/** 今日（この端末の時計） */
export function today() {
  const n = new Date();
  return toYmd(n.getFullYear(), n.getMonth() + 1, n.getDate());
}

export const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** 12/28(月) */
export function fmtMD(ymd, withDow = true) {
  const { m, d } = parts(ymd);
  return `${m}/${d}` + (withDow ? `(${WEEK[dow(ymd)]})` : '');
}

/** 12月28日(月) */
export function fmtLong(ymd) {
  const { m, d } = parts(ymd);
  return `${m}月${d}日(${WEEK[dow(ymd)]})`;
}
