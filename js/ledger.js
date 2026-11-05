// 가계부 탭: 일일 / 달력 / 월별 / 결산 / 메모

import * as store from './store.js';
import * as calc from './calc.js';
import {
  won, wonUnit, wonSign, ampm, parseYmd, ymd, DOW, daysInMonth, pad2, esc, uid, nowIso,
} from './util.js';
import { icon } from './icons.js';
import { openModal, closeModal, toast, confirmAsk } from './ui.js';

const emptyBox = (msg) => `<div class="empty"><span class="big">${icon('inbox', 40)}</span>${msg}</div>`;

/* ---------- 일일 ---------- */

export function renderDaily(view, ctx) {
  const days = calc.groupByDate(ctx.monthTxs);
  if (!days.length) { view.innerHTML = emptyBox('이 달에 등록된 내역이 없습니다.'); return; }

  view.innerHTML = days.map((d) => {
    const dt = parseYmd(d.date);
    const dow = dt.getDay();
    const cls = dow === 0 ? 'sun' : dow === 6 ? 'sat' : '';
    return `
      <div class="day-head">
        <span class="dd">${dt.getDate()}</span>
        <span class="dow ${cls}">${DOW[dow]}요일</span>
        <span class="ym">${d.date.slice(0, 7).replace('-', '.')}</span>
        <span class="sums">
          <span class="income">${wonSign(d.income, 'income')}원</span>
          <span class="expense">${wonSign(d.expense, 'expense')}원</span>
        </span>
      </div>
      ${d.list.map(txRow).join('')}`;
  }).join('');

  view.querySelectorAll('.tx').forEach((n) => {
    n.addEventListener('click', () => ctx.onEdit(n.dataset.id));
  });
}

export function txRow(t) {
  const cat = store.catById(t.categoryId);
  const isTransfer = t.type === 'transfer';
  const amtCls = t.type === 'income' ? 'income' : isTransfer ? '' : 'expense';

  const left = isTransfer
    ? `${icon('transfer', 18)}<span>이체</span>`
    : `${icon(cat ? cat.icon : 'tag', 18)}<span>${esc(cat ? cat.name : '분류없음')}</span>`;

  const assetName = isTransfer
    ? `${store.assetById(t.fromAssetId)?.name ?? '-'} → ${store.assetById(t.toAssetId)?.name ?? '-'}`
    : (store.assetById(t.assetId)?.name ?? '-');

  const title = t.title || (isTransfer ? '이체' : (cat ? cat.name : ''));

  return `
    <button class="tx" data-id="${t.id}">
      <span class="cat">${left}</span>
      <span class="body">
        <span class="title">${esc(title)}</span>
        <span class="sub">${ampm(t.time)} &nbsp; ${esc(assetName)}</span>
      </span>
      <span class="amt ${amtCls}">${wonSign(t.amount, t.type)}원</span>
    </button>`;
}

/* ---------- 달력 ---------- */

export function renderCalendar(view, ctx) {
  const { year, month } = ctx;
  const map = calc.byDateTotals(ctx.monthTxs);
  const weekStart = store.settings().weekStart ?? 0;
  const today = ymd(new Date());

  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() - weekStart + 7) % 7;
  const start = new Date(year, month - 1, 1 - lead);
  const cells = Math.ceil((lead + daysInMonth(year, month)) / 7) * 7;

  const dowHead = Array.from({ length: 7 }, (_, i) => {
    const d = (weekStart + i) % 7;
    const cls = d === 0 ? 'sun' : d === 6 ? 'sat' : '';
    return `<span class="${cls}">${DOW[d]}</span>`;
  }).join('');

  let grid = '';
  for (let i = 0; i < cells; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = ymd(d);
    const out = d.getMonth() + 1 !== month;
    const v = map.get(key);
    const dow = d.getDay();
    const cls = [
      out ? 'out' : '',
      dow === 0 ? 'sun' : dow === 6 ? 'sat' : '',
      key === today ? 'today' : '',
    ].filter(Boolean).join(' ');

    // 칸이 좁으니 두 줄까지만. 순액은 일일 탭에서 본다. 금액은 줄이지 않는다.
    const lines = v ? [
      v.income ? `<span class="amt income">${wonSign(v.income, 'income')}</span>` : '',
      v.expense ? `<span class="amt expense">${wonSign(v.expense, 'expense')}</span>` : '',
    ].join('') : '';

    grid += `<button class="cal-cell ${cls}" data-date="${key}"><span class="d">${d.getDate()}</span>${lines}</button>`;
  }

  view.innerHTML = `<div class="cal-dow">${dowHead}</div><div class="cal-grid">${grid}</div>`;

  view.querySelectorAll('.cal-cell').forEach((n) => {
    n.addEventListener('click', () => ctx.onPickDate(n.dataset.date));
  });

  fitAmounts(view);
}

