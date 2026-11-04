// 백업/복원. 데이터가 이 폰에만 있으므로 여기가 유일한 안전장치다.
// 공유 시트로 넘기면 Synology Drive·Gmail·드라이브 등 원하는 곳으로 보낼 수 있다.

import * as store from './store.js';
import { ymd } from './util.js';
import { toast } from './ui.js';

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

export async function exportBackup() {
  const payload = await store.exportAll();
  const name = `daddy-account-book-${stamp()}.json`;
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
