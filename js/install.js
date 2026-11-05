// 앱 설치를 앱 안에서 처리한다.
//
// 브라우저 메뉴로 설치하게 두면 안 된다. 메뉴 이름이 크롬 버전마다 다르고
// (홈 화면에 추가 / 설치 및 바로가기), 바로가기를 한 번 만들면 브라우저가
// '설치됨'으로 기록해 진짜 설치를 막는다. 그 기록을 지우려면 사이트 데이터를
// 지워야 하는데, Daddy 앱들이 같은 주소를 쓰므로 다른 앱까지 날아간다.
//
// beforeinstallprompt 를 붙잡아 두었다가 우리 버튼으로 띄우면 그 길을 아예 피한다.

let deferred = null;
let installed = false;
const listeners = [];

const notify = () => listeners.forEach((fn) => fn());

// 상태가 바뀌면 알려 준다. 설치 띠가 이걸 보고 나타나거나 사라진다.
export function onInstallChange(fn) {
  listeners.push(fn);
  return fn;
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  notify();
});

window.addEventListener('appinstalled', () => {
  deferred = null;
  installed = true;
  notify();
});

// 설치된 앱으로 실행 중인가
export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;
}

export function canInstall() {
  return !!deferred;
}

export function installState() {
  if (isStandalone()) return 'standalone';
  if (installed) return 'installed';
  if (deferred) return 'ready';
  return 'unavailable';
}

// 설치창을 띄운다. 돌려주는 값은 'accepted' | 'dismissed' | 'unavailable'
export async function promptInstall() {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null;
  e.prompt();
  try {
    const { outcome } = await e.userChoice;
    if (outcome !== 'accepted') deferred = e; // 거절하면 다시 쓸 수 있게 둔다
    notify();
    return outcome;
  } catch (_) {
    return 'dismissed';
  }
}