// 금액을 줄여 쓰지 않는 대신, 넘치는 칸만 글자를 낮춘다.
// 크기는 칸 단위로 정한다. 한 칸 안에서 윗줄과 아랫줄의 크기가 다르면 보기 싫다.
//
// 넘침 판정에 scrollWidth를 쓰면 안 된다. 말줄임(text-overflow)이 걸린 요소는
// 이미 잘린 상태라 scrollWidth가 clientWidth와 같아져 넘침을 놓친다.
// 그래서 캔버스로 글자 폭을 직접 잰다.
const MAX_AMT = 11;
const MIN_AMT = 7;
let measurer = null;

function fitAmounts(view) {
  if (!measurer) measurer = document.createElement('canvas').getContext('2d');

  view.querySelectorAll('.cal-cell').forEach((cell) => {
    const amts = Array.from(cell.querySelectorAll('.amt'));
    if (!amts.length) return;

    const family = getComputedStyle(amts[0]).fontFamily;
    const avail = cell.clientWidth - 6; // 칸 여백 + 금액 오른쪽 여백

    const fits = (size) => amts.every((n) => {
      measurer.font = `600 ${size}px ${family}`;
      // 자간 -0.3px 만큼 실제로는 더 좁게 그려진다.
      const w = measurer.measureText(n.textContent).width - (n.textContent.length - 1) * 0.3;
      return w <= avail;
    });

    let size = MAX_AMT;
    while (size > MIN_AMT && !fits(size)) size -= 0.5;
    amts.forEach((n) => { n.style.fontSize = `${size}px`; });
  });
}

/* ---------- 월별 ---------- */

export function renderMonthly(view, ctx) {
  const rows = calc.monthlyRows(ctx.yearTxs, ctx.year);
  if (!rows.length) { view.innerHTML = emptyBox('이 해에 등록된 내역이 없습니다.'); return; }

  const weekStart = store.settings().weekStart ?? 0;

  view.innerHTML = rows.map((r) => {
    const net = r.income - r.expense;
    const head = `
      <button class="mrow" data-month="${r.month}">
        <span class="label"><b>${r.month}월</b><small>${r.from.slice(5).replace('-', '.')} ~ ${r.to.slice(5).replace('-', '.')}</small></span>
        <span class="nums">
          <div class="i income">${wonSign(r.income, 'income')}원</div>
          <div class="e expense">${wonSign(r.expense, 'expense')}원</div>
          <div class="n">${wonUnit(net)}</div>
        </span>
      </button>`;

    // 선택한 달만 주차별로 펼친다. 접었다 폈다 하지 않으므로 높이가 들썩이지 않는다.
    if (r.month !== ctx.month) return head;

    const weeks = calc.weeksOfMonth(
      ctx.yearTxs.filter((t) => t.date >= r.from && t.date <= r.to), ctx.year, r.month, weekStart,
    );
    const body = weeks.map((w) => `
      <div class="mrow week">
        <span class="label"><b>${w.from.slice(5).replace('-', '.')} ~ ${w.to.slice(5).replace('-', '.')}</b></span>
        <span class="nums">
          <div class="i income">${wonSign(w.income, 'income')}원</div>
          <div class="e expense">${wonSign(w.expense, 'expense')}원</div>
          <div class="n">${wonUnit(w.net)}</div>
        </span>
      </div>`).join('');

    return head + body;
  }).join('');

  view.querySelectorAll('.mrow[data-month]').forEach((n) => {
    n.addEventListener('click', () => ctx.onPickMonth(Number(n.dataset.month)));
  });
}

