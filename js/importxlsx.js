// 다른 가계부(편한가계부 등)가 내보낸 엑셀을 읽어 들인다.
// 기존 내역을 지우지 않고 덧붙인다. 같은 파일을 두 번 넣어도 중복되지 않는다.

import * as store from './store.js';
import * as db from './db.js';
import { readSheets, excelDate } from './xlsx.js';
import * as rec from './recurring.js';
import { uid, nowIso, DOW } from './util.js';

const TYPE = { 지출: 'expense', 수입: 'income', 이체: 'transfer' };

// 다른 앱의 분류 이름을 기본 분류에 맞춰 준다. 없으면 그 이름으로 새로 만든다.
const ALIAS = {
  '교통/차량': '교통',
  '차량/교통': '교통',
  '경조사/회비': '경조사비',
  '경조사': '경조사비',
  '마트/편의점': '마트',
  '건강/의료': '건강',
  '의료/건강': '건강',
  '교육/학습': '교육',
  '통신': '주거/통신',
  '주거': '주거/통신',
  '미용': '패션/미용',
  '의류': '패션/미용',
  '급여': '월급',
};

// 새로 만드는 분류에 그럴듯한 아이콘을 붙인다.
const ICON_HINT = [
  [/식비|음식|외식|카페/, 'food'],
  [/교통|차량|주유/, 'bus'],
  [/문화|여가|취미|영화/, 'film'],
  [/패션|미용|의류/, 'shirt'],
  [/경조|회비|선물/, 'gift'],
  [/마트|장보기/, 'cart'],
  [/편의점/, 'store'],
  [/생활|잡화/, 'box'],
  [/주거|통신|월세|관리비/, 'home'],
  [/건강|의료|병원|약/, 'heart'],
  [/교육|학습|도서/, 'book'],
  [/부모|가족|자녀|육아/, 'users'],
  [/월급|급여/, 'wallet'],
  [/부수입|수입/, 'coins'],
  [/용돈/, 'envelope'],
  [/상여|보너스/, 'award'],
  [/금융|이자|배당|투자/, 'trend'],
];

const guessIcon = (name) => (ICON_HINT.find(([re]) => re.test(name)) || [, 'tag'])[1];

const guessKind = (name) => (/카드|체크/.test(name) ? 'card'
  : /은행|통장|계좌|뱅크|적금|예금/.test(name) ? 'bank' : 'cash');

// '🍜 식비' -> '식비'
function cleanName(v) {
  return String(v ?? '')
    .replace(/[\p{Extended_Pictographic}‍️]/gu, '')
    .trim();
}

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cells = rows[i].map((c) => String(c ?? '').trim());
    if (cells.includes('날짜') && cells.some((c) => c === '금액' || c === '수입/지출')) {
      return { at: i, cells };
    }
  }
  return null;
}

