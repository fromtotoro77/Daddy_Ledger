// 더보기 탭: 분류 관리 / 자산 관리 / 설정 / 백업·복원

import * as store from './store.js';
import { APP_VERSION } from './version.js';
import { esc, uid, nowIso, won } from './util.js';
import { icon, ICON_NAMES } from './icons.js';
import { installState, promptInstall } from './install.js';
import { getTheme, setTheme } from './theme.js';
import { openManager as openRecurring } from './recurringui.js';
import { openModal, closeModal, toast, confirmAsk } from './ui.js';
import { exportBackup, importBackup } from './backup.js';

export function renderMore(view, ctx) {
  const last = store.settings().lastBackupAt;
  const lastText = last ? new Date(last).toLocaleDateString('ko-KR') : '없음';
  // 백업이 밀렸으면 오른쪽 글자를 바꾸고 포인트색을 준다. 줄이 움직이지는 않는다.
  const overdue = ctx.needsBackup;
  const backupRight = overdue
    ? '<span style="color:var(--point)">백업하세요</span> ›'
    : `마지막 ${lastText} ›`;

  // 설치는 브라우저 메뉴가 아니라 여기서 한다. 줄은 항상 같은 자리에 둔다.
  const INSTALL_TEXT = {
    standalone: '설치됨',
    installed: '설치됨',
    ready: '지금 설치',
    unavailable: '브라우저 메뉴에서',
  };
  const state = installState();

  view.innerHTML = `
    <button class="menu-row" data-go="install" ${state === 'ready' ? '' : 'disabled'}>
      ${icon('download')} 앱으로 설치
      <span class="rt">${INSTALL_TEXT[state]}${state === 'ready' ? ' ›' : ''}</span>
    </button>
    <button class="menu-row" data-go="cat">${icon('tag')} 분류 관리<span class="rt">›</span></button>
    <button class="menu-row" data-go="asset">${icon('card')} 자산 관리<span class="rt">›</span></button>
    <button class="menu-row" data-go="recur">${icon('repeat')} 반복 거래<span class="rt">${ctx.recurringCount ? ctx.recurringCount + '개 ' : ''}›</span></button>
    <div class="menu-row">${icon('moon')} 화면 모드
      <div class="theme-seg" role="radiogroup" aria-label="화면 모드">
        ${[['dark', '다크'], ['light', '라이트']].map(([m, label]) => `
          <button type="button" role="radio" data-theme-mode="${m}"
            class="${getTheme() === m ? 'is-on' : ''}" aria-checked="${getTheme() === m}">${label}</button>`).join('')}
      </div></div>
    <button class="menu-row" data-go="pref">${icon('settings')} 설정<span class="rt">›</span></button>
    <button class="menu-row" data-go="backup">${icon('download')} 백업 / 복원<span class="rt">${backupRight}</span></button>
    <div class="menu-row" style="color:var(--muted);font-size:13px">
      Daddy Ledger<span style="color:var(--name);margin-left:8px;letter-spacing:1px">to yeri</span>
      <span class="rt">v${APP_VERSION}</span></div>
    <div style="padding:18px 16px;color:var(--dim);font-size:12.5px;line-height:1.75">
      데이터는 이 기기 안에만 저장됩니다.<br>
      앱을 지우거나 브라우저 저장 데이터를 삭제하면 함께 사라지므로<br>
      가끔 백업을 내보내 두세요.
    </div>`;

  // 누르는 즉시 바뀐다. 색은 CSS 변수만 바뀌므로 화면을 다시 그릴 필요가 없다.
  view.querySelectorAll('[data-theme-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      setTheme(b.dataset.themeMode);
      view.querySelectorAll('[data-theme-mode]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('is-on', on);
        x.setAttribute('aria-checked', String(on));
      });
    });
  });

  view.querySelectorAll('[data-go]').forEach((n) => {
    n.addEventListener('click', () => {
      const go = n.dataset.go;
      if (go === 'install') return onInstall(ctx.reload);
      if (go === 'cat') openCategoryManager(ctx.reload);
      if (go === 'recur') openRecurring(ctx.reload);
      if (go === 'asset') openAssetManager(ctx.reload);
      if (go === 'pref') openPrefs(ctx.reload);
      if (go === 'backup') openBackup(ctx.reload);
    });
  });
}

