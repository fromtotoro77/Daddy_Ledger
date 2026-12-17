// 화면 전환과 상태를 담당한다. 집계는 calc.js, 데이터는 store.js가 맡는다.

import * as store from './store.js';
import * as calc from './calc.js';
import * as entry from './entry.js';
import * as ledger from './ledger.js';
import { renderStats } from './stats.js';
import { renderAssets, assetsSummary } from './assets.js';
import { renderMore } from './more.js';
import { exportCsv } from './backup.js';
import { APP_VERSION } from './version.js';
import { el, won, pad2, monthBounds, shiftMonth, ymd, keepScroll } from './util.js';
import { modalOpen, closeModal, toast } from './ui.js';
import { registerCloser } from './nav.js';
import { canInstall, promptInstall, onInstallChange } from './install.js';
import * as recurring from './recurring.js';
import * as search from './search.js';
import { applyTheme } from './theme.js';

const LEDGER_TABS = [
  ['daily', '일일'], ['calendar', '달력'], ['monthly', '월별'],
  ['settle', '결산'], ['memo', '메모'],
];

const now = new Date();
const state = {
  tab: 'ledger',
  sub: 'daily',
  year: now.getFullYear(),
  month: now.getMonth() + 1,
  statsType: 'expense',
};

let allTxs = [];
let recurringCount = 0;
let view, subtabs, summary;

/* ---------- 시작 ---------- */

boot();

async function boot() {
  const startedAt = Date.now();
  applyTheme();
  el('#splashVer').textContent = 'v' + APP_VERSION;

  view = el('#view');
  subtabs = el('#subtabs');
  summary = el('#summary');

  try {
    await store.init();
    entry.setup(reload, () => allTxs);

    state.sub = store.settings().firstLedgerTab || 'daily';

    wire();
    registerCloser(() => (entry.isOpen() ? (entry.hide(true), true) : false));
    registerCloser(() => (modalOpen() ? (closeModal(true), true) : false));

    // 반복 거래: 지난 날짜분을 적는다. 미리 만들어 두지는 않는다.
    const made = await recurring.run();
    recurringCount = (await recurring.all()).length;

    await reload();
    if (made) toast(`반복 거래 ${made}건을 적었습니다.`);
  } catch (e) {
    // 시작에 실패하면 시작 화면에 그대로 멈춘다. 무엇이 문제인지는 보여 줘야 한다.
    showBootError(e);
    return;
  }

  hideSplash(startedAt);
  registerSW();
  keepAwake();
}

// 시작 화면이 너무 빨리 사라지면 깜빡인 것처럼 보인다.
// 아래 한 줄을 읽을 수 있을 만큼은 머무르게 둔다.
// 시작 화면의 목적은 로딩이 아니라 헌정이다. 매번 붙잡아 둘 이유가 없다.
// 하루 첫 실행과 버전이 바뀐 직후에만 읽을 만큼 머무르고, 평소엔 지나간다.
// 어느 때든 누르면 바로 넘어간다.
const SPLASH_SHORT = 500;
const SPLASH_FULL = 1600;

// localStorage 는 Daddy 앱들이 같은 주소를 쓰므로 앱 이름을 앞에 붙인다.
const SPLASH_KEY = 'daddy-ledger.splash';

function splashIsFirstToday() {
  const today = ymd(new Date());
  const mark = `${APP_VERSION}|${today}`;
  try {
    if (localStorage.getItem(SPLASH_KEY) === mark) return false;
    localStorage.setItem(SPLASH_KEY, mark);
  } catch (_) {
    return false; // 저장소를 못 쓰면 짧게 지나간다
  }
  return true;
}

function hideSplash(startedAt) {
  const splash = el('#splash');
  let done = false;

  const close = () => {
    if (done) return;
    done = true;
    splash.classList.add('is-out');
    setTimeout(() => { splash.hidden = true; }, 500);
  };

  splash.addEventListener('click', close);

  const stay = splashIsFirstToday() ? SPLASH_FULL : SPLASH_SHORT;
  setTimeout(close, Math.max(0, stay - (Date.now() - startedAt)));
}

function showBootError(e) {
  const splash = el('#splash');
  const box = document.createElement('div');
  box.style.cssText = 'position:relative;max-width:300px;padding:0 20px;text-align:center;'
    + 'color:var(--expense);font-size:12.5px;line-height:1.7;white-space:pre-wrap';
  box.textContent = '시작하지 못했습니다.\n' + ((e && e.message) || e);
  splash.querySelector('.bar').remove();
  splash.appendChild(box);
  console.error(e);
}

