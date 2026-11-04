// 엑셀(.xlsx) 최소 읽기. 외부 라이브러리를 쓰지 않는다.
// xlsx는 XML 몇 개를 담은 zip 파일이라, 브라우저의 DecompressionStream으로 풀 수 있다.

const td = new TextDecoder();

const u16 = (dv, p) => dv.getUint16(p, true);
const u32 = (dv, p) => dv.getUint32(p, true);

// zip 끝의 중앙 디렉터리 표지를 뒤에서부터 찾는다.
function findEocd(dv) {
  const floor = Math.max(0, dv.byteLength - 66000);
  for (let i = dv.byteLength - 22; i >= floor; i--) {
    if (u32(dv, i) === 0x06054b50) return i;
  }
  return -1;
}

function listEntries(buf) {
  const dv = new DataView(buf);
  const eocd = findEocd(dv);
  if (eocd < 0) throw new Error('엑셀 파일(.xlsx)이 아닙니다.');

  const count = u16(dv, eocd + 10);
  let p = u32(dv, eocd + 16);
  const out = new Map();

  for (let i = 0; i < count; i++) {
    if (u32(dv, p) !== 0x02014b50) break;
    const method = u16(dv, p + 10);
    const compSize = u32(dv, p + 20);
    const nameLen = u16(dv, p + 28);
    const extraLen = u16(dv, p + 30);
    const cmtLen = u16(dv, p + 32);
    const local = u32(dv, p + 42);
    const name = td.decode(new Uint8Array(buf, p + 46, nameLen));
    out.set(name, { method, compSize, local });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

async function readEntry(buf, e) {
  const dv = new DataView(buf);
  if (u32(dv, e.local) !== 0x04034b50) throw new Error('엑셀 파일이 손상됐습니다.');

  const nameLen = u16(dv, e.local + 26);
  const extraLen = u16(dv, e.local + 28);
  const start = e.local + 30 + nameLen + extraLen;
  const raw = new Uint8Array(buf, start, e.compSize);

  if (e.method === 0) return td.decode(raw);
  if (e.method !== 8) throw new Error('지원하지 않는 압축 방식입니다.');

  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return td.decode(await new Response(stream).arrayBuffer());
}

// 'C5' -> 2
function colIndex(ref) {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

// 엑셀의 날짜는 1899-12-30 부터 센 날짜 수다.
export function excelDate(serial) {
  const d = new Date(Math.round((serial - 25569) * 86400000));
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
  };
}

const parseXml = (text) => new DOMParser().parseFromString(text, 'application/xml');

function sheetRows(doc, shared) {
  const rows = [];
  doc.querySelectorAll('row').forEach((r) => {
    const cells = [];
    r.querySelectorAll('c').forEach((c) => {
      const at = colIndex(c.getAttribute('r') || '');
      const type = c.getAttribute('t');
      let v = '';

      if (type === 'inlineStr') {
        v = c.querySelector('is')?.textContent ?? '';
      } else {
        const raw = c.querySelector('v')?.textContent ?? '';
        if (type === 's') v = shared[Number(raw)] ?? '';
        else if (raw === '') v = '';
        else v = Number.isNaN(Number(raw)) ? raw : Number(raw);
      }

      cells[at >= 0 ? at : cells.length] = v;
    });
    rows.push(cells);
  });
  return rows;
}

// 모든 시트를 { 시트이름: 2차원 배열 } 로 돌려준다. 순서는 파일에 적힌 순서.
export async function readSheets(file) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('이 브라우저에서는 엑셀을 읽을 수 없습니다. 크롬을 써 주세요.');
  }

  const buf = await file.arrayBuffer();
  const entries = listEntries(buf);

  const shared = [];
  const ss = entries.get('xl/sharedStrings.xml');
  if (ss) {
    parseXml(await readEntry(buf, ss)).querySelectorAll('si').forEach((si) => {
      let s = '';
      si.querySelectorAll('t').forEach((t) => { s += t.textContent; });
      shared.push(s);
    });
  }

  // 시트 이름과 파일 경로를 이어 준다.
  const targets = new Map();
  const rels = entries.get('xl/_rels/workbook.xml.rels');
  if (rels) {
    parseXml(await readEntry(buf, rels)).querySelectorAll('Relationship').forEach((n) => {
      const t = n.getAttribute('Target') || '';
      targets.set(n.getAttribute('Id'), t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`);
    });
  }

  const out = new Map();
  const wb = entries.get('xl/workbook.xml');
  if (wb) {
    const list = [...parseXml(await readEntry(buf, wb)).querySelectorAll('sheet')];
    for (let i = 0; i < list.length; i++) {
      const name = list[i].getAttribute('name') || `시트${i + 1}`;
      const rid = list[i].getAttribute('r:id') || list[i].getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id',
      );
      const path = targets.get(rid) || `xl/worksheets/sheet${i + 1}.xml`;
      const e = entries.get(path);
      if (e) out.set(name, sheetRows(parseXml(await readEntry(buf, e)), shared));
    }
  }

  if (!out.size) {
    const key = [...entries.keys()].find((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k));
    if (!key) throw new Error('시트를 찾지 못했습니다.');
    out.set('시트1', sheetRows(parseXml(await readEntry(buf, entries.get(key))), shared));
  }

  return out;
}

// 첫 시트를 2차원 배열로 돌려준다.
export async function readSheet(file) {
  const sheets = await readSheets(file);
  return sheets.values().next().value;
}