/* ---------- 설치 ---------- */

async function onInstall(reload) {
  const r = await promptInstall();
  if (r === 'accepted') {
    toast('설치했습니다. 홈 화면의 아이콘으로 여세요.');
    reload();
  } else if (r === 'unavailable') {
    toast('이 브라우저에서는 설치할 수 없습니다.');
  }
}

/* ---------- 분류 관리 ---------- */

function openCategoryManager(reload) {
  const body = document.createElement('div');
  let type = 'expense';

  const paint = () => {
    const list = store.categories(type);
    body.innerHTML = `
      <div class="subtabs" style="position:sticky;top:0;z-index:2">
        <button data-t="expense" class="${type === 'expense' ? 'is-on' : ''}">지출</button>
        <button data-t="income" class="${type === 'income' ? 'is-on' : ''}">수입</button>
      </div>
      ${list.map((c) => `
        <div class="list-row">
          ${icon(c.icon)}
          <span class="nm" style="${c.hidden ? 'color:var(--dim);text-decoration:line-through' : ''}">${esc(c.name)}</span>
          <button class="mini" data-edit="${c.id}">수정</button>
          <button class="mini ${c.hidden ? '' : 'danger'}" data-toggle="${c.id}">${c.hidden ? '복구' : '숨김'}</button>
        </div>`).join('')}
      <button class="btn-wide accent" data-add="1">분류 추가</button>
      <div style="padding:14px 16px;color:var(--dim);font-size:12.5px;line-height:1.7">
        이미 쓰인 분류를 지우면 과거 내역이 깨지므로, 삭제 대신 숨김으로 처리합니다.
      </div>`;

    body.querySelectorAll('[data-t]').forEach((n) => n.addEventListener('click', () => {
      type = n.dataset.t; paint();
    }));
    body.querySelectorAll('[data-edit]').forEach((n) => n.addEventListener('click', () => {
      editCategory(store.catById(n.dataset.edit), paint, reload);
    }));
    body.querySelectorAll('[data-toggle]').forEach((n) => n.addEventListener('click', async () => {
      const c = store.catById(n.dataset.toggle);
      c.hidden = !c.hidden;
      await store.saveCategory(c);
      paint(); reload();
    }));
    body.querySelector('[data-add]').addEventListener('click', () => {
      editCategory(null, paint, reload, type);
    });
  };

  paint();
  openModal({ title: '분류 관리', body });
}

