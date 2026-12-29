// データの保存。すべてこの端末の中（localStorage）だけに置く。どこにも送らない。

const KEY = 'gizagiza.v1';
const KEY_PREV = 'gizagiza.v1.prev'; // 1つ前に開いたときの写し（こわれたときの予備）

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function defaultState() {
  return {
    v: 1,
    settings: {
      payDay: 28, // 給料日
      shift: 'before', // 土日祝のとき前の平日にずらす
      savingsStart: 0, // 使い始めたときの貯金
      card: null, // { closeDay, payDay, payOffset }
      lastMethod: 'cash',
      lastCategory: null,
      lastBackupAt: null,
      createdAt: Date.now(),
    },
    categories: [
      { id: 'c-food', name: '食費' },
      { id: 'c-daily', name: '日用品' },
      { id: 'c-transport', name: '交通' },
      { id: 'c-home', name: '住まい・光熱費' },
      { id: 'c-phone', name: 'スマホ・通信' },
      { id: 'c-fun', name: '趣味・遊び' },
      { id: 'c-beauty', name: '服・美容' },
      { id: 'c-medical', name: '医療' },
      { id: 'c-other', name: 'その他' },
    ],
    periods: [], // { id, key:'YYYY-MM', start:'YYYY-MM-DD', salary:数字かnull, manual? }
    entries: [], // { id, type:'expense'|'income', date, amount, method:'cash'|'card', categoryId, memo, createdAt }
    dayMemos: {}, // { 'YYYY-MM-DD': 'メモ' }
    notes: [], // { id, body, updatedAt }
    adjusts: [], // 貯金の出し入れ { id, date, amount(＋か−), memo }
  };
}

/** 足りない項目をうめて、今の形にそろえる */
export function normalize(data) {
  const base = defaultState();
  if (!data || typeof data !== 'object') return null;
  if (!Array.isArray(data.periods) || !Array.isArray(data.entries)) return null;
  const st = { ...base, ...data };
  st.settings = { ...base.settings, ...(data.settings || {}) };
  st.categories = Array.isArray(data.categories) ? data.categories : base.categories;
  st.dayMemos = data.dayMemos && typeof data.dayMemos === 'object' ? data.dayMemos : {};
  st.notes = Array.isArray(data.notes) ? data.notes : [];
  st.adjusts = Array.isArray(data.adjusts) ? data.adjusts : [];
  st.periods = st.periods
    .filter((p) => p && typeof p.start === 'string' && typeof p.key === 'string')
    .sort((a, b) => (a.start < b.start ? -1 : 1));
  st.entries = st.entries.filter(
    (e) => e && typeof e.date === 'string' && Number.isFinite(e.amount) && e.amount >= 0,
  );
  st.v = 1;
  return st;
}

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** 保存してあるデータを読む。なければ null */
export function load() {
  const main = read(KEY);
  if (main) {
    try {
      localStorage.setItem(KEY_PREV, localStorage.getItem(KEY));
    } catch {
      /* 予備が書けなくても続ける */
    }
    return main;
  }
  return read(KEY_PREV);
}

/** 保存する。できなかったら false */
export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearAll() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(KEY_PREV);
  } catch {
    /* 何もしない */
  }
}

/** バックアップ用の文字 */
export function exportText(state) {
  return JSON.stringify({ app: 'gizagiza', exportedAt: new Date().toISOString(), data: state });
}

/** バックアップの文字からデータを作る。形がちがえば null */
export function importText(text) {
  try {
    const obj = JSON.parse(text);
    return normalize(obj && obj.data ? obj.data : obj);
  } catch {
    return null;
  }
}
