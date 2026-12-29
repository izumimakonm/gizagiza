// 計算のテスト。  node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { holidaysOf, holidayName, prevBusinessDay, nextBusinessDay } from '../js/holidays.js';
import * as L from '../js/logic.js';
import { dow, addDays, diffDays } from '../js/dates.js';

const cfg = { payDay: 28, shift: 'before' };
let n = 0;
const makeId = () => 'id' + ++n;

test('2027年の祝日が内閣府の発表と同じ', () => {
  const expected = {
    '2027-01-01': '元日',
    '2027-01-11': '成人の日',
    '2027-02-11': '建国記念の日',
    '2027-02-23': '天皇誕生日',
    '2027-03-21': '春分の日',
    '2027-03-22': '振替休日',
    '2027-04-29': '昭和の日',
    '2027-05-03': '憲法記念日',
    '2027-05-04': 'みどりの日',
    '2027-05-05': 'こどもの日',
    '2027-07-19': '海の日',
    '2027-08-11': '山の日',
    '2027-09-20': '敬老の日',
    '2027-09-23': '秋分の日',
    '2027-10-11': 'スポーツの日',
    '2027-11-03': '文化の日',
    '2027-11-23': '勤労感謝の日',
  };
  assert.deepEqual(Object.fromEntries([...holidaysOf(2027)].sort()), expected);
});

test('2026年：振替休日と国民の休日', () => {
  assert.equal(holidayName('2026-05-06'), '振替休日'); // 5/3 が日曜
  assert.equal(holidayName('2026-09-22'), '国民の休日'); // 敬老の日と秋分の日の間
  assert.equal(holidayName('2026-09-21'), '敬老の日');
  assert.equal(holidayName('2026-09-23'), '秋分の日');
  assert.equal(holidaysOf(2026).size, 18);
});