function editCategory(cat, repaint, reload, type) {
  const isNew = !cat;
  const c = cat || {
    id: uid(), type, name: '', icon: 'tag',
    order: store.categories(type).length, hidden: false,
    createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };

  let picked = c.icon || 'tag';

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="form-row"><span>이름</span><input id="cName" maxlength="20" value="${esc(c.name)}" placeholder="분류 이름"></div>
    <div class="form-row" style="align-items:flex-start"><span>아이콘</span>
      <div class="icon-grid" id="cIcons">
        ${ICON_NAMES.map((n) => `
          <button class="icon-pick ${n === picked ? 'is-on' : ''}" data-ic="${n}">${icon(n, 22)}</button>`).join('')}
      </div>
    </div>
    <button class="btn-wide accent" id="cSave">저장</button>`;

  openModal({ title: isNew ? '분류 추가' : '분류 수정', body });

  body.querySelector('#cIcons').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ic]');
    if (!b) return;
    picked = b.dataset.ic;
    body.querySelectorAll('.icon-pick').forEach((n) => n.classList.toggle('is-on', n === b));
  });

  body.querySelector('#cSave').addEventListener('click', async () => {
    const name = body.querySelector('#cName').value.trim();
    if (!name) return toast('이름을 입력하세요.');
    c.name = name;
    c.icon = picked;
    await store.saveCategory(c);
    closeModal();
    repaint(); reload();
  });
}

/* ---------- 자산 관리 ---------- */

function openAssetManager(reload) {
  const body = document.createElement('div');

  const paint = () => {
    body.innerHTML = store.groups().map((g) => {
      const list = store.assets().filter((a) => a.groupId === g.id);
      return `
        <div class="group-head">${esc(g.name)}</div>
        ${list.map((a) => `
          <div class="list-row">
            <span class="nm" style="${a.hidden ? 'color:var(--dim);text-decoration:line-through' : ''}">
              ${esc(a.name)}<br><small style="color:var(--muted)">시작 잔액 ${won(a.opening || 0)}원</small>
            </span>
            <button class="mini" data-edit="${a.id}">수정</button>
            <button class="mini ${a.hidden ? '' : 'danger'}" data-toggle="${a.id}">${a.hidden ? '복구' : '숨김'}</button>
          </div>`).join('')}
        <button class="btn-wide" data-add="${g.id}">${esc(g.name)}에 추가</button>`;
    }).join('');

    body.querySelectorAll('[data-edit]').forEach((n) => n.addEventListener('click', () => {
      editAsset(store.assetById(n.dataset.edit), null, paint, reload);
    }));
    body.querySelectorAll('[data-toggle]').forEach((n) => n.addEventListener('click', async () => {
      const a = store.assetById(n.dataset.toggle);
      a.hidden = !a.hidden;
      await store.saveAsset(a);
      paint(); reload();
    }));
    body.querySelectorAll('[data-add]').forEach((n) => n.addEventListener('click', () => {
      editAsset(null, n.dataset.add, paint, reload);
    }));
  };

  paint();
  openModal({ title: '자산 관리', body });
}

function editAsset(asset, groupId, repaint, reload) {
  const isNew = !asset;
  const a = asset || {
    id: uid(), groupId, name: '', opening: 0,
    order: store.assets().length, hidden: false,
    createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null,
  };

  const body = document.createElement('div');
  body.innerHTML = `
    <div class="form-row"><span>이름</span><input id="aName" maxlength="20" value="${esc(a.name)}" placeholder="자산 이름"></div>
    <div class="form-row"><span>시작 잔액</span><input id="aOpen" type="number" inputmode="numeric" value="${a.opening || 0}"></div>
    <div style="padding:12px 16px;color:var(--dim);font-size:12.5px;line-height:1.7">
      시작 잔액은 가계부를 쓰기 시작한 시점의 잔액입니다.<br>
      카드는 보통 0으로 두면 됩니다.
    </div>
    <button class="btn-wide accent" id="aSave">저장</button>`;

  openModal({ title: isNew ? '자산 추가' : '자산 수정', body });

  body.querySelector('#aSave').addEventListener('click', async () => {
    const name = body.querySelector('#aName').value.trim();
    if (!name) return toast('이름을 입력하세요.');
    a.name = name;
    a.opening = Math.round(Number(body.querySelector('#aOpen').value) || 0);
    await store.saveAsset(a);
    closeModal();
    repaint(); reload();
  });
}

/* ---------- 설정 ---------- */

function openPrefs(reload) {
  const s = store.settings();
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="form-row"><span>첫 화면</span>
      <select id="pFirst">
        <option value="daily" ${s.firstLedgerTab === 'daily' ? 'selected' : ''}>일일</option>
        <option value="calendar" ${s.firstLedgerTab === 'calendar' ? 'selected' : ''}>달력</option>
      </select></div>
    <div class="form-row"><span>주 시작</span>
      <select id="pWeek">
        <option value="0" ${String(s.weekStart) === '0' ? 'selected' : ''}>일요일</option>
        <option value="1" ${String(s.weekStart) === '1' ? 'selected' : ''}>월요일</option>
      </select></div>
    <button class="btn-wide accent" id="pSave">저장</button>`;

  openModal({ title: '설정', body });

  body.querySelector('#pSave').addEventListener('click', async () => {
    await store.setSetting('firstLedgerTab', body.querySelector('#pFirst').value);
    await store.setSetting('weekStart', Number(body.querySelector('#pWeek').value));
    closeModal();
    toast('저장했습니다.');
    reload();
  });
}

/* ---------- 백업 ---------- */

