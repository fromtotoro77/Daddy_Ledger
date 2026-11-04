// 공통 유틸 - 날짜, 금액, 식별자, DOM

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export const pad2 = (n) => String(n).padStart(2, '0');

export function ymd(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function hm(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

export function monthBounds(y, m) {
  return [`${y}-${pad2(m)}-01`, `${y}-${pad2(m)}-${pad2(daysInMonth(y, m))}`];
}

export function shiftMonth(y, m, delta) {
  const d = new Date(y, m - 1 + delta, 1);
  return [d.getFullYear(), d.getMonth() + 1];
}

// 1,234 / -1,234 형태. 금액은 항상 정수(원)로 다룬다.
export const won = (n) => {
  const v = Math.round(n);
  return (v < 0 ? '-' : '') + Math.abs(v).toLocaleString('ko-KR');
};

export const wonUnit = (n) => won(n) + '원';

// 달력처럼 칸이 좁은 곳에서 쓰는 짧은 표기. 1,234,567 -> 123만
export function wonShort(n) {
  const v = Math.abs(Math.round(n));
  const sign = n < 0 ? '-' : '';
  if (v < 10000) return sign + v.toLocaleString('ko-KR');
  if (v < 100000000) {
    const m = v / 10000;
    return sign + (m < 100 ? m.toFixed(1).replace(/\.0$/, '') : Math.round(m)) + '만';
  }
  return sign + (v / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
}

// '13:05' -> '오후 1:05'
export function ampm(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const label = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${label} ${h12}:${pad2(m)}`;
}

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export const nowIso = () => new Date().toISOString();

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function el(sel) {
  return document.querySelector(sel);
}

export function els(sel) {
  return Array.from(document.querySelectorAll(sel));
}

// 목록을 다시 그려도 스크롤 위치가 튀지 않게 한다.
export function keepScroll(node, render) {
  const top = node.scrollTop;
  render();
  node.scrollTop = top;
}