function columnMap(cells) {
  const find = (...names) => {
    for (const n of names) {
      const i = cells.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  return {
    date: find('날짜'),
    time: find('시간'),
    asset: find('자산', '자산명', '결제수단'),
    cat: find('분류', '카테고리'),
    sub: find('소분류'),
    title: find('내용', '적요', '항목'),
    type: find('수입/지출', '구분', '유형'),
    memo: find('메모', '비고'),
    amount: find('금액', 'KRW'),
  };
}

export async function importXlsx(file) {
  const sheets = await readSheets(file);

  const result = {
    total: 0, added: 0, duplicated: 0, skipped: 0, memos: 0,
    recurrings: 0, recurDuplicated: 0, recurSkipped: 0,
    newCategories: [], newAssets: [],
  };

  // 우리가 내보낸 파일이면 분류·자산 시트가 먼저 들어와야 이름이 그대로 이어진다.
  if (sheets.has('분류')) await applyCategorySheet(sheets.get('분류'), result);
  if (sheets.has('자산')) await applyAssetSheet(sheets.get('자산'), result);

  const rows = sheets.get('내역') || sheets.values().next().value;
  const head = findHeader(rows);
  if (!head) throw new Error('열 제목(날짜 / 금액 / 수입·지출)을 찾지 못했습니다.');

  const col = columnMap(head.cells);
  if (col.date < 0 || col.amount < 0) throw new Error('날짜 또는 금액 열이 없습니다.');

  // 앱에서 직접 적은 내역에는 importKey 가 없으므로 같은 방식으로 키를 만들어 비교한다.
  const existing = await store.allTx();
  const seen = new Set();
  existing.forEach((t) => {
    seen.add(txKey(t.date, t.time, t.type, t.amount, t.title));
    if (t.importKey) seen.add(t.importKey);
  });
  const fresh = [];

  for (let i = head.at + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r[col.date] === undefined || r[col.date] === '') continue;
    result.total++;

    const amount = Math.round(Number(r[col.amount]));
    const type = TYPE[String(r[col.type] ?? '').trim()] || 'expense';
    if (!amount || amount < 0) { result.skipped++; continue; }

    const when = typeof r[col.date] === 'number'
      ? excelDate(r[col.date])
      : parseText(String(r[col.date]));
    if (!when) { result.skipped++; continue; }

    // 시간이 따로 있는 파일(우리 내보내기)은 그 값을 쓴다.
    if (col.time >= 0) {
      const t = String(r[col.time] ?? '').match(/(\d{1,2}):(\d{2})/);
      if (t) when.time = `${String(t[1]).padStart(2, '0')}:${t[2]}`;
    }

    const title = String(r[col.title] ?? '').trim();
    const subName = col.sub >= 0 ? cleanName(r[col.sub]) : '';
    const memoParts = [String(r[col.memo] ?? '').trim(), subName].filter(Boolean);

    const key = txKey(when.date, when.time, type, amount, title);
    if (seen.has(key)) { result.duplicated++; continue; }
    seen.add(key);

    const assetName = cleanName(r[col.asset]) || '현금';
    const catName = cleanName(r[col.cat]);

    // 이체는 '현금 → 은행'처럼 적혀 오는 경우가 있다.
    if (type === 'transfer') {
      const pair = assetName.split(/→|->/).map((s) => s.trim()).filter(Boolean);
      if (pair.length < 2) { result.skipped++; continue; }
      const from = await ensureAsset(pair[0], result);
      const to = await ensureAsset(pair[1], result);
      fresh.push(mkTx({ type, when, amount, title, memo: memoParts.join(' · '), key, fromAssetId: from, toAssetId: to }));
      continue;
    }

    const assetId = await ensureAsset(assetName, result);
    const categoryId = await ensureCategory(catName, type, result);
    fresh.push(mkTx({ type, when, amount, title, memo: memoParts.join(' · '), key, assetId, categoryId }));
  }

  if (fresh.length) await db.putAll(db.S.TX, fresh);
  result.added = fresh.length;

  if (sheets.has('반복')) await applyRecurringSheet(sheets.get('반복'), result);
  if (sheets.has('메모')) await applyMemoSheet(sheets.get('메모'), result);
  if (sheets.has('설정')) await applySettingSheet(sheets.get('설정'));

  await store.refresh();
  return result;
}

// 내역 중복 판정 키. 가져온 내역의 importKey 와 같은 모양이다.
function txKey(date, time, type, amount, title) {
  return `${date}T${time}|${type}|${amount}|${String(title || '').trim()}`;
}

// 날짜 칸: 글자('2026-11-05')와 엑셀 날짜 숫자를 모두 받는다. 비어 있으면 null.
function cellDate(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const w = typeof v === 'number' ? excelDate(v) : parseText(String(v));
  return w ? w.date : null;
}

/* ---------- 우리가 내보낸 파일의 나머지 시트 ---------- */

async function applyCategorySheet(rows, result) {
  for (const r of rows.slice(1)) {
    const name = String(r[1] ?? '').trim();
    if (!name) continue;
    const type = String(r[0] ?? '').trim() === '수입' ? 'income' : 'expense';
    if (store.categories(type).some((c) => c.name === name)) continue;

    await store.saveCategory({
      id: uid(), type, name,
      icon: String(r[2] ?? '').trim() || guessIcon(name),
      order: Number(r[3]) || store.categories(type).length,
      hidden: String(r[4] ?? '').trim() === 'Y',
      createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
    });
    result.newCategories.push(name);
  }
}

async function applyAssetSheet(rows, result) {
  for (const r of rows.slice(1)) {
    const name = String(r[1] ?? '').trim();
    if (!name) continue;
    if (store.assets().some((a) => a.name === name)) continue;

    const gName = String(r[0] ?? '').trim();
    const group = store.groups().find((g) => g.name === gName)
      || store.groups().find((g) => g.kind === guessKind(name))
      || store.groups()[0];

    await store.saveAsset({
      id: uid(), groupId: group.id, name,
      opening: Math.round(Number(r[2]) || 0),
      order: store.assets().length,
      hidden: String(r[3] ?? '').trim() === 'Y',
      createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
    });
    result.newAssets.push(name);
  }
}

// 반복 거래 규칙. '마지막 생성일'을 그대로 살려야 이미 내역 시트로 들어온 거래를
// 앱이 다시 만들지 않는다.
async function applyRecurringSheet(rows, result) {
  const head = rows[0] ? rows[0].map((c) => String(c ?? '').trim()) : [];
  const at = (name) => head.indexOf(name);
  const c = {
    type: at('종류'), freq: at('주기'), title: at('내용'), cat: at('분류'), asset: at('자산'),
    amount: at('금액'), time: at('시간'), start: at('시작일'), end: at('종료일'),
    paused: at('일시정지'), last: at('마지막 생성일'), memo: at('메모'),
  };
  if (c.type < 0 || c.freq < 0 || c.amount < 0 || c.start < 0) return;

  const ruleKey = (r) => `${r.type}|${r.freq}|${r.day}|${r.amount}|${r.startDate}|${r.title}`;
  const have = new Set((await rec.all()).map(ruleKey));

  for (const r of rows.slice(1)) {
    if (!r || r.every((v) => v === undefined || String(v).trim() === '')) continue;

    const type = TYPE[String(r[c.type] ?? '').trim()];
    const amount = Math.round(Number(r[c.amount]));
    const startDate = cellDate(r[c.start]);
    const freqText = String(r[c.freq] ?? '');
    const weekly = freqText.match(/매주\s*([일월화수목금토])/);
    const monthly = freqText.match(/매월\s*(\d{1,2})/);
    if (!type || !amount || amount < 0 || !startDate || (!weekly && !monthly)) {
      result.recurSkipped++;
      continue;
    }

    const rule = rec.newRecurring(type);
    rule.freq = weekly ? rec.FREQ.WEEKLY : rec.FREQ.MONTHLY;
    rule.day = weekly ? DOW.indexOf(weekly[1]) : Math.min(31, Math.max(1, Number(monthly[1])));
    rule.amount = amount;
    rule.title = c.title >= 0 ? String(r[c.title] ?? '').trim() : '';
    rule.memo = c.memo >= 0 ? String(r[c.memo] ?? '').trim() : '';
    rule.startDate = startDate;
    rule.endDate = c.end >= 0 ? cellDate(r[c.end]) : null;
    rule.lastRunDate = c.last >= 0 ? cellDate(r[c.last]) : null;
    rule.paused = c.paused >= 0 && String(r[c.paused] ?? '').trim() === 'Y';
    const t = c.time >= 0 ? String(r[c.time] ?? '').match(/(\d{1,2}):(\d{2})/) : null;
    rule.time = t ? `${t[1].padStart(2, '0')}:${t[2]}` : '09:00';

    if (have.has(ruleKey(rule))) { result.recurDuplicated++; continue; }

    const assetName = c.asset >= 0 ? cleanName(r[c.asset]) : '';
    if (type === 'transfer') {
      const pair = assetName.split(/→|->/).map((s) => s.trim()).filter(Boolean);
      if (pair.length < 2) { result.recurSkipped++; continue; }
      rule.fromAssetId = await ensureAsset(pair[0], result);
      rule.toAssetId = await ensureAsset(pair[1], result);
    } else {
      rule.assetId = await ensureAsset(assetName || '현금', result);
      rule.categoryId = await ensureCategory(c.cat >= 0 ? cleanName(r[c.cat]) : '', type, result);
    }

    await rec.save(rule);
    have.add(ruleKey(rule));
    result.recurrings++;
  }
}

async function applyMemoSheet(rows, result) {
  const have = new Set((await store.memos()).map((m) => `${m.date}|${m.title}|${m.body}`));
  for (const r of rows.slice(1)) {
    const when = typeof r[0] === 'number' ? excelDate(r[0]) : parseText(String(r[0] ?? ''));
    if (!when) continue;
    const title = String(r[1] ?? '').trim();
    const bodyText = String(r[2] ?? '');
    if (!title && !bodyText.trim()) continue;

    const key = `${when.date}|${title}|${bodyText}`;
    if (have.has(key)) continue;
    have.add(key);

    await store.saveMemo({
      id: uid(), date: when.date, title, body: bodyText,
      createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
    });
    result.memos++;
  }
}

async function applySettingSheet(rows) {
  for (const r of rows.slice(1)) {
    const k = String(r[0] ?? '').trim();
    const v = String(r[1] ?? '').trim();
    if (k === '가계부 첫 화면') await store.setSetting('firstLedgerTab', v === '달력' ? 'calendar' : 'daily');
    if (k === '주 시작 요일') await store.setSetting('weekStart', v === '월요일' ? 1 : 0);
  }
}

function mkTx(o) {
  return {
    id: uid(),
    type: o.type,
    date: o.when.date,
    time: o.when.time,
    amount: o.amount,
    categoryId: o.categoryId ?? null,
    assetId: o.assetId ?? null,
    fromAssetId: o.fromAssetId ?? null,
    toAssetId: o.toAssetId ?? null,
    title: o.title,
    memo: o.memo,
    excluded: false,
    recurringId: null,
    importKey: o.key,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    deletedAt: null,
  };
}

// '2026-10-31 00:58:17' 같은 글자 날짜도 받아 준다.
function parseText(s) {
  const m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${m[1]}-${p(m[2])}-${p(m[3])}`,
    time: `${p(m[4] || 0)}:${p(m[5] || 0)}`,
  };
}

async function ensureAsset(name, result) {
  const found = store.assets().find((a) => a.name === name);
  if (found) return found.id;

  const kind = guessKind(name);
  let group = store.groups().find((g) => g.kind === kind) || store.groups()[0];
  const asset = {
    id: uid(), groupId: group.id, name, opening: 0,
    order: store.assets().length, hidden: false,
    createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };
  await store.saveAsset(asset);
  result.newAssets.push(name);
  return asset.id;
}

async function ensureCategory(rawName, type, result) {
  const name = ALIAS[rawName] || rawName || '기타';
  const found = store.categories(type).find((c) => c.name === name);
  if (found) return found.id;

  const cat = {
    id: uid(), type, name, icon: guessIcon(name),
    order: store.categories(type).length, hidden: false,
    createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };
  await store.saveCategory(cat);
  result.newCategories.push(name);
  return cat.id;
}
