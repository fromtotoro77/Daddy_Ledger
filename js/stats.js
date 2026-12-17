// 통계 탭. 분류 비중 도넛 + 분류별 목록.
//
// 색에 대하여:
// 앱 전체가 모노톤이라 차트도 흑백 단계로 그린다. 밝은 쪽부터 금액이 큰 분류에 준다.
// 단계는 눈에 고르게 보이도록 밝기를 균등하게 나눴고(OKLab 기준),
// 가장 어두운 단계도 배경과 2:1 이상 대비를 지켜 사라지지 않게 했다.
// 단계가 촘촘해질수록 옆 조각끼리 구분이 어려워지므로,
// 조각 사이 2px 간격과 아래 목록의 이름·금액이 구분을 받쳐 준다.

import * as store from './store.js';
import * as calc from './calc.js';
import { won, wonUnit, esc, ampm } from './util.js';
import { icon } from './icons.js';
import { openModal } from './ui.js';

// 8단계. 앞 7개는 이름이 붙는 조각, 마지막은 '그 외'.
// 실제 값은 app.css 의 --g0 ~ --g7 이 테마별로 들고 있다(다크는 밝은 쪽, 라이트는 어두운 쪽이
// 큰 금액). CSS 변수로 칠하므로 화면 모드를 바꿔도 다시 그릴 필요가 없다.
const G = Array.from({ length: 8 }, (_, i) => `var(--g${i})`);

const MAX_SLICES = G.length - 1;
const REST_SLOT = G.length - 1;

export function renderStats(view, ctx) {
  const { total, rows } = calc.byCategory(ctx.rangeTxs, ctx.statsType);

  if (!total) {
    view.innerHTML = `<div class="empty"><span class="big">${icon('inbox', 40)}</span>내역이 없습니다.</div>`;
    return;
  }

  const head = rows.slice(0, MAX_SLICES);
  const tail = rows.slice(MAX_SLICES);

  const slices = head.map((r, i) => ({ ...r, slot: i }));
  if (tail.length) {
    slices.push({
      categoryId: null,
      name: `그 외 ${tail.length}개`,
      icon: 'dots',
      amount: tail.reduce((a, b) => a + b.amount, 0),
      ratio: tail.reduce((a, b) => a + b.ratio, 0),
      slot: REST_SLOT,
    });
  }

  // 목록에는 묶지 않고 모든 분류를 그대로 보여 준다.
  const legend = [
    ...head.map((r, i) => ({ ...r, slot: i })),
    ...tail.map((r) => ({ ...r, slot: REST_SLOT })),
  ];

  view.innerHTML = `
    <div class="donut-wrap">${donut(slices, total)}</div>
    <div class="legend">${legend.map(legendRow).join('')}</div>`;

  view.querySelectorAll('.legend-row[data-id]').forEach((n) => {
    n.addEventListener('click', () => openDrill(n.dataset.id, ctx));
  });
}

function legendRow(s) {
  return `
    <div class="legend-row" ${s.categoryId ? `data-id="${s.categoryId}"` : ''}>
      <span class="dot" style="background:${G[s.slot]}"></span>
      <span class="pct">${Math.round(s.ratio * 100)}%</span>
      <span class="nm">${icon(s.icon, 18)}${esc(s.name)}</span>
      <span class="am">${wonUnit(s.amount)}</span>
    </div>`;
}

function donut(slices, total) {
  // 라벨이 도넛 바깥에 붙으므로 사방으로 자리를 넉넉히 둔다.
  const W = 340, H = 282;
  const R = 74, SW = 32, CX = W / 2, CY = 136;
  const C = 2 * Math.PI * R;
  const GAP = 2;
  const single = slices.length === 1;

  let acc = 0;
  const arcs = slices.map((s) => {
    const len = Math.max(C * s.ratio - (single ? 0 : GAP), 0.5);
    const off = -acc;
    acc += C * s.ratio;
    return `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none"
        style="stroke:${G[s.slot]}" stroke-width="${SW}"
        stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}"
        stroke-dashoffset="${off.toFixed(2)}" />`;
  }).join('');

  // 조각이 4개 이하면 이름을 도넛 옆에 바로 붙인다. 많아지면 아래 목록이 그 역할을 한다.
  // 이름과 퍼센트를 두 줄로 나눠야 '패션/미용' 같은 긴 이름도 폭을 넘지 않는다.
  const PAD = 8;
  const LINE = 14;
  const RING_OUT = R + SW / 2;      // 고리의 바깥 반지름
  const LABEL_R = RING_OUT + 16;    // 고리에서 띄울 거리

  let labels = '';
  if (slices.length <= 4) {
    let a = 0;
    labels = slices.map((s) => {
      const mid = (a + s.ratio / 2) * 2 * Math.PI - Math.PI / 2;
      a += s.ratio;
      const cos = Math.cos(mid);
      const sin = Math.sin(mid);

      const anchor = cos < -0.15 ? 'end' : cos > 0.15 ? 'start' : 'middle';
      let lx = CX + cos * LABEL_R;
      lx = Math.min(W - PAD, Math.max(PAD, lx));

      // 두 줄짜리 덩어리가 고리 쪽으로 파고들지 않게,
      // 위쪽 라벨은 아랫줄을, 아래쪽 라벨은 윗줄을 기준점에 맞춘다.
      const ly = CY + sin * LABEL_R + (sin < 0 ? -LINE : LINE);

      return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" font-size="12">
          <tspan x="${lx.toFixed(1)}" style="fill:var(--chart-name)">${esc(s.name)}</tspan>
          <tspan x="${lx.toFixed(1)}" dy="${LINE}" style="fill:var(--chart-sub)">${Math.round(s.ratio * 100)}%</tspan>
        </text>`;
    }).join('');
  }

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img"
         aria-label="분류별 비중 도넛 차트">
      <g transform="rotate(-90 ${CX} ${CY})">${arcs}</g>
      ${labels}
      <text x="${CX}" y="${CY - 4}" text-anchor="middle" font-size="13" style="fill:var(--chart-sub)">합계</text>
      <text x="${CX}" y="${CY + 20}" text-anchor="middle" font-size="19" font-weight="700" style="fill:var(--text)">${won(total)}</text>
    </svg>`;
}

// 분류를 누르면 그 분류의 내역을 보여 준다.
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

  openModal({ title: cat ? cat.name : '내역', body });
}
