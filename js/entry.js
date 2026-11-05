// 등록 화면. 수입/지출/이체가 같은 구성을 쓰고, 상태에 따라 줄을 숨기되 자리는 남긴다.

import * as store from './store.js';
import { el, won, ampm, parseYmd, DOW, esc } from './util.js';
import { icon, kindIcon } from './icons.js';
import { openModal, closeModal, toast, confirmAsk } from './ui.js';
import { pushSheet, popSheet } from './nav.js';

let tx = null;          // 편집 중인 거래
let amountStr = '0';    // 금액 입력 버퍼
let pendingOp = null;   // '+' | '-'
let pendingVal = 0;
let onDone = null;
let getTxs = () => [];      // 자동 완성에 쓸 지난 내역

const E = {};

export function setup(onSavedCallback, txsGetter) {
  onDone = onSavedCallback;
  if (txsGetter) getTxs = txsGetter;

  E.sheet = el('#entry');
  E.close = el('#entryClose');
  E.del = el('#entryDelete');
  E.dateText = el('#fDateText');
  E.timeText = el('#fTimeText');
  E.amountText = el('#fAmountText');
  E.catRow = el('#fCategory');
  E.catText = el('#fCategoryText');
  E.assetRow = el('#fAsset');
  E.assetLabel = el('#fAssetLabel');
  E.assetText = el('#fAssetText');
  E.asset2Row = el('#fAsset2');
  E.asset2Text = el('#fAsset2Text');
  E.title = el('#fTitle');
  E.memo = el('#fMemo');
  E.pickDate = el('#pickDate');
  E.pickTime = el('#pickTime');

  E.close.addEventListener('click', () => hide());
  E.del.addEventListener('click', onDelete);

  // PC 크롬은 날짜 입력의 달력 아이콘을 눌러야만 달력이 열린다.
  // 글자 어디를 눌러도 열리게 직접 띄운다. (폰은 겹쳐 둔 입력만으로도 열린다)
  el('#fDate').addEventListener('click', (e) => {
    const input = e.target.closest('.dt-btn')?.querySelector('input');
    if (!input || !input.showPicker) return;
    try { input.showPicker(); } catch (_) { /* 이미 열려 있으면 무시 */ }
  });

  E.catRow.addEventListener('click', pickCategory);
  E.assetRow.addEventListener('click', () => pickAsset('main'));
  E.asset2Row.addEventListener('click', () => pickAsset('to'));

  el('.typetabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    setType(b.dataset.type);
  });

  el('#keypad').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (b) onKey(b.dataset.k);
  });

  E.pickDate.addEventListener('change', () => {
    if (E.pickDate.value) { tx.date = E.pickDate.value; paintDate(); }
  });
  E.pickTime.addEventListener('change', () => {
    if (E.pickTime.value) { tx.time = E.pickTime.value; paintDate(); }
  });

  E.suggest = el('#titleSuggest');

  E.title.addEventListener('input', () => {
    tx.title = E.title.value;
    paintSuggest();
  });
  E.title.addEventListener('focus', paintSuggest);
  E.title.addEventListener('click', paintSuggest);   // 이미 포커스가 있을 때 다시 누른 경우
  E.title.addEventListener('blur', () => setTimeout(hideSuggest, 120));

  // 누를 때 입력 칸의 포커스가 풀리지 않게 막고 바로 처리한다
  E.suggest.addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('[data-title]');
    if (!b) return;
    ev.preventDefault();
    applySuggest(b.dataset.title);
  });

  el('.entry-body').addEventListener('scroll', hideSuggest);
  E.memo.addEventListener('input', () => { tx.memo = E.memo.value; });
}

export function open(existing = null, defaultDate = null) {
  const wasHidden = E.sheet.hidden;
  tx = existing ? { ...existing } : store.newTx('expense');
  if (!existing && defaultDate) tx.date = defaultDate;

  amountStr = existing ? String(existing.amount) : '0';
  pendingOp = null;
  pendingVal = 0;

  E.title.value = tx.title || '';
  E.memo.value = tx.memo || '';
  E.del.classList.toggle('hidden-slot', !existing);

  paintType();
  paintDate();
  paintAmount();
  paintPickers();

  E.sheet.hidden = false;
  if (wasHidden) pushSheet();
}

export const isOpen = () => !E.sheet.hidden;

