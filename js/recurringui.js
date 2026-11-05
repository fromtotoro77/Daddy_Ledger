// 더보기 > 반복 거래 화면.
// 등록 화면처럼 숫자판을 쓰지 않는다. 자주 여는 곳이 아니라 설정 화면에 가깝다.

import * as store from './store.js';
import * as rec from './recurring.js';
import { esc, won, wonUnit, DOW } from './util.js';
import { icon } from './icons.js';
import { openModal, closeModal, toast, confirmAsk } from './ui.js';

const TYPE_LABEL = { expense: '지출', income: '수입', transfer: '이체' };

export async function openManager(reload) {
  const body = document.createElement('div');

  const paint = async () => {
    const rules = await rec.all();

    body.innerHTML = `
      ${rules.length ? rules.map(row).join('') : `
        <div class="empty"><span class="big">${icon('repeat', 40)}</span>
          매달 같은 금액이 나가는 것을 등록해 두면<br>앱을 열 때 자동으로 적힙니다.</div>`}
      <button class="btn-wide accent" data-add="1">반복 거래 추가</button>
      <div style="padding:14px 16px;color:var(--dim);font-size:12.5px;line-height:1.7">
        미리 만들어 두지 않고, 앱을 열 때 지난 날짜분만 적습니다.<br>
        적힌 내역을 지워도 다시 생기지 않습니다.
      </div>`;

    body.querySelectorAll('[data-edit]').forEach((n) => n.addEventListener('click', async () => {
      const r = (await rec.all()).find((x) => x.id === n.dataset.edit);
      if (r) openEditor(r, paint, reload);
    }));
    body.querySelector('[data-add]').addEventListener('click', () => {
      openEditor(rec.newRecurring(), paint, reload);
    });
  };

  await paint();
  openModal({ title: '반복 거래', body });
}

function row(r) {
  const next = rec.nextDate(r);
  const cat = store.catById(r.categoryId);
  const sign = r.type === 'income' ? '+' : r.type === 'expense' ? '−' : '';

  return `
    <button class="tx" data-edit="${r.id}">
      <span class="cat">${icon(r.type === 'transfer' ? 'transfer' : (cat ? cat.icon : 'tag'), 18)}
        <span>${esc(r.type === 'transfer' ? '이체' : (cat ? cat.name : '분류없음'))}</span></span>
      <span class="body">
        <span class="title">${esc(r.title || TYPE_LABEL[r.type])}</span>
        <span class="sub">${rec.describe(r)}${r.paused ? ' · 멈춤' : next ? ` · 다음 ${next.slice(5).replace('-', '월 ')}일` : ' · 끝남'}</span>
      </span>
      <span class="amt ${r.type === 'income' ? 'income' : r.type === 'expense' ? 'expense' : ''}">${sign}${won(r.amount)}원</span>
    </button>`;
}

