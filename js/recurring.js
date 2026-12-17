// 반복 거래. 월세·통신비처럼 매달(또는 매주) 같은 금액이 나가는 것.
//
// 미래 거래를 미리 만들어 두지 않는다. 앱을 열 때 지난 날짜분만 만든다.
// 미리 만들어 두면 규칙을 고치거나 지웠을 때 유령 거래가 남는다.
//
// 규칙마다 '어디까지 만들었는지'(lastRunDate)를 들고 있어서,
// 사용자가 만들어진 거래를 지워도 다시 생기지 않는다.

import * as db from './db.js';
import * as store from './store.js';
import { uid, nowIso, ymd, pad2, daysInMonth, parseYmd } from './util.js';

export const FREQ = { MONTHLY: 'monthly', WEEKLY: 'weekly' };

export function newRecurring(type = 'expense') {
  const today = ymd(new Date());
  return {
    id: uid(),
    type,                 // expense | income | transfer
    amount: 0,
    categoryId: null,
    assetId: null,
    fromAssetId: null,
    toAssetId: null,
    title: '',
    memo: '',
    freq: FREQ.MONTHLY,
    day: Number(today.slice(8, 10)),  // 매월 n일 · 매주면 0~6
    time: '09:00',
    startDate: today,
    endDate: null,
    paused: false,
    lastRunDate: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
  };
}

export async function all() {
  const list = await db.getAll(db.S.RECUR);
  return list.filter((r) => !r.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export async function save(rule) {
  rule.updatedAt = nowIso();
  await db.put(db.S.RECUR, rule);
}

export async function remove(id) {
  const r = await db.get(db.S.RECUR, id);
  if (!r) return;
  r.deletedAt = nowIso();
  r.updatedAt = r.deletedAt;
  await db.put(db.S.RECUR, r);
}

// 매월 n일. 그 달에 없는 날(2월 31일)이면 그 달 마지막 날로 당긴다.
function monthlyDate(y, m, day) {
  return `${y}-${pad2(m)}-${pad2(Math.min(day, daysInMonth(y, m)))}`;
}

// 규칙이 만들어야 할 날짜들을 이른 순서로 돌려준다.
export function dueDates(rule, todayStr = ymd(new Date())) {
  const out = [];
  // 시작일 당일에 만든 경우(lastRunDate === startDate)도 이미 만든 것으로 본다.
  // 시작일보다 이른 lastRunDate 는 시작일을 뒤로 고친 경우이므로 무시한다.
  const from = rule.lastRunDate && rule.lastRunDate >= rule.startDate
    ? rule.lastRunDate
    : null;
  const limit = rule.endDate && rule.endDate < todayStr ? rule.endDate : todayStr;

  if (rule.freq === FREQ.WEEKLY) {
    const d = parseYmd(rule.startDate);
    // 시작일 이후 첫 해당 요일로 맞춘다
    d.setDate(d.getDate() + ((rule.day - d.getDay() + 7) % 7));
    while (ymd(d) <= limit) {
      const s = ymd(d);
      if (!from || s > from) out.push(s);
      d.setDate(d.getDate() + 7);
    }
    return out;
  }

  const start = parseYmd(rule.startDate);
  let y = start.getFullYear();
  let m = start.getMonth() + 1;
  for (let i = 0; i < 600; i++) {            // 50년치면 충분하다
    const s = monthlyDate(y, m, rule.day);
    if (s > limit) break;
    if (s >= rule.startDate && (!from || s > from)) out.push(s);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

function mkTx(rule, date) {
  return {
    id: uid(),
    type: rule.type,
    date,
    time: rule.time || '09:00',
    amount: Math.round(rule.amount),
    categoryId: rule.type === 'transfer' ? null : rule.categoryId,
    assetId: rule.type === 'transfer' ? null : rule.assetId,
    fromAssetId: rule.type === 'transfer' ? rule.fromAssetId : null,
    toAssetId: rule.type === 'transfer' ? rule.toAssetId : null,
    title: rule.title,
    memo: rule.memo,
    excluded: false,
    recurringId: rule.id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
  };
}

// 앱을 열 때 한 번 돌린다. 만들어진 건수를 돌려준다.
export async function run() {
  const rules = await all();
  if (!rules.length) return 0;

  const today = ymd(new Date());
  const fresh = [];

  for (const rule of rules) {
    if (rule.paused || !rule.amount) continue;
    const dates = dueDates(rule, today);
    if (!dates.length) continue;

    dates.forEach((d) => fresh.push(mkTx(rule, d)));
    rule.lastRunDate = dates[dates.length - 1];
    await save(rule);
  }

  if (fresh.length) await db.putAll(db.S.TX, fresh);
  return fresh.length;
}

// 다음에 만들어질 날짜 (목록에 보여 주기 위한 것)
export function nextDate(rule, todayStr = ymd(new Date())) {
  if (rule.paused) return null;
  const mark = rule.lastRunDate && rule.lastRunDate > rule.startDate
    ? rule.lastRunDate : rule.startDate;

  if (rule.freq === FREQ.WEEKLY) {
    const d = parseYmd(mark > todayStr ? mark : todayStr);
    d.setDate(d.getDate() + ((rule.day - d.getDay() + 7) % 7 || 7));
    const s = ymd(d);
    return rule.endDate && s > rule.endDate ? null : s;
  }

  const base = parseYmd(mark > todayStr ? mark : todayStr);
  let y = base.getFullYear();
  let m = base.getMonth() + 1;
  for (let i = 0; i < 24; i++) {
    const s = monthlyDate(y, m, rule.day);
    if (s > todayStr && (!rule.lastRunDate || s > rule.lastRunDate)) {
      return rule.endDate && s > rule.endDate ? null : s;
    }
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return null;
}

export function describe(rule) {
  if (rule.freq === FREQ.WEEKLY) {
    return `매주 ${['일', '월', '화', '수', '목', '금', '토'][rule.day]}요일`;
  }
  return `매월 ${rule.day}일`;
}