// silent=true 는 뒤로가기로 닫히는 경우.
export function hide(silent = false) {
  hideSuggest();
  if (E.sheet.hidden) return;
  E.sheet.hidden = true;
  tx = null;
  if (!silent) popSheet();
}

/* ---------- 화면 반영 ---------- */

function setType(type) {
  hideSuggest();
  tx.type = type;
  // 종류가 바뀌면 분류는 유효하지 않으므로 비운다.
  tx.categoryId = null;
  paintType();
  paintPickers();
}

function paintType() {
  document.querySelectorAll('.typetabs button').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.type === tx.type);
  });
  const isTransfer = tx.type === 'transfer';
  // 이체에는 분류가 없다. 줄을 없애지 않고 숨기기만 해서 높이를 유지한다.
  E.catRow.classList.toggle('hidden-slot', isTransfer);
  E.asset2Row.classList.toggle('hidden-slot', !isTransfer);
  E.assetLabel.textContent = isTransfer ? '출금' : '자산';
  E.amountText.className = tx.type === 'income' ? 'income' : (isTransfer ? '' : 'expense');
}

function paintDate() {
  const d = parseYmd(tx.date);
  E.dateText.textContent = `${tx.date.replace(/-/g, '.')} (${DOW[d.getDay()]})`;
  E.timeText.textContent = ampm(tx.time);
  // 겹쳐 둔 네이티브 입력의 값도 맞춰 둔다. 열면 지금 값이 선택돼 있어야 한다.
  E.pickDate.value = tx.date;
  E.pickTime.value = tx.time;
}

function paintAmount() {
  const shown = pendingOp
    ? `${won(pendingVal)} ${pendingOp === '+' ? '+' : '−'} ${won(Number(amountStr))}`
    : won(Number(amountStr));
  E.amountText.textContent = shown;
}

// 고른 분류/자산은 목록에서와 똑같이 아이콘을 함께 보여 준다.
function paintPick(node, iconName, name) {
  node.classList.toggle('dim', !name);
  node.classList.toggle('with-ic', !!name);
  node.innerHTML = name
    ? `${icon(iconName, 19)}<span>${esc(name)}</span>`
    : '선택';
}

function assetIconName(id) {
  const a = store.assetById(id);
  return a ? kindIcon(store.groupById(a.groupId)?.kind) : 'cash';
}

function paintPickers() {
  const cat = store.catById(tx.categoryId);
  paintPick(E.catText, cat ? cat.icon : 'tag', cat ? cat.name : null);

  const mainId = tx.type === 'transfer' ? tx.fromAssetId : tx.assetId;
  const a1 = store.assetById(mainId);
  paintPick(E.assetText, assetIconName(mainId), a1 ? a1.name : null);

  const a2 = store.assetById(tx.toAssetId);
  paintPick(E.asset2Text, assetIconName(tx.toAssetId), a2 ? a2.name : null);
}

/* ---------- 입력 ---------- */

function onKey(k) {
  if (k === 'save') return save();

  if (k === 'back') {
    amountStr = amountStr.length > 1 ? amountStr.slice(0, -1) : '0';
  } else if (k === '+' || k === '-') {
    pendingVal = applyOp();
    pendingOp = k;
    amountStr = '0';
  } else if (k === '=') {
    const v = applyOp();
    pendingOp = null;
    pendingVal = 0;
    amountStr = String(Math.max(0, v));
  } else {
    // 금액은 정수(원)만. 앞자리 0은 버린다.
    const next = (amountStr === '0' ? '' : amountStr) + k;
    if (next.replace(/^0+/, '').length <= 12) amountStr = next.replace(/^0+(?=\d)/, '');
  }
  paintAmount();
}

function applyOp() {
  const cur = Number(amountStr);
  if (pendingOp === '+') return pendingVal + cur;
  if (pendingOp === '-') return pendingVal - cur;
  return cur;
}

function pickCategory() {
  if (tx.type === 'transfer') return;
  const list = store.visibleCategories(tx.type);

  const grid = document.createElement('div');
  grid.className = 'pick-grid';
  grid.innerHTML = list.map((c) => `
    <button class="pick-item ${c.id === tx.categoryId ? 'is-on' : ''}" data-id="${c.id}">
      ${icon(c.icon, 24)}<span>${c.name}</span>
    </button>`).join('');

  const { close } = openModal({ title: tx.type === 'income' ? '수입 분류' : '지출 분류', body: grid });

  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    tx.categoryId = b.dataset.id;
    paintPickers();
    closeModal();
  });
}

