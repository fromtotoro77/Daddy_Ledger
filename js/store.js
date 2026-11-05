// 데이터 접근 계층. 화면은 여기만 바라본다.
// 거래에 id / updatedAt / deletedAt 을 두는 이유: 나중에 NAS 동기화를 붙일 때
// 데이터 구조를 갈아엎지 않고 그대로 올릴 수 있게 하기 위함.

import * as db from './db.js';
import { uid, nowIso, ymd, hm } from './util.js';

export const DEFAULT_EXPENSE_CATS = [
  ['식비', 'food'], ['교통', 'bus'], ['문화생활', 'film'], ['패션/미용', 'shirt'],
  ['경조사비', 'gift'], ['마트', 'cart'], ['편의점', 'store'], ['생활용품', 'box'],
  ['주거/통신', 'home'], ['건강', 'heart'], ['교육', 'book'], ['부모님', 'users'],
  ['기타', 'tag'],
];

export const DEFAULT_INCOME_CATS = [
  ['월급', 'wallet'], ['부수입', 'coins'], ['용돈', 'envelope'],
  ['상여', 'award'], ['금융소득', 'trend'], ['기타', 'tag'],
];

export const DEFAULT_GROUPS = [
  ['현금', 'cash'], ['은행', 'bank'], ['카드', 'card'],
];

export const DEFAULT_SETTINGS = {
  firstLedgerTab: 'daily',
  monthStartDay: 1,
  weekStart: 0,          // 0=일요일
  showTime: true,
  lastBackupAt: null,
};

// 메모리 캐시 - 화면 전환마다 DB를 다시 읽지 않는다.
const cache = { cats: null, groups: null, assets: null, settings: null };

export async function init() {
  await db.open();
  const groups = await db.getAll(db.S.GROUP);
  if (!groups.length) await seed();
  await refresh();
  await migrateIcons();
  db.requestPersist();
}

async function seed() {
  const groups = DEFAULT_GROUPS.map(([name, kind], i) => ({
    id: uid(), name, kind, order: i,
  }));
  await db.putAll(db.S.GROUP, groups);

  // 그룹마다 같은 이름의 자산을 하나씩 만들어 둔다. (참고 앱과 동일한 초기 상태)
  const assets = groups.map((g, i) => ({
    id: uid(), groupId: g.id, name: g.name, opening: 0, order: i,
    hidden: false, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  }));
  await db.putAll(db.S.ASSET, assets);

  const cats = [
    ...DEFAULT_EXPENSE_CATS.map(([name, ic], i) => mkCat('expense', name, ic, i)),
    ...DEFAULT_INCOME_CATS.map(([name, ic], i) => mkCat('income', name, ic, i)),
  ];
  await db.putAll(db.S.CAT, cats);

  await db.putAll(db.S.SET, Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value })));
}

function mkCat(type, name, icon, order) {
  return {
    id: uid(), type, name, icon, order,
    hidden: false, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };
}

// 이모지를 쓰던 시절에 만들어진 분류에 선 아이콘을 붙여 준다.
async function migrateIcons() {
  const byName = new Map([...DEFAULT_EXPENSE_CATS, ...DEFAULT_INCOME_CATS]);
  const fix = cache.cats.filter((c) => !c.icon);
  if (!fix.length) return;
  fix.forEach((c) => {
    c.icon = byName.get(c.name) || 'tag';
    delete c.emoji;
    c.updatedAt = nowIso();
  });
  await db.putAll(db.S.CAT, fix);
  await refresh();
}

export async function refresh() {
  const [cats, groups, assets, settings] = await Promise.all([
    db.getAll(db.S.CAT), db.getAll(db.S.GROUP),
    db.getAll(db.S.ASSET), db.getAll(db.S.SET),
  ]);
  cache.cats = cats.filter((c) => !c.deletedAt).sort((a, b) => a.order - b.order);
  cache.groups = groups.sort((a, b) => a.order - b.order);
  cache.assets = assets.filter((a) => !a.deletedAt).sort((a, b) => a.order - b.order);
  cache.settings = { ...DEFAULT_SETTINGS };
  settings.forEach((s) => { cache.settings[s.key] = s.value; });
}

export const categories = (type) => (type
  ? cache.cats.filter((c) => c.type === type)
  : cache.cats);

export const visibleCategories = (type) => categories(type).filter((c) => !c.hidden);

export const groups = () => cache.groups;
export const assets = () => cache.assets;
export const visibleAssets = () => cache.assets.filter((a) => !a.hidden);
export const settings = () => cache.settings;

export const catById = (id) => cache.cats.find((c) => c.id === id) || null;
export const assetById = (id) => cache.assets.find((a) => a.id === id) || null;
export const groupById = (id) => cache.groups.find((g) => g.id === id) || null;
export const assetKind = (id) => {
  const a = assetById(id);
  return a ? (groupById(a.groupId)?.kind ?? null) : null;
};

// 내용 자동 완성. 지난 내역에서 뽑는다. 따로 등록해 둘 것이 없다.
// 같은 내용을 다시 적을 때 분류·자산까지 지난번 것으로 채워 주기 위해 함께 들고 온다.
const SUGGEST_MAX = 6;