function openEditor(rule, repaint, reload) {
  const isNew = !rule.lastRunDate && !rule.title && !rule.amount;
  const body = document.createElement('div');

  const paint = () => {
    const isTransfer = rule.type === 'transfer';
    const cats = store.visibleCategories(isTransfer ? 'expense' : rule.type);
    const assets = store.visibleAssets();
    const opt = (list, sel, val = (x) => x.id, label = (x) => x.name) => list
      .map((x) => `<option value="${val(x)}" ${val(x) === sel ? 'selected' : ''}>${esc(label(x))}</option>`)
      .join('');

    body.innerHTML = `
      <div class="form-row"><span>종류</span>
        <select id="rType">
          ${['expense', 'income', 'transfer'].map((t) =>
            `<option value="${t}" ${rule.type === t ? 'selected' : ''}>${TYPE_LABEL[t]}</option>`).join('')}
        </select></div>

      <div class="form-row"><span>금액</span>
        <input id="rAmount" type="number" inputmode="numeric" value="${rule.amount || ''}" placeholder="0"></div>

      ${isTransfer ? `
        <div class="form-row"><span>출금</span><select id="rFrom">${opt(assets, rule.fromAssetId)}</select></div>
        <div class="form-row"><span>입금</span><select id="rTo">${opt(assets, rule.toAssetId)}</select></div>`
      : `
        <div class="form-row"><span>분류</span><select id="rCat">${opt(cats, rule.categoryId)}</select></div>
        <div class="form-row"><span>자산</span><select id="rAsset">${opt(assets, rule.assetId)}</select></div>`}

      <div class="form-row"><span>내용</span>
        <input id="rTitle" maxlength="60" value="${esc(rule.title)}" placeholder="월세, 통신비 …"></div>
      <div class="form-row"><span>메모</span>
        <input id="rMemo" maxlength="200" value="${esc(rule.memo)}" placeholder="입력"></div>

      <div class="form-row"><span>주기</span>
        <select id="rFreq">
          <option value="monthly" ${rule.freq === 'monthly' ? 'selected' : ''}>매월</option>
          <option value="weekly" ${rule.freq === 'weekly' ? 'selected' : ''}>매주</option>
        </select></div>

      <div class="form-row"><span>${rule.freq === 'weekly' ? '요일' : '날짜'}</span>
        <select id="rDay">
          ${rule.freq === 'weekly'
            ? DOW.map((d, i) => `<option value="${i}" ${rule.day === i ? 'selected' : ''}>${d}요일</option>`).join('')
            : Array.from({ length: 31 }, (_, i) => i + 1)
                .map((d) => `<option value="${d}" ${rule.day === d ? 'selected' : ''}>${d}일</option>`).join('')}
        </select></div>

      <div class="form-row"><span>시각</span><input id="rTime" type="time" value="${rule.time || '09:00'}"></div>
      <div class="form-row"><span>시작일</span><input id="rStart" type="date" value="${rule.startDate}"></div>
      <div class="form-row"><span>종료일</span><input id="rEnd" type="date" value="${rule.endDate || ''}"></div>

      <div style="padding:10px 16px 0;color:var(--dim);font-size:12.5px;line-height:1.7">
        종료일을 비워 두면 계속 적힙니다. 31일을 고르면 그 달에 없는 경우 말일에 적힙니다.
      </div>

      <button class="btn-wide accent" id="rSave">저장</button>
      <button class="btn-wide" id="rPause">${rule.paused ? '다시 시작' : '잠시 멈춤'}</button>
      ${isNew ? '' : '<button class="btn-wide" id="rDel" style="color:var(--expense)">삭제</button>'}`;

    // 종류·주기가 바뀌면 아래 칸들이 달라지므로 다시 그린다
    body.querySelector('#rType').addEventListener('change', (e) => {
      collect();
      rule.type = e.target.value;
      rule.categoryId = null;
      paint();
    });
    body.querySelector('#rFreq').addEventListener('change', (e) => {
      collect();
      rule.freq = e.target.value;
      rule.day = rule.freq === 'weekly' ? 0 : 1;
      paint();
    });

    body.querySelector('#rSave').addEventListener('click', onSave);
    body.querySelector('#rPause').addEventListener('click', onPause);
    body.querySelector('#rDel')?.addEventListener('click', onDelete);
  };

  const val = (id) => body.querySelector(id)?.value ?? '';

  function collect() {
    rule.amount = Math.max(0, Math.round(Number(val('#rAmount')) || 0));
    rule.title = val('#rTitle').trim();
    rule.memo = val('#rMemo').trim();
    rule.time = val('#rTime') || '09:00';
    rule.startDate = val('#rStart') || rule.startDate;
    rule.endDate = val('#rEnd') || null;
    rule.day = Number(val('#rDay'));
    if (rule.type === 'transfer') {
      rule.fromAssetId = val('#rFrom') || null;
      rule.toAssetId = val('#rTo') || null;
      rule.categoryId = null;
      rule.assetId = null;
    } else {
      rule.categoryId = val('#rCat') || null;
      rule.assetId = val('#rAsset') || null;
      rule.fromAssetId = null;
      rule.toAssetId = null;
    }
  }

  async function onSave() {
    collect();
    if (!rule.amount) return toast('금액을 입력하세요.');
    if (rule.type === 'transfer') {
      if (!rule.fromAssetId || !rule.toAssetId) return toast('출금과 입금 자산을 고르세요.');
      if (rule.fromAssetId === rule.toAssetId) return toast('출금과 입금 자산이 같습니다.');
    } else if (!rule.categoryId || !rule.assetId) {
      return toast('분류와 자산을 고르세요.');
    }
    await rec.save(rule);
    closeModal();
    toast('저장했습니다. 앱을 열 때 자동으로 적힙니다.');
    await repaint();
    reload();
  }

  async function onPause() {
    collect();
    rule.paused = !rule.paused;
    await rec.save(rule);
    closeModal();
    toast(rule.paused ? '멈췄습니다.' : '다시 시작합니다.');
    await repaint();
  }

  async function onDelete() {
    if (!await confirmAsk('이 반복 거래를 삭제할까요?\n\n이미 적힌 내역은 그대로 남습니다.', '삭제')) return;
    await rec.remove(rule.id);
    closeModal();
    toast('삭제했습니다.');
    await repaint();
    reload();
  }

  paint();
  openModal({ title: isNew ? '반복 거래 추가' : '반복 거래', body });
}
