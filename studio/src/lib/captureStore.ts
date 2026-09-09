/** IndexedDB of uploaded screenshots, keyed by device then scene. */

const DB_NAME = "goldie-studio";
const STORE = "captures";
const memory = new Map<string, Blob>();

function keyOf(device: string, sceneId: string): string {
  return `${device}:${sceneId}`;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((done) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => done(req.result);
    req.onerror = () => done(null);
  });
}

export async function putCapture(device: string, sceneId: string, blob: Blob): Promise<string> {
  const key = keyOf(device, sceneId);
  memory.set(key, blob);
  const db = await openDb();
  if (db) {
    await new Promise<void>((done, fail) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(blob, key);
      tx.oncomplete = () => done();
      tx.onerror = () => fail(tx.error);
    }).catch(() => {
      /* private mode; the session still has the blob in memory */
    });
  }
  return URL.createObjectURL(blob);
}

export async function deleteCapture(device: string, sceneId: string): Promise<void> {
  const key = keyOf(device, sceneId);
  memory.delete(key);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((done) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => done();
    tx.onerror = () => done();
  });
}

export async function deleteSceneCaptures(sceneId: string): Promise<void> {
  const suffix = `:${sceneId}`;
  for (const key of [...memory.keys()]) {
    if (key.endsWith(suffix)) memory.delete(key);
  }
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((done) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (String(cursor.key).endsWith(suffix)) cursor.delete();
      cursor.continue();
    };
    tx.oncomplete = () => done();
    tx.onerror = () => done();
  });
}

/** Object URLs of every stored capture, grouped by device then scene. */
export async function loadAllCaptures(): Promise<Record<string, Record<string, string>>> {
  const out: Record<string, Record<string, string>> = {};
  const add = (key: string, blob: Blob) => {
    const split = key.indexOf(":");
    if (split <= 0) return;
    const device = key.slice(0, split);
    const sceneId = key.slice(split + 1);
    if (!out[device]) out[device] = {};
    out[device][sceneId] = URL.createObjectURL(blob);
  };
  for (const [key, blob] of memory) add(key, blob);
  const db = await openDb();
  if (!db) return out;
  await new Promise<void>((done) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const key = String(cursor.key);
      const blob = cursor.value as Blob;
      memory.set(key, blob);
      add(key, blob);
      cursor.continue();
    };
    tx.oncomplete = () => done();
    tx.onerror = () => done();
  });
  return out;
}