function pickAsset(which) {
  const list = store.visibleAssets();
  const curId = which === 'to' ? tx.toAssetId : (tx.type === 'transfer' ? tx.fromAssetId : tx.assetId);

  const grid = document.createElement('div');
  grid.className = 'pick-grid';
  grid.innerHTML = list.map((a) => {
    const g = store.groupById(a.groupId);
    return `<button class="pick-item ${a.id === curId ? 'is-on' : ''}" data-id="${a.id}">
        ${icon(kindIcon(g?.kind), 24)}<span>${a.name}</span>
      </button>`;
  }).join('');

  const title = which === 'to' ? '입금 자산' : (tx.type === 'transfer' ? '출금 자산' : '자산');
  openModal({ title, body: grid });

  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    if (which === 'to') tx.toAssetId = b.dataset.id;
    else if (tx.type === 'transfer') tx.fromAssetId = b.dataset.id;
    else tx.assetId = b.dataset.id;
    paintPickers();
    closeModal();
  });
}

/* ---------- 내용 자동 완성 ---------- */

// 지난 내역에서 뽑는다. 따로 등록해 둘 것이 없다.
function paintSuggest() {
  if (tx.type === 'transfer') return hideSuggest();

  const list = store.suggestTitles(getTxs(), tx.type, E.title.value);
  if (!list.length) return hideSuggest();

  E.suggest.innerHTML = list.map((s) => {
    const cat = store.catById(s.categoryId);
    const asset = store.assetById(s.assetId);
    const sub = [cat && cat.name, asset && asset.name].filter(Boolean).join(' · ');
    return `
      <button type="button" data-title="${esc(s.title)}">
        ${icon(cat ? cat.icon : 'tag', 18)}
        <span class="st">${esc(s.title)}</span>
        <span class="sm">${esc(sub)}</span>
      </button>`;
  }).join('');

  const r = E.title.getBoundingClientRect();
  const sheet = E.sheet.getBoundingClientRect();
  E.suggest.style.left = `${sheet.left + 14}px`;
  E.suggest.style.width = `${sheet.width - 28}px`;
  E.suggest.style.top = `${r.bottom + 6}px`;
  E.suggest.hidden = false;
}

function hideSuggest() {
  if (E.suggest) E.suggest.hidden = true;
}

// 고른 것으로 내용을 채우고, 아직 안 고른 분류·자산만 지난번 것으로 채운다.
// 이미 고른 것을 덮어쓰지는 않는다.
function applySuggest(title) {
  const hit = store.suggestTitles(getTxs(), tx.type, '').find((s) => s.title === title)
    || store.suggestTitles(getTxs(), tx.type, title).find((s) => s.title === title);
  if (!hit) return;

  tx.title = hit.title;
  E.title.value = hit.title;

  if (!tx.categoryId && hit.categoryId) tx.categoryId = hit.categoryId;
  if (!tx.assetId && hit.assetId) tx.assetId = hit.assetId;

  paintPickers();
  hideSuggest();
}

/* ---------- 저장 / 삭제 ---------- */

async function save() {
  const amount = Math.max(0, applyOp());
  if (!amount) return toast('금액을 입력하세요.');

  if (tx.type === 'transfer') {
    if (!tx.fromAssetId || !tx.toAssetId) return toast('출금과 입금 자산을 선택하세요.');
    if (tx.fromAssetId === tx.toAssetId) return toast('출금과 입금 자산이 같습니다.');
    tx.categoryId = null;
    tx.assetId = null;
  } else {
    if (!tx.categoryId) return toast('분류를 선택하세요.');
    if (!tx.assetId) return toast('자산을 선택하세요.');
    tx.fromAssetId = null;
    tx.toAssetId = null;
  }

  tx.amount = amount;
  tx.title = E.title.value.trim();
  tx.memo = E.memo.value.trim();

  await store.saveTx(tx);
  hide();
  toast('저장했습니다.');
  if (onDone) onDone();
}

async function onDelete() {
  if (E.del.classList.contains('hidden-slot')) return;
  const ok = await confirmAsk('이 내역을 삭제할까요?', '삭제');
  if (!ok) return;
  await store.removeTx(tx.id);
  hide();
  toast('삭제했습니다.');
  if (onDone) onDone();
}