/* ---------- 결산 ---------- */

export function renderSettle(view, ctx) {
  const s = calc.settlement(ctx.monthTxs, ctx.prevMonthTxs);
  const [from, to] = [ctx.from, ctx.to];

  view.innerHTML = `
    <div class="card">
      <div class="card-head">${icon('coins', 19)} 자산<span class="range">${from.replace(/-/g, '.')} ~ ${to.replace(/-/g, '.')}</span></div>
      <div class="kv"><span class="k">전월대비 지출<small>(당월/전월)</small></span>
        <span class="v">${s.vsPrev === null ? '-' : s.vsPrev + '%'}</span></div>
      <div class="kv"><span class="k">지출<small>(현금, 은행)</small></span>
        <span class="v">${wonUnit(s.cashBank)}</span></div>
      <div class="kv"><span class="k">지출<small>(카드)</small></span>
        <span class="v">${wonUnit(s.card)}</span></div>
      <div class="kv"><span class="k">이체<small>(현금, 은행→)</small></span>
        <span class="v">${wonUnit(s.transferOut)}</span></div>
    </div>
    <button class="btn-wide icon-line" id="btnCsv">${icon('file', 18)} 이 달 내역 파일로 내보내기</button>`;

  view.querySelector('#btnCsv').addEventListener('click', () => ctx.onExportCsv(from, to));
}

/* ---------- 메모 ---------- */

export async function renderMemo(view, ctx) {
  const list = (await store.memos()).filter((m) => m.date.slice(0, 7) === `${ctx.year}-${pad2(ctx.month)}`);
  if (!list.length) { view.innerHTML = emptyBox('데이터가 없습니다.'); return; }

  view.innerHTML = list.map((m) => `
    <button class="tx" data-id="${m.id}">
      <span class="body">
        <span class="title">${esc(m.title || '(제목 없음)')}</span>
        <span class="sub">${m.date.replace(/-/g, '.')} &nbsp; ${esc((m.body || '').slice(0, 40))}</span>
      </span>
    </button>`).join('');

  view.querySelectorAll('.tx').forEach((n) => {
    n.addEventListener('click', () => openMemoEditor(list.find((m) => m.id === n.dataset.id), ctx.reload));
  });
}

export function openMemoEditor(memo, reload) {
  const isNew = !memo;
  const m = memo || {
    id: uid(), date: ymd(new Date()), title: '', body: '',
    createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="form-row"><span>날짜</span><input type="date" id="mDate" value="${m.date}"></div>
    <div class="form-row"><span>제목</span><input type="text" id="mTitle" maxlength="60" value="${esc(m.title)}" placeholder="제목"></div>
    <div class="form-row"><span>내용</span><textarea id="mBody" placeholder="자유롭게 적으세요">${esc(m.body)}</textarea></div>
    <button class="btn-wide accent" id="mSave">저장</button>
    ${isNew ? '' : '<button class="btn-wide" id="mDel" style="color:var(--expense)">삭제</button>'}`;

  openModal({ title: isNew ? '메모 등록' : '메모', body });

  body.querySelector('#mSave').addEventListener('click', async () => {
    m.date = body.querySelector('#mDate').value || m.date;
    m.title = body.querySelector('#mTitle').value.trim();
    m.body = body.querySelector('#mBody').value;
    await store.saveMemo(m);
    closeModal();
    toast('저장했습니다.');
    reload();
  });

  body.querySelector('#mDel')?.addEventListener('click', async () => {
    if (!await confirmAsk('이 메모를 삭제할까요?', '삭제')) return;
    await store.removeMemo(m.id);
    closeModal();
    toast('삭제했습니다.');
    reload();
  });
}