function wire() {
  el('#prevPeriod').addEventListener('click', () => shiftPeriod(-1));
  el('#nextPeriod').addEventListener('click', () => shiftPeriod(1));

  el('#btnSearch').addEventListener('click', () => {
    search.open(() => allTxs, async (id) => {
      const tx = await store.getTx(id);
      if (tx) entry.open(tx);
    });
  });

  el('#btnToday').addEventListener('click', () => {
    const d = new Date();
    state.year = d.getFullYear();
    state.month = d.getMonth() + 1;
    render();
  });

  subtabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sub]');
    if (!b) return;
    if (state.tab === 'stats') state.statsType = b.dataset.sub;
    else state.sub = b.dataset.sub;
    render();
  });

  document.querySelector('.bottomnav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    state.tab = b.dataset.tab;
    document.querySelectorAll('.nav-btn').forEach((n) => n.classList.toggle('is-on', n === b));
    render();
  });

  el('#fab').addEventListener('click', () => {
    if (state.tab === 'ledger' && state.sub === 'memo') {
      ledger.openMemoEditor(null, reload);
    } else {
      entry.open(null, defaultEntryDate());
    }
  });

  const bar = el('#installBar');
  const paintBar = () => { bar.hidden = !canInstall(); };
  onInstallChange(paintBar);
  paintBar();
  bar.addEventListener('click', async () => {
    if (await promptInstall() === 'accepted') toast('설치했습니다. 홈 화면의 아이콘으로 여세요.');
  });

  // 설치형에서 상태바까지 쓰도록 첫 터치에서 한 번만 전체화면을 시도한다.
  document.addEventListener('click', tryFullscreen, { once: true });
}

// 이번 달을 보고 있으면 오늘, 다른 달을 보고 있으면 그 달 1일로 등록을 연다.
function defaultEntryDate() {
  const d = new Date();
  if (d.getFullYear() === state.year && d.getMonth() + 1 === state.month) return ymd(d);
  return `${state.year}-${pad2(state.month)}-01`;
}

function shiftPeriod(delta) {
  if (state.tab === 'ledger' && state.sub === 'monthly') {
    state.year += delta;
  } else {
    [state.year, state.month] = shiftMonth(state.year, state.month, delta);
  }
  render();
}

export async function reload() {
  allTxs = await store.allTx();
  recurringCount = (await recurring.all()).length;
  render();
}

/* ---------- 그리기 ---------- */

function slices() {
  const [from, to] = monthBounds(state.year, state.month);
  const [py, pm] = shiftMonth(state.year, state.month, -1);
  const [pf, pt] = monthBounds(py, pm);
  return {
    from, to,
    monthTxs: allTxs.filter((t) => t.date >= from && t.date <= to),
    prevMonthTxs: allTxs.filter((t) => t.date >= pf && t.date <= pt),
    yearTxs: allTxs.filter((t) => t.date.startsWith(`${state.year}-`)),
  };
}

function render() {
  const s = slices();
  paintTop(s);
  paintSubtabs(s);
  paintSummary(s);
  paintFab();
  paintBackupDot();
  keepScroll(view, () => paintView(s));
}

function paintTop(s) {
  const isYear = state.tab === 'ledger' && state.sub === 'monthly';
  const noPeriod = state.tab === 'assets' || state.tab === 'more';

  el('#periodLabel').textContent = noPeriod
    ? 'Daddy 가계부'
    : isYear ? `${state.year}년` : `${state.year}년 ${state.month}월`;

  // 자리는 남기고 보이기만 끈다.
  ['#prevPeriod', '#nextPeriod', '#btnToday'].forEach((sel) => {
    el(sel).style.visibility = noPeriod ? 'hidden' : 'visible';
  });
}

function paintSubtabs(s) {
  if (state.tab === 'ledger') {
    subtabs.innerHTML = LEDGER_TABS.map(([k, label]) =>
      `<button data-sub="${k}" class="${state.sub === k ? 'is-on' : ''}">${label}</button>`).join('');
    return;
  }

  if (state.tab === 'stats') {
    const t = calc.totals(s.monthTxs);
    subtabs.innerHTML = `
      <button data-sub="income" class="${state.statsType === 'income' ? 'is-on' : ''}">수입 ${won(t.income)}원</button>
      <button data-sub="expense" class="${state.statsType === 'expense' ? 'is-on' : ''}">지출 ${won(t.expense)}원</button>`;
    return;
  }

  subtabs.innerHTML = `<span class="title">${state.tab === 'assets' ? '자산' : '더보기'}</span>`;
}

