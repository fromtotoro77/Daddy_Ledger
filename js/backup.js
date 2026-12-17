// 백업/복원. 데이터가 이 폰에만 있으므로 여기가 유일한 안전장치다.
// 공유 시트로 넘기면 Synology Drive·Gmail·드라이브 등 원하는 곳으로 보낼 수 있다.

import * as store from './store.js';
import * as db from './db.js';
import * as rec from './recurring.js';
import { ymd } from './util.js';
import { toast } from './ui.js';
import { buildXlsx } from './xlsxwrite.js';

const stamp = () => ymd(new Date()).replace(/-/g, '');

// 공유 시트를 먼저 시도하고, 안 되면 파일 내려받기로 넘어간다.
async function deliver(filename, text, mime) {
  const file = new File([text], filename, { type: mime });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
      // 공유가 실패하면 내려받기로 넘어간다.
    }
  }

  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

const TYPE_LABEL_X = { income: '수입', expense: '지출', transfer: '이체' };

// 사람이 읽을 수 있는 엑셀 백업. 거래·반복 거래·메모·자산·분류·설정을 시트로 나눈다.
// 이 파일 하나로 다시 복원할 수 있다.
export async function buildBackupXlsx() {
  const txs = (await store.allTx())
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));

  const assetName = (id) => store.assetById(id)?.name ?? '';
  const groupName = (a) => store.groupById(a.groupId)?.name ?? '';

  const ledger = [['날짜', '시간', '수입/지출', '분류', '자산', '내용', '메모', '금액']];
  for (const t of txs) {
    const asset = t.type === 'transfer'
      ? `${assetName(t.fromAssetId)} → ${assetName(t.toAssetId)}`
      : assetName(t.assetId);
    ledger.push([
      t.date, t.time, TYPE_LABEL_X[t.type] || t.type,
      store.catById(t.categoryId)?.name ?? '',
      asset, t.title || '', t.memo || '', t.amount,
    ]);
  }

  // 반복 거래 규칙. '마지막 생성일'이 있어야 복원 뒤 앱이 같은 거래를 다시 만들지 않는다.
  const recurRows = [['종류', '주기', '내용', '분류', '자산', '금액', '시간', '시작일', '종료일', '일시정지', '마지막 생성일', '메모']];
  for (const r of await rec.all()) {
    const asset = r.type === 'transfer'
      ? `${assetName(r.fromAssetId)} → ${assetName(r.toAssetId)}`
      : assetName(r.assetId);
    recurRows.push([
      TYPE_LABEL_X[r.type] || r.type, rec.describe(r), r.title || '',
      r.type === 'transfer' ? '' : (store.catById(r.categoryId)?.name ?? ''),
      asset, r.amount, r.time || '09:00', r.startDate, r.endDate || '',
      r.paused ? 'Y' : '', r.lastRunDate || '', r.memo || '',
    ]);
  }

  const memoRows = [['날짜', '제목', '내용']];
  for (const m of await store.memos()) memoRows.push([m.date, m.title || '', m.body || '']);

  const assetRows = [['그룹', '이름', '시작 잔액', '숨김']];
  for (const a of store.assets()) {
    assetRows.push([groupName(a), a.name, a.opening || 0, a.hidden ? 'Y' : '']);
  }

  const catRows = [['종류', '이름', '아이콘', '순서', '숨김']];
  for (const c of store.categories()) {
    catRows.push([c.type === 'income' ? '수입' : '지출', c.name, c.icon || 'tag', c.order ?? 0, c.hidden ? 'Y' : '']);
  }

  const s = store.settings();
  const setRows = [
    ['항목', '값'],
    ['가계부 첫 화면', s.firstLedgerTab === 'calendar' ? '달력' : '일일'],
    ['주 시작 요일', String(s.weekStart) === '1' ? '월요일' : '일요일'],
    ['내보낸 날짜', new Date().toLocaleString('ko-KR')],
    ['앱', 'Daddy Ledger'],
  ];

  return buildXlsx([
    { name: '내역', rows: ledger },
    { name: '반복', rows: recurRows },
    { name: '메모', rows: memoRows },
    { name: '자산', rows: assetRows },
    { name: '분류', rows: catRows },
    { name: '설정', rows: setRows },
  ]);
}

export async function exportXlsx() {
  const blob = await buildBackupXlsx();
  const name = `daddy-가계부-${stamp()}.xlsx`;
  const result = await deliverBlob(name, blob);
  if (result === 'cancelled') return;
  await store.setSetting('lastBackupAt', new Date().toISOString());
  toast(result === 'shared' ? '백업을 보냈습니다.' : `백업 파일을 저장했습니다. (${name})`);
}

async function deliverBlob(filename, blob) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export async function exportBackup() {
  const payload = await store.exportAll();
  const name = `daddy-ledger-${stamp()}.json`;
  const result = await deliver(name, JSON.stringify(payload), 'application/json');
  if (result === 'cancelled') return;
  await store.setSetting('lastBackupAt', new Date().toISOString());
  toast(result === 'shared' ? '백업을 보냈습니다.' : `백업 파일을 저장했습니다. (${name})`);
}

export function importBackup(onDone) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try {
      const payload = JSON.parse(await f.text());
      await store.importAll(payload, { replace: true });
      toast('복원했습니다.');
      onDone();
    } catch (e) {
      toast('복원에 실패했습니다: ' + e.message);
    }
  });
  input.click();
}

const TYPE_LABEL = { income: '수입', expense: '지출', transfer: '이체' };

export async function exportCsv(txs, from, to) {
  const rows = [['날짜', '시간', '종류', '분류', '자산', '내용', '메모', '금액']];

  for (const t of [...txs].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))) {
    const cat = store.catById(t.categoryId);
    const asset = t.type === 'transfer'
      ? `${store.assetById(t.fromAssetId)?.name ?? ''} → ${store.assetById(t.toAssetId)?.name ?? ''}`
      : (store.assetById(t.assetId)?.name ?? '');
    rows.push([
      t.date, t.time, TYPE_LABEL[t.type] || t.type,
      cat ? cat.name : '', asset, t.title || '', t.memo || '', String(t.amount),
    ]);
  }

  const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  // 엑셀이 한글을 깨뜨리지 않게 BOM을 붙인다.
  const name = `daddy-가계부-${from.replace(/-/g, '')}-${to.replace(/-/g, '')}.csv`;
  const result = await deliver(name, '﻿' + csv, 'text/csv');
  if (result === 'cancelled') return;
  toast(result === 'shared' ? '내역을 보냈습니다.' : `파일로 저장했습니다. (${name})`);
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
