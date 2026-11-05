// IndexedDB 래퍼. 저장소는 폰 안에만 존재하므로 백업이 생명줄이다.

// 이름은 'daddy-account-book' 그대로 둔다. 앱 이름이 Daddy Ledger 로 바뀌었고
// 주소도 /Daddy_Ledger/ 로 옮겼지만, 이 이름을 바꾸면 폰이 빈 DB를 새로 열어
// 그동안의 기록이 사라진다. 화면에 드러나지 않는 이름이라 바꿀 이득이 없다.
const DB_NAME = 'daddy-account-book';
const DB_VERSION = 1;

export const S = {
  TX: 'transactions',
  CAT: 'categories',
  GROUP: 'assetGroups',
  ASSET: 'assets',
  BUDGET: 'budgets',
  RECUR: 'recurrings',
  MEMO: 'memos',
  SET: 'settings',
};

let dbp = null;

export function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(S.TX)) {
        const s = db.createObjectStore(S.TX, { keyPath: 'id' });
        s.createIndex('date', 'date');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains(S.CAT)) {
        const s = db.createObjectStore(S.CAT, { keyPath: 'id' });
        s.createIndex('type', 'type');
      }
      if (!db.objectStoreNames.contains(S.GROUP)) {
        db.createObjectStore(S.GROUP, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(S.ASSET)) {
        const s = db.createObjectStore(S.ASSET, { keyPath: 'id' });
        s.createIndex('groupId', 'groupId');
      }
      if (!db.objectStoreNames.contains(S.BUDGET)) {
        db.createObjectStore(S.BUDGET, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(S.RECUR)) {
        db.createObjectStore(S.RECUR, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(S.MEMO)) {
        const s = db.createObjectStore(S.MEMO, { keyPath: 'id' });
        s.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains(S.SET)) {
        db.createObjectStore(S.SET, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.onerror = () => reject(t.error);
    if (req) {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } else {
      t.oncomplete = () => resolve();
    }
  }));
}

export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const put = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));

export function putAll(store, values) {
  if (!values.length) return Promise.resolve();
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const os = t.objectStore(store);
    values.forEach((v) => os.put(v));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  }));
}

export function clearStore(store) {
  return run(store, 'readwrite', (s) => s.clear());
}

export async function clearAll() {
  for (const name of Object.values(S)) await clearStore(name);
}

// 브라우저가 저장소를 임의로 비우지 않도록 영구 보존을 요청한다.
export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (_) { /* 지원하지 않는 브라우저는 그냥 넘어간다 */ }
  return false;
}
