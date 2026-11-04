// 자산 탭. 그룹(현금/은행/카드)별 잔액.
// 카드는 쓴 만큼 마이너스로 쌓이고(결제예정금액), 카드로 이체하면 줄어든다.

import * as store from './store.js';
import * as calc from './calc.js';
import { wonUnit, esc } from './util.js';

export function renderAssets(view, ctx) {
  const { bal } = calc.assetSummary(ctx.allTxs);

  const html = store.groups().map((g) => {
    const list = store.assets().filter((a) => a.groupId === g.id && !a.hidden);
    if (!list.length) return '';
    const sum = list.reduce((acc, a) => acc + (bal.get(a.id) || 0), 0);

    const rows = list.map((a) => {
      const v = bal.get(a.id) || 0;
      return `
        <div class="asset-row">
          <span class="nm">${esc(a.name)}</span>
          <span class="am ${v < 0 ? 'minus' : ''}">${wonUnit(v)}</span>
        </div>`;
    }).join('');

    return `
      <div class="group-head">
        ${esc(g.name)}
        <span style="float:right" class="${sum < 0 ? 'expense' : ''}">${wonUnit(sum)}</span>
      </div>${rows}`;
  }).join('');

  view.innerHTML = html || '<div class="empty"><span class="big">🐱</span>자산이 없습니다.</div>';
}

export function assetsSummary(allTxs) {
  const s = calc.assetSummary(allTxs);
  return [
    { cap: '자산', val: s.asset, cls: 'income' },
    { cap: '부채', val: s.debt, cls: 'expense' },
    { cap: '합계', val: s.net, cls: 'net' },
  ];
}
