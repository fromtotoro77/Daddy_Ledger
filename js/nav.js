// 안드로이드 뒤로가기로 겹침 화면을 닫기 위한 장치.
// 이게 없으면 등록 중에 뒤로가기를 누르면 앱이 그냥 종료되어 입력이 날아간다.

let depth = 0;
let programmatic = false;
const closers = [];

// 나중에 등록한 것일수록 바깥쪽(먼저 닫혀야 할) 화면이다.
export function registerCloser(fn) {
  closers.push(fn);
}

export function pushSheet() {
  depth++;
  history.pushState({ sheet: depth }, '');
}

export function popSheet() {
  if (depth <= 0) return;
  depth--;
  programmatic = true;
  history.back();
}

window.addEventListener('popstate', () => {
  if (programmatic) { programmatic = false; return; }
  if (depth <= 0) return;
  depth--;
  for (let i = closers.length - 1; i >= 0; i--) {
    if (closers[i]()) break;
  }
});
