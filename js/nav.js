// 안드로이드 뒤로가기로 겹침 화면을 닫기 위한 장치.
// 이게 없으면 등록 중에 뒤로가기를 누르면 앱이 그냥 종료되어 입력이 날아간다.
//
// 주의해서 다룰 것:
//  - history.back()은 비동기다. 되돌아가기가 끝나기 전에 pushState를 하면
//    히스토리가 어긋나고, 결국 앱의 첫 항목보다 더 뒤로 가서 페이지를 떠나게 된다.
//    (저장 직후 화면이 about:blank로 날아가는 증상이 이것이었다.)
//    그래서 push/pop을 큐에 넣어 한 번에 하나씩만 처리한다.
//  - 우리가 넣은 항목(state.sheet)이 아닐 때는 절대 back()을 부르지 않는다.
//    이게 페이지를 떠나지 않게 막는 마지막 안전장치다.

const STATE = 'ab-sheet';

let depth = 0;
let busy = false;
let programmatic = false;
let timer = null;
const queue = [];
const closers = [];

// 나중에 등록한 것일수록 바깥쪽(먼저 닫혀야 할) 화면이다.
export function registerCloser(fn) {
  closers.push(fn);
}

export function pushSheet() {
  queue.push('push');
  pump();
}

export function popSheet() {
  queue.push('pop');
  pump();
}

function pump() {
  if (busy || !queue.length) return;
  const op = queue.shift();

  if (op === 'push') {
    depth++;
    history.pushState({ [STATE]: depth }, '');
    next();
    return;
  }

  // pop: 우리가 넣은 항목일 때만 되돌아간다.
  if (depth <= 0 || !history.state || !history.state[STATE]) {
    depth = Math.max(0, depth - 1);
    next();
    return;
  }

  depth--;
  busy = true;
  programmatic = true;
  // popstate가 오지 않는 경우에도 멈춰 있지 않게 한다.
  timer = setTimeout(release, 600);
  history.back();
}

function next() {
  setTimeout(pump, 0);
}

function release() {
  clearTimeout(timer);
  timer = null;
  programmatic = false;
  busy = false;
  next();
}

window.addEventListener('popstate', () => {
  if (programmatic) { release(); return; }

  // 사용자가 누른 뒤로가기 -> 가장 바깥 화면을 닫는다.
  if (depth > 0) {
    depth--;
    for (let i = closers.length - 1; i >= 0; i--) {
      if (closers[i]()) break;
    }
  }
});