function paintSummary(s) {
  // 값이 없는 화면에서도 높이를 유지한다. 지우지 않고 흐리게만 한다.
  const muted = state.tab === 'more' || (state.tab === 'ledger' && state.sub === 'memo');
  summary.classList.toggle('is-muted', muted);

  let cells;
  if (state.tab === 'assets') {
    cells = assetsSummary(allTxs);
  } else if (state.tab === 'ledger' && state.sub === 'monthly') {
    const t = calc.totals(s.yearTxs);
    cells = [
      { cap: '수입', val: t.income, cls: 'income' },
      { cap: '지출', val: t.expense, cls: 'expense' },
      { cap: '합계', val: t.net, cls: 'net' },
    ];
  } else {
    const t = calc.totals(s.monthTxs);
    cells = [
      { cap: '수입', val: t.income, cls: 'income' },
      { cap: '지출', val: t.expense, cls: 'expense' },
      { cap: '합계', val: t.net, cls: 'net' },
    ];
  }

  cells.forEach((c, i) => {
    summary.querySelector(`[data-cap="${i}"]`).textContent = c.cap;
    const v = summary.querySelector(`[data-val="${i}"]`);
    v.textContent = won(c.val);
    v.className = `val ${c.cls}`;
  });
}

// 백업이 밀리면 더보기 탭에 점을 찍는다. 줄이 생기거나 사라지지 않으니 화면이 안 밀린다.
function paintBackupDot() {
  const more = document.querySelector('.nav-btn[data-tab="more"]');
  more.classList.toggle('has-dot', store.needsBackup(allTxs));
}

function paintFab() {
  // 더보기에서는 등록할 게 없다. 버튼을 없애지 않고 숨기기만 한다.
  el('#fab').style.visibility = state.tab === 'more' ? 'hidden' : 'visible';
}

function paintView(s) {
  const ctx = {
    ...s,
    year: state.year,
    month: state.month,
    allTxs,
    statsType: state.statsType,
    rangeTxs: s.monthTxs,
    needsBackup: store.needsBackup(allTxs),
    recurringCount,
    reload,
    onEdit: async (id) => {
      const tx = await store.getTx(id);
      if (tx) entry.open(tx);
    },
    onPickDate: (date) => entry.open(null, date),
    onPickMonth: (m) => { state.month = m; render(); },
    onExportCsv: (from, to) => exportCsv(s.monthTxs, from, to),
  };

  // 달력만 남는 세로 공간을 채운다.
  view.classList.toggle('fill', state.tab === 'ledger' && state.sub === 'calendar');

  if (state.tab === 'ledger') {
    if (state.sub === 'daily') return ledger.renderDaily(view, ctx);
    if (state.sub === 'calendar') return ledger.renderCalendar(view, ctx);
    if (state.sub === 'monthly') return ledger.renderMonthly(view, ctx);
    if (state.sub === 'settle') return ledger.renderSettle(view, ctx);
    if (state.sub === 'memo') return ledger.renderMemo(view, ctx);
  }
  if (state.tab === 'stats') return renderStats(view, ctx);
  if (state.tab === 'assets') return renderAssets(view, ctx);
  if (state.tab === 'more') return renderMore(view, ctx);
}

/* ---------- 설치형 보조 ---------- */

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(`sw.js?v=${APP_VERSION}`).catch(() => { /* 로컬 파일 실행 등 */ });
}

// 보는 동안 화면이 꺼지지 않게 한다. (개발 정책 4항)
async function keepAwake() {
  if (!('wakeLock' in navigator)) return;
  let lock = null;
  const acquire = async () => {
    try { lock = await navigator.wakeLock.request('screen'); } catch (_) { /* 배터리 절약 모드 등 */ }
  };
  await acquire();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') acquire();
  });
}

// 설치형(standalone)으로 실행됐을 때만 전체화면을 시도한다. (개발 정책 3항)
function tryFullscreen() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (!standalone || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.().catch(() => { /* 거부되면 그대로 둔다 */ });
}