function openBackup(reload) {
  const last = store.settings().lastBackupAt;
  const body = document.createElement('div');
  body.innerHTML = `
    <div style="padding:18px 16px 4px;color:var(--muted);font-size:13.5px;line-height:1.8">
      마지막 백업: ${last ? new Date(last).toLocaleString('ko-KR') : '없음'}<br><br>
      내보내기를 누르면 공유 화면이 열립니다. 거기서
      <b style="color:var(--text)">Synology Drive</b>를 고르면 NAS 폴더에,
      <b style="color:var(--text)">Gmail</b>을 고르면 메일로 보낼 수 있습니다.
    </div>

    <button class="btn-wide accent" id="bXlsxOut">엑셀로 내보내기</button>
    <button class="btn-wide" id="bXlsx">엑셀 파일 가져오기</button>
    <div style="padding:10px 16px 20px;color:var(--dim);font-size:12.5px;line-height:1.7">
      엑셀 파일 하나에 내역·반복 거래·메모·자산·분류·설정이 시트로 나뉘어 담깁니다.
      열어서 눈으로 볼 수 있고, 그대로 되돌릴 수도 있습니다.<br><br>
      가져오기는 지우지 않고 <b style="color:var(--muted)">덧붙입니다.</b>
      같은 파일을 두 번 넣어도 중복되지 않습니다.
      <b style="color:var(--muted)">다른 가계부 앱</b>이 내보낸 엑셀도 그대로 넣을 수 있습니다.
    </div>

    <div style="height:1px;background:var(--line);margin:0 16px"></div>

    <div style="padding:18px 16px 4px;color:var(--muted);font-size:13.5px;line-height:1.8">
      <b style="color:var(--text)">통째로 옮기기 (JSON)</b><br>
      기기를 바꿀 때 쓰는 방식입니다. 사람이 읽기는 어렵지만 하나도 빠뜨리지 않습니다.
    </div>
    <button class="btn-wide" id="bOut">전체 백업 내보내기</button>
    <button class="btn-wide" id="bIn">전체 백업 가져오기</button>
    <div style="padding:10px 16px 20px;color:var(--expense);font-size:12.5px;line-height:1.7">
      전체 백업을 가져오면 지금 이 기기의 내역이 모두 지워지고 파일의 내용으로 바뀝니다.
    </div>`;

  openModal({ title: '백업 / 복원', body });

  body.querySelector('#bXlsxOut').addEventListener('click', async () => {
    toast('엑셀 파일을 만드는 중…');
    const { exportXlsx } = await import('./backup.js');
    exportXlsx();
  });

  body.querySelector('#bXlsx').addEventListener('click', () => pickXlsx(reload));

  body.querySelector('#bOut').addEventListener('click', () => exportBackup());

  body.querySelector('#bIn').addEventListener('click', async () => {
    if (!await confirmAsk('지금 기기에 있는 내역이 모두 지워지고\n백업 파일의 내용으로 바뀝니다.\n\n계속할까요?', '복원')) return;
    importBackup(() => { closeModal(); reload(); });
  });
}

function pickXlsx(reload) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    toast('읽는 중…');
    try {
      const { importXlsx } = await import('./importxlsx.js');
      const r = await importXlsx(f);
      closeModal();
      reload();
      showImportResult(r);
    } catch (e) {
      toast('가져오지 못했습니다: ' + e.message);
    }
  });

  input.click();
}

function showImportResult(r) {
  const line = (k, v) => `<div class="kv"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="card" style="margin:16px 12px">
      ${line('파일에 있던 내역', `${r.total}건`)}
      ${line('새로 추가', `${r.added}건`)}
      ${line('이미 있어 건너뜀', `${r.duplicated}건`)}
      ${line('읽지 못해 건너뜀', `${r.skipped}건`)}
      ${r.recurrings || r.recurDuplicated || r.recurSkipped
    ? line('반복 거래', `추가 ${r.recurrings}건 · 건너뜀 ${r.recurDuplicated + r.recurSkipped}건`) : ''}
    </div>
    ${r.newCategories.length ? `<div style="padding:4px 20px 10px;color:var(--muted);font-size:13px;line-height:1.8">
      새로 만든 분류 ${r.newCategories.length}개<br>
      <span style="color:var(--dim)">${esc(r.newCategories.join(', '))}</span></div>` : ''}
    ${r.newAssets.length ? `<div style="padding:4px 20px 10px;color:var(--muted);font-size:13px;line-height:1.8">
      새로 만든 자산 ${r.newAssets.length}개<br>
      <span style="color:var(--dim)">${esc(r.newAssets.join(', '))}</span></div>` : ''}
    <div style="padding:10px 20px 20px;color:var(--dim);font-size:12.5px;line-height:1.7">
      새로 만든 분류의 아이콘과 자산의 시작 잔액은 더보기에서 고칠 수 있습니다.
    </div>`;

  openModal({ title: '가져오기 결과', body });
}
