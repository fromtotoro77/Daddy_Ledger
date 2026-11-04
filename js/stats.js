// 통계 탭. 분류 비중 도넛 + 분류별 목록.
// 색은 다크 배경에서 검증된 기준 팔레트를 '순서 그대로' 쓴다.
// 순서 자체가 색각 이상 구분을 보장하는 장치라 섞거나 돌려쓰지 않는다.
// 8번째부터는 새 색을 만들지 않고 '그 외'로 묶는다.

import * as store from './store.js';
import * as calc from './calc.js';
import { won, wonUnit, esc, ampm } from './util.js';
import { openModal } from './ui.js';

const SERIES = [
  'var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)',
  'var(--series-5)', 'var(--series-6)', 'var(--series-7)',
];
const REST = 'var(--series-rest)';
const MAX_SLICES = 7;

export function renderStats(view, ctx) {
  const { total, rows } = calc.byCategory(ctx.rangeTxs, ctx.statsType);

  if (!total) {
    view.innerHTML = '<div class="empty"><span class="big">🐱</span>내역이 없습니다.</div>';
    return;
  }

  // 8번째부터는 '그 외'로 접는다.
  const head = rows.slice(0, MAX_SLICES);
  const tail = rows.slice(MAX_SLICES);
  const slices = head.map((r, i) => ({ ...r, color: SERIES[i] }));
  if (tail.length) {
    slices.push({
      categoryId: null,
      name: `그 외 ${tail.length}개`,
      emoji: '▫️',
      amount: tail.reduce((a, b) => a + b.amount, 0),
      ratio: tail.reduce((a, b) => a + b.ratio, 0),
      color: REST,
    });
  }

  view.innerHTML = `
    <div class="donut-wrap">${donut(slices, total)}</div>
    <div class="legend">${slices.map(legendRow).join('')}</div>`;

  view.querySelectorAll('.legend-row[data-id]').forEach((n) => {
    n.addEventListener('click', () => openDrill(n.dataset.id, ctx));
  });
}

function legendRow(s) {
  const pct = Math.round(s.ratio * 100);
  return `
    <div class="legend-row" ${s.categoryId ? `data-id="${s.categoryId}"` : ''}>
      <span class="dot" style="background:${s.color}"></span>
      <span class="pct">${pct}%</span>
      <span class="nm">${s.emoji} ${esc(s.name)}</span>
      <span class="am">${wonUnit(s.amount)}</span>
    </div>`;
}

function donut(slices, total) {
  const R = 76, SW = 34, CX = 120, CY = 120;
  const C = 2 * Math.PI * R;
  const GAP = 2;                      // 조각 사이 2px 간격
  const single = slices.length === 1;

  let acc = 0;
  const arcs = slices.map((s) => {
    const len = Math.max(C * s.ratio - (single ? 0 : GAP), 0.5);
    const off = -acc;
    acc += C * s.ratio;
    return `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none"
        stroke="${s.color}" stroke-width="${SW}"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}"
        stroke-dashoffset="${off.toFixed(2)}" />`;
  }).join('');

  // 조각이 4개 이하면 이름을 도넛 옆에 바로 붙인다. 많아지면 아래 목록이 그 역할을 한다.
  let labels = '';
  if (slices.length <= 4) {
    let a = 0;
    labels = slices.map((s) => {
      const mid = (a + s.ratio / 2) * 2 * Math.PI - Math.PI / 2;
      a += s.ratio;
      const lx = CX + Math.cos(mid) * (R + 30);
      const ly = CY + Math.sin(mid) * (R + 30);
      const anchor = Math.cos(mid) < -0.1 ? 'end' : Math.cos(mid) > 0.1 ? 'start' : 'middle';
      return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}"
          font-size="12" fill="#8b8f9a">${esc(s.name)} ${Math.round(s.ratio * 100)}%</text>`;
    }).join('');
  }

  return `
    <svg viewBox="0 0 240 240" width="240" height="240" role="img"
         aria-label="분류별 비중 도넛 차트">
      <g transform="rotate(-90 ${CX} ${CY})">${arcs}</g>
      ${labels}
      <text x="${CX}" y="${CY - 4}" text-anchor="middle" font-size="13" fill="#8b8f9a">합계</text>
      <text x="${CX}" y="${CY + 20}" text-anchor="middle" font-size="19" font-weight="700" fill="#eceef2">${won(total)}</text>
    </svg>`;
}

// 분류를 누르면 그 분류의 내역을 보여준다.
function openDrill(categoryId, ctx) {
  const cat = store.catById(categoryId);
  const list = ctx.rangeTxs
    .filter((t) => t.categoryId === categoryId && t.type === ctx.statsType && !t.excluded)
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const sum = list.reduce((a, b) => a + b.amount, 0);
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="kv" style="border-bottom:1px solid var(--line)">
      <span class="k">${list.length}건</span>
      <span class="v ${ctx.statsType === 'income' ? 'income' : 'expense'}">${wonUnit(sum)}</span>
    </div>
    ${list.map((t) => `
      <div class="tx">
        <span class="body">
          <span class="title">${esc(t.title || cat?.name || '')}</span>
          <span class="sub">${t.date.replace(/-/g, '.')} ${ampm(t.time)} &nbsp; ${esc(store.assetById(t.assetId)?.name ?? '-')}</span>
        </span>
        <span class="amt ${ctx.statsType === 'income' ? 'income' : 'expense'}">${won(t.amount)}원</span>
      </div>`).join('')}`;

  openModal({ title: `${cat ? cat.emoji + ' ' + cat.name : '내역'}`, body });
}
