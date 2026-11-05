// 검색. 전체 기간에서 내용·메모·분류·자산 이름을 찾는다.
// 내역이 쌓이면 "그 가게에서 얼마나 썼더라"를 알고 싶어진다.

import * as store from './store.js';
import * as calc from './calc.js';
import { txRow } from './ledger.js';
import { won, wonSign, esc, parseYmd, DOW } from './util.js';
import { icon } from './icons.js';
import { openModal, closeModal } from './ui.js';

const TYPES = [
  ['all', '전체'], ['expense', '지출'], ['income', '수입'], ['transfer', '이체'],
];

export function open(getTxs, onEdit) {
  let query = '';
  let type = 'all';

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="search-top">
      <label class="search-box">
        ${icon('search', 19)}
        <input id="sQuery" type="search" placeholder="내용 · 분류 · 자산 · 메모" autocomplete="off">
      </label>
      <div class="chips" id="sChips">
        ${TYPES.map(([k, label]) =>
          `<button class="chip ${k === 'all' ? 'is-on' : ''}" data-type="${k}">${label}</button>`).join('')}
      </div>
    </div>
    <div id="sResult"></div>`;

  const input = body.querySelector('#sQuery');
  const result = body.querySelector('#sResult');

  const paint = () => {
    const q = query.trim().toLowerCase();
    if (!q) {
      result.innerHTML = `<div class="empty"><span class="big">${icon('search', 40)}</span>
        찾을 말을 적으세요.<br>내용과 메모, 분류와 자산 이름에서 찾습니다.</div>`;
      return;
    }

    const hits = getTxs().filter((t) => {
      if (type !== 'all' && t.type !== type) return false;
      const cat = store.catById(t.categoryId);
      const names = [
        t.title, t.memo, cat && cat.name,
        store.assetById(t.assetId)?.name,
        store.assetById(t.fromAssetId)?.name,
        store.assetById(t.toAssetId)?.name,
      ];
      return names.some((n) => n && String(n).toLowerCase().includes(q));
    }).sort((a, b) => ((b.date + b.time) < (a.date + a.time) ? -1 : 1));

    if (!hits.length) {
      result.innerHTML = `<div class="empty"><span class="big">${icon('inbox', 40)}</span>
        찾는 내역이 없습니다.</div>`;
      return;
    }

    const sum = calc.totals(hits);
    const groups = calc.groupByDate(hits);

    result.innerHTML = `
      <div class="search-sum">
        <span class="n">${hits.length}건</span>
        <span class="income">${wonSign(sum.income, 'income')}원</span>
        <span class="expense">${wonSign(sum.expense, 'expense')}원</span>
      </div>
      ${groups.map((g) => {
        const d = parseYmd(g.date);
        return `
          <div class="search-day">${g.date.replace(/-/g, '.')} (${DOW[d.getDay()]})</div>
          ${g.list.map(txRow).join('')}`;
      }).join('')}`;

    result.querySelectorAll('.tx').forEach((n) => {
      n.addEventListener('click', () => { closeModal(); onEdit(n.dataset.id); });
    });
  };

  input.addEventListener('input', () => { query = input.value; paint(); });

  body.querySelector('#sChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    type = b.dataset.type;
    body.querySelectorAll('.chip').forEach((n) => n.classList.toggle('is-on', n === b));
    paint();
  });

  paint();
  openModal({ title: '검색', body });
  setTimeout(() => input.focus(), 50);
}
