// 겹침 화면(모달)과 토스트. 화면마다 따로 만들지 않고 여기 하나만 쓴다.

import { el } from './util.js';
import { pushSheet, popSheet } from './nav.js';

const modal = () => el('#modal');

export function openModal({ title, body, right = null, onClose = null }) {
  const m = modal();
  const wasHidden = m.hidden;
  m.innerHTML = '';

  const top = document.createElement('header');
  top.className = 'sheet-top';

  const back = document.createElement('button');
  back.className = 'icon-btn';
  back.textContent = '‹';
  back.setAttribute('aria-label', '뒤로');
  top.appendChild(back);

  const h = document.createElement('div');
  h.className = 'modal-title';
  h.textContent = title;
  top.appendChild(h);

  if (right) top.appendChild(right);
  else {
    const spacer = document.createElement('span');
    spacer.style.cssText = 'min-width:40px';
    top.appendChild(spacer);
  }

  const wrap = document.createElement('div');
  wrap.style.cssText = 'flex:1;overflow-y:auto;padding-bottom:24px';
  if (typeof body === 'string') wrap.innerHTML = body;
  else wrap.appendChild(body);

  m.appendChild(top);
  m.appendChild(wrap);
  m.hidden = false;
  // 이미 열려 있던 모달 위에 내용만 갈아끼운 경우는 뒤로가기 단계를 늘리지 않는다.
  if (wasHidden) pushSheet();

  const close = () => { closeModal(); if (onClose) onClose(); };
  back.addEventListener('click', close);
  return { root: m, body: wrap, close };
}

// silent=true 는 뒤로가기로 닫히는 경우. 이때는 history를 또 건드리지 않는다.
export function closeModal(silent = false) {
  const m = modal();
  if (m.hidden) return;
  m.hidden = true;
  m.innerHTML = '';
  if (!silent) popSheet();
}

export const modalOpen = () => !modal().hidden;

let toastTimer = null;

export function toast(msg) {
  const t = el('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}

// 되돌릴 수 없는 동작은 반드시 한 번 묻는다.
export function confirmAsk(message, okLabel = '확인') {
  return new Promise((resolve) => {
    const body = document.createElement('div');
    body.innerHTML = `
      <div style="padding:26px 20px;line-height:1.7;font-size:15px;white-space:pre-line">${message}</div>`;

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;padding:0 16px';
    const no = document.createElement('button');
    no.className = 'btn-wide';
    no.style.cssText = 'margin:0;flex:1';
    no.textContent = '취소';
    const yes = document.createElement('button');
    yes.className = 'btn-wide accent';
    yes.style.cssText = 'margin:0;flex:1';
    yes.textContent = okLabel;
    row.appendChild(no);
    row.appendChild(yes);
    body.appendChild(row);

    const { close } = openModal({ title: '확인', body, onClose: () => resolve(false) });
    no.addEventListener('click', () => { closeModal(); resolve(false); });
    yes.addEventListener('click', () => { closeModal(); resolve(true); });
  });
}