export function suggestTitles(txs, type, query) {
  const q = String(query || '').trim().toLowerCase();
  const map = new Map();

  for (const t of txs) {
    if (t.type !== type) continue;
    const title = (t.title || '').trim();
    if (!title) continue;
    if (q && !title.toLowerCase().includes(q)) continue;

    const stamp = `${t.date}T${t.time}`;
    const hit = map.get(title);
    if (!hit) {
      map.set(title, { title, count: 1, last: stamp, categoryId: t.categoryId, assetId: t.assetId });
    } else {
      hit.count += 1;
      if (stamp > hit.last) {          // 분류·자산은 가장 최근 것을 따른다
        hit.last = stamp;
        hit.categoryId = t.categoryId;
        hit.assetId = t.assetId;
      }
    }
  }

  return [...map.values()]
    .sort((a, b) => (b.count - a.count) || (a.last < b.last ? 1 : -1))
    .slice(0, SUGGEST_MAX);
}

// 백업을 재촉해야 하는가.
// 바뀐 게 없으면 재촉하지 않는다. 같은 내용을 또 내보낼 이유가 없다.
const BACKUP_DAYS = 7;
const FIRST_BACKUP_AFTER = 10;   // 한 번도 백업 안 했을 때, 이 건수부터 알린다

export function needsBackup(txs) {
  if (!txs || !txs.length) return false;

  const last = cache.settings.lastBackupAt;
  if (!last) return txs.length >= FIRST_BACKUP_AFTER;

  const newest = txs.reduce((m, t) => (t.updatedAt > m ? t.updatedAt : m), '');
  if (newest <= last) return false;

  return Date.now() - Date.parse(last) > BACKUP_DAYS * 86400000;
}

export async function setSetting(key, value) {
  cache.settings[key] = value;
  await db.put(db.S.SET, { key, value });
}

/* ---------- 거래 ---------- */

export function newTx(type = 'expense') {
  const now = new Date();
  return {
    id: uid(),
    type,                 // 'expense' | 'income' | 'transfer'
    date: ymd(now),
    time: hm(now),
    amount: 0,            // 정수(원)
    categoryId: null,
    assetId: null,        // 수입/지출 대상 자산
    fromAssetId: null,    // 이체 출금
    toAssetId: null,      // 이체 입금
    title: '',            // 내용
    memo: '',
    excluded: false,      // 통계 제외
    recurringId: null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
  };
}

export async function saveTx(tx) {
  tx.updatedAt = nowIso();
  await db.put(db.S.TX, tx);
  return tx;
}

// 실제로 지우지 않고 삭제 표시만 남긴다. 나중에 동기화할 때 필요하다.
export async function removeTx(id) {
  const tx = await db.get(db.S.TX, id);
  if (!tx) return;
  tx.deletedAt = nowIso();
  tx.updatedAt = tx.deletedAt;
  await db.put(db.S.TX, tx);
}

export const getTx = (id) => db.get(db.S.TX, id);

export async function allTx() {
  const list = await db.getAll(db.S.TX);
  return list.filter((t) => !t.deletedAt);
}

export async function txBetween(from, to) {
  const list = await allTx();
  return list.filter((t) => t.date >= from && t.date <= to);
}

/* ---------- 메모 ---------- */

export async function saveMemo(memo) {
  memo.updatedAt = nowIso();
  await db.put(db.S.MEMO, memo);
  return memo;
}

export async function removeMemo(id) {
  const m = await db.get(db.S.MEMO, id);
  if (!m) return;
  m.deletedAt = nowIso();
  m.updatedAt = m.deletedAt;
  await db.put(db.S.MEMO, m);
}

export async function memos() {
  const list = await db.getAll(db.S.MEMO);
  return list.filter((m) => !m.deletedAt).sort((a, b) => (a.date < b.date ? 1 : -1));
}

/* ---------- 분류 / 자산 관리 ---------- */

export async function saveCategory(cat) {
  cat.updatedAt = nowIso();
  await db.put(db.S.CAT, cat);
  await refresh();
}

// 과거 거래가 쓰고 있으므로 실제 삭제가 아니라 숨김 처리한다.
export async function hideCategory(id) {
  const c = catById(id);
  if (!c) return;
  c.hidden = true;
  await saveCategory(c);
}

export async function saveAsset(asset) {
  asset.updatedAt = nowIso();
  await db.put(db.S.ASSET, asset);
  await refresh();
}

export async function hideAsset(id) {
  const a = assetById(id);
  if (!a) return;
  a.hidden = true;
  await saveAsset(a);
}

export async function saveGroup(group) {
  await db.put(db.S.GROUP, group);
  await refresh();
}

/* ---------- 백업 ---------- */

// JSON 백업에 적히는 앱 표시. 'daddy-account-book' 은 이름을 바꾸기 전의 표시로,
// 그때 내보낸 파일도 계속 읽을 수 있게 가져오기에서는 둘 다 받는다.
const APP_TAG = 'daddy-ledger';
const APP_TAG_OK = [APP_TAG, 'daddy-account-book'];

export async function exportAll() {
  const payload = { app: APP_TAG, version: 1, exportedAt: nowIso(), data: {} };
  for (const [k, name] of Object.entries(db.S)) {
    payload.data[name] = await db.getAll(name);
  }
  return payload;
}

export async function importAll(payload, { replace = true } = {}) {
  if (!payload || !APP_TAG_OK.includes(payload.app)) {
    throw new Error('이 앱의 백업 파일이 아닙니다.');
  }
  if (replace) await db.clearAll();
  for (const [name, rows] of Object.entries(payload.data || {})) {
    if (Object.values(db.S).includes(name) && Array.isArray(rows)) {
      await db.putAll(name, rows);
    }
  }
  await refresh();
}
