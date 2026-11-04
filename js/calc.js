// 집계 전용. 화면 코드가 돈 계산을 직접 하지 않게 모아둔다.
// 규칙: 이체는 수입/지출 어느 쪽에도 넣지 않는다. 자산 잔액에만 반영한다.

import * as store from './store.js';
import { ymd, daysInMonth, pad2 } from './util.js';

export const isIncome = (t) => t.type === 'income';
export const isExpense = (t) => t.type === 'expense';
export const isTransfer = (t) => t.type === 'transfer';

const counted = (t) => !t.excluded;

export function totals(txs) {
  let income = 0, expense = 0;
  for (const t of txs) {
    if (!counted(t)) continue;
    if (isIncome(t)) income += t.amount;
    else if (isExpense(t)) expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

// 날짜별로 묶어 최신 날짜부터 돌려준다. (일일 탭)
export function groupByDate(txs) {
  const map = new Map();
  for (const t of txs) {
    if (!map.has(t.date)) map.set(t.date, []);
    map.get(t.date).push(t);
  }
  const dates = [...map.keys()].sort().reverse();
  return dates.map((date) => {
    const list = map.get(date).sort((a, b) => (b.time || '').localeCompare(a.time || ''));
    return { date, list, ...totals(list) };
  });
}

// 날짜 -> {income, expense} (달력 탭)
export function byDateTotals(txs) {
  const map = new Map();
  for (const t of txs) {
    if (!counted(t)) continue;
    const cur = map.get(t.date) || { income: 0, expense: 0 };
    if (isIncome(t)) cur.income += t.amount;
    else if (isExpense(t)) cur.expense += t.amount;
    map.set(t.date, cur);
  }
  return map;
}

// 분류별 합계 내림차순 (통계 탭)
export function byCategory(txs, type) {
  const map = new Map();
  for (const t of txs) {
    if (!counted(t) || t.type !== type) continue;
    map.set(t.categoryId, (map.get(t.categoryId) || 0) + t.amount);
  }
  const total = [...map.values()].reduce((a, b) => a + b, 0);
  return {
    total,
    rows: [...map.entries()]
      .map(([categoryId, amount]) => {
        const cat = store.catById(categoryId);
        return {
          categoryId,
          name: cat ? cat.name : '분류없음',
          icon: cat ? cat.icon : 'tag',
          amount,
          ratio: total ? amount / total : 0,
        };
      })
      .sort((a, b) => b.amount - a.amount),
  };
}

// 자산별 잔액. 카드는 쓴 만큼 부채로 쌓이고, 카드로 이체(=대금 결제)하면 줄어든다.
export function assetBalances(txs) {
  const bal = new Map();
  for (const a of store.assets()) bal.set(a.id, a.opening || 0);

  const add = (id, v) => { if (id && bal.has(id)) bal.set(id, bal.get(id) + v); };

  for (const t of txs) {
    if (isIncome(t)) add(t.assetId, t.amount);
    else if (isExpense(t)) add(t.assetId, -t.amount);
    else if (isTransfer(t)) { add(t.fromAssetId, -t.amount); add(t.toAssetId, t.amount); }
  }
  return bal;
}

// 자산 탭 요약: 양수 잔액은 자산, 음수 잔액은 부채
export function assetSummary(txs) {
  const bal = assetBalances(txs);
  let asset = 0, debt = 0;
  for (const v of bal.values()) {
    if (v >= 0) asset += v; else debt += -v;
  }
  return { bal, asset, debt, net: asset - debt };
}

// 결산 탭 지표
export function settlement(monthTxs, prevMonthTxs) {
  const kindOf = (id) => store.assetKind(id);
  let cashBank = 0, card = 0, transferOut = 0;

  for (const t of monthTxs) {
    if (!counted(t)) continue;
    if (isExpense(t)) {
      const k = kindOf(t.assetId);
      if (k === 'card') card += t.amount;
      else cashBank += t.amount;
    } else if (isTransfer(t)) {
      const k = kindOf(t.fromAssetId);
      if (k === 'cash' || k === 'bank') transferOut += t.amount;
    }
  }

  const cur = totals(monthTxs).expense;
  const prev = totals(prevMonthTxs).expense;
  // 전월 지출이 0이면 비율을 낼 수 없다. null로 두고 화면에서 '-'로 표시한다.
  const vsPrev = prev > 0 ? Math.round((cur / prev) * 100) : null;

  return { vsPrev, cashBank, card, transferOut };
}

// 월별 탭: 해당 연도의 월 목록 + 선택한 달의 주차별 내역
export function monthlyRows(txs, year, weekStart = 0) {
  const months = new Map();
  for (const t of txs) {
    if (!counted(t)) continue;
    const key = t.date.slice(0, 7);
    const cur = months.get(key) || { income: 0, expense: 0 };
    if (isIncome(t)) cur.income += t.amount;
    else if (isExpense(t)) cur.expense += t.amount;
    months.set(key, cur);
  }

  const today = ymd(new Date());
  const rows = [];
  for (let m = 12; m >= 1; m--) {
    const key = `${year}-${pad2(m)}`;
    const v = months.get(key);
    const started = `${key}-01` <= today;
    // 거래가 있으면 무조건 보여주고, 거래가 없는 미래 달은 감춘다.
    if (!v && !started) continue;
    rows.push({
      key, month: m,
      income: v ? v.income : 0,
      expense: v ? v.expense : 0,
      from: `${key}-01`,
      to: `${key}-${pad2(daysInMonth(year, m))}`,
    });
  }
  return rows;
}

// 선택한 달을 주 단위로 쪼갠다. (월별 탭의 펼친 행)
export function weeksOfMonth(txs, year, month, weekStart = 0) {
  const last = daysInMonth(year, month);
  const first = new Date(year, month - 1, 1);
  const weeks = [];

  let cursor = new Date(first);
  // 주의 시작 요일로 뒤로 당긴다.
  cursor.setDate(cursor.getDate() - ((cursor.getDay() - weekStart + 7) % 7));

  while (cursor <= new Date(year, month - 1, last)) {
    const start = new Date(cursor);
    const end = new Date(cursor);
    end.setDate(end.getDate() + 6);
    const from = ymd(start), to = ymd(end);
    const list = txs.filter((t) => t.date >= from && t.date <= to);
    weeks.push({ from, to, ...totals(list) });
    cursor.setDate(cursor.getDate() + 7);
  }
  return weeks.reverse();
}
