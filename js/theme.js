// 화면 모드(다크 / 라이트).
//
// 설정은 IndexedDB 가 아니라 localStorage 에 둔다. IndexedDB 는 비동기라 읽기 전에
// 첫 화면이 다크로 그려졌다가 바뀌는 깜빡임이 생긴다. index.html 의 머리 스크립트가
// 같은 키를 읽어 그리기 전에 적용한다(키 이름을 바꾸면 그쪽도 같이 바꾼다).
// localStorage 는 Daddy 앱들이 같은 주소를 쓰므로 앱 이름을 앞에 붙인다.

const KEY = 'daddy-ledger.theme';
export const MODES = ['dark', 'light'];

export function getTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return MODES.includes(v) ? v : 'dark';
  } catch (_) {
    return 'dark';
  }
}

// 상태 표시줄 색(theme-color)도 바탕에 맞춘다.
export function applyTheme(mode = getTheme()) {
  document.documentElement.dataset.theme = mode;
  const bar = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && bar) meta.setAttribute('content', bar);
}

export function setTheme(mode) {
  if (!MODES.includes(mode)) return;
  try { localStorage.setItem(KEY, mode); } catch (_) { /* 저장 못 해도 지금 화면에는 적용한다 */ }
  applyTheme(mode);
}