test('曜日の計算', () => {
  assert.equal(dow('2026-12-28'), 1); // 月
  assert.equal(dow('2027-01-01'), 5); // 金
  assert.equal(dow('2027-02-28'), 0); // 日
  assert.equal(diffDays('2026-12-29', '2027-01-28'), 30);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('給料日：28日が土日なら前の平日', () => {
  assert.equal(L.payDate('2026-11', cfg), '2026-11-27'); // 28日は土曜
  assert.equal(L.payDate('2026-12', cfg), '2026-12-28'); // 月曜
  assert.equal(L.payDate('2027-01', cfg), '2027-01-28'); // 木曜
  assert.equal(L.payDate('2027-02', cfg), '2027-02-26'); // 28日は日曜
  assert.equal(L.payDate('2027-03', cfg), '2027-03-26'); // 28日は日曜
  assert.equal(L.payDate('2027-08', cfg), '2027-08-27'); // 28日は土曜
  assert.equal(L.payDate('2027-02', { payDay: 28, shift: 'none' }), '2027-02-28');
});

test('給料日：祝日や年末年始もよける／月末より大きい日は月末にする', () => {
  assert.equal(L.payDate('2027-02', { payDay: 23, shift: 'before' }), '2027-02-22'); // 天皇誕生日
  assert.equal(L.payDate('2027-03', { payDay: 22, shift: 'before' }), '2027-03-19'); // 振替休日→日→土→金
  assert.equal(L.payDate('2027-02', { payDay: 31, shift: 'before' }), '2027-02-26'); // 2月は28日まで
  assert.equal(L.payDate('2027-01', { payDay: 1, shift: 'before' }), '2026-12-30'); // 元日・12/31
  assert.equal(prevBusinessDay('2027-01-03'), '2026-12-30');
  assert.equal(nextBusinessDay('2026-12-31'), '2027-01-04');
});

test('今の期間の月をさがす', () => {
  assert.equal(L.currentKey('2026-12-29', cfg), '2026-12');
  assert.equal(L.currentKey('2026-12-28', cfg), '2026-12');
  assert.equal(L.currentKey('2026-12-27', cfg), '2026-11');
  assert.equal(L.currentKey('2027-02-26', cfg), '2027-02');
  assert.equal(L.currentKey('2027-02-25', cfg), '2027-01');
  assert.equal(L.currentKey('2026-12-31', { payDay: 1, shift: 'before' }), '2027-01');
});

function newState() {
  return {
    settings: { payDay: 28, shift: 'before', savingsStart: 100000, card: null },
    periods: [{ id: 'p1', key: '2026-12', start: '2026-12-28', salary: 250000 }],
    entries: [],
    adjusts: [],
  };
}

test('給料日が来たら新しい期間ができる', () => {
  const st = newState();
  assert.deepEqual(L.ensurePeriods(st, '2027-01-27', makeId), []);
  const made = L.ensurePeriods(st, '2027-03-01', makeId);
  assert.deepEqual(
    made.map((p) => [p.key, p.start, p.salary]),
    [
      ['2027-01', '2027-01-28', null],
      ['2027-02', '2027-02-26', null],
    ],
  );
  assert.deepEqual(L.expectedNext(st), { key: '2027-03', start: '2027-03-26' });
});

test('残りのお金：現金もカードも使った日に引く。臨時の収入は足す', () => {
  const st = newState();
  st.entries = [
    { id: 'a', type: 'expense', date: '2026-12-28', amount: 1200, method: 'cash', categoryId: 'c-food' },
    { id: 'b', type: 'expense', date: '2026-12-30', amount: 5000, method: 'card', categoryId: 'c-daily' },
    { id: 'c', type: 'expense', date: '2027-01-27', amount: 800, method: 'cash', categoryId: 'c-food' },
    { id: 'd', type: 'income', date: '2027-01-10', amount: 10000 },
  ];
  const [s] = L.buildStats(st);
  assert.equal(s.endEx, '2027-01-28');
  assert.equal(s.closed, false);
  assert.equal(s.expense, 7000);
  assert.equal(s.cash, 2000);
  assert.equal(s.card, 5000);
  assert.equal(s.base, 260000);
  assert.equal(s.remaining, 253000);
  assert.equal(s.byCat.get('c-food'), 2000);
  assert.equal(L.savings(st, [s]).total, 100000); // まだ次の給料日が来ていない
});

test('貯金：次の給料日に残りが入る。マイナスなら引く。出し入れも入る', () => {
  const st = newState();
  st.entries = [
    { id: 'a', type: 'expense', date: '2027-01-05', amount: 200000, method: 'cash' },
    { id: 'b', type: 'expense', date: '2027-01-28', amount: 300000, method: 'card' }, // 次の期間に入る
  ];
  L.ensurePeriods(st, '2027-02-27', makeId);
  st.periods[1].salary = 250000;
  st.periods[2].salary = 240000;
  st.adjusts = [{ id: 'x', date: '2027-03-01', amount: -20000, memo: '旅行' }];
  const stats = L.buildStats(st);
  assert.deepEqual(
    stats.map((s) => s.remaining),
    [50000, -50000, 240000],
  );
  const sv = L.savings(st, stats);
  assert.equal(sv.total, 100000 + 50000 - 50000 - 20000);
  assert.deepEqual(
    sv.points.map((p) => [p.kind, p.value]),
    [
      ['start', 100000],
      ['close', 150000],
      ['close', 100000],
      ['now', 80000],
    ],
  );
  assert.deepEqual(
    sv.rows.map((r) => [r.kind, r.date, r.amount, r.total]),
    [
      ['close', '2027-01-28', 50000, 150000],
      ['close', '2027-02-26', -50000, 100000],
      ['adjust', '2027-03-01', -20000, 80000],
    ],
  );
});

test('記録の日付を直すと、入る期間も貯金も変わる', () => {
  const st = newState();
  st.entries = [{ id: 'a', type: 'expense', date: '2027-01-27', amount: 30000, method: 'cash' }];
  L.ensurePeriods(st, '2027-01-28', makeId);
  assert.equal(L.savings(st, L.buildStats(st)).total, 100000 + 220000);
  st.entries[0].date = '2027-01-28';
  assert.equal(L.savings(st, L.buildStats(st)).total, 100000 + 250000);
});

test('カードの引き落とし：月末締め・翌月27日払い', () => {
  const card = { closeDay: 0, payDay: 27, payOffset: 1 };
  const entries = [
    { type: 'expense', method: 'card', date: '2026-11-30', amount: 1000 },
    { type: 'expense', method: 'card', date: '2026-12-01', amount: 2000 },
    { type: 'expense', method: 'card', date: '2026-12-31', amount: 3000 },
    { type: 'expense', method: 'cash', date: '2026-12-15', amount: 9999 },
    { type: 'expense', method: 'card', date: '2027-01-01', amount: 4000 },
  ];
  // 12/29：11月分の 12/27(日)→12/28 はもう過ぎた。次は12月分
  const a = L.cardCycles(card, '2026-12-29', entries);
  assert.deepEqual(a[0], { from: '2026-12-01', to: '2026-12-31', pay: '2027-01-27', amount: 5000, fixed: false });
  assert.deepEqual(a[1], { from: '2027-01-01', to: '2027-01-31', pay: '2027-03-01', amount: 4000, fixed: false }); // 2/27 は土曜
  // 12/27(日)：11月分の引き落としが 12/28(月) にずれる
  const b = L.cardCycles(card, '2026-12-27', entries);
  assert.deepEqual(b[0], { from: '2026-11-01', to: '2026-11-30', pay: '2026-12-28', amount: 1000, fixed: true });
});

test('カードの引き落とし：15日締め・翌月10日払い／未設定', () => {
  const card = { closeDay: 15, payDay: 10, payOffset: 1 };
  const [next, after] = L.cardCycles(card, '2026-12-29', []);
  assert.deepEqual([next.from, next.to, next.pay, next.fixed], ['2026-11-16', '2026-12-15', '2027-01-12', true]); // 1/10 日・1/11 成人の日
  assert.deepEqual([after.from, after.to, after.pay, after.fixed], ['2026-12-16', '2027-01-15', '2027-02-10', false]);
  assert.deepEqual(L.cardCycles(null, '2026-12-29', []), []);
});
