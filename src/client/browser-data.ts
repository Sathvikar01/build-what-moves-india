import { workspaceView } from "../domain/workspace";
import type { Account } from "../domain/operations";
import { allowBrowserTest } from "./browser-session";
import { emptyOperations, type Operations } from "../domain/operations";

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!allowBrowserTest) return reject(Error("Browser testing is disabled."));
    const req = indexedDB.open("vmh-browser-test", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("workspace");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Serialize edits across tabs. Only IndexedDB requests and synchronous domain
// calculations run during this transaction, never a fetch or a timer.
export async function transaction<T>(write: boolean, work: (store: IDBObjectStore) => Promise<T>) {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("workspace", write ? "readwrite" : "readonly");
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? Error("Browser storage is unavailable."));
      work(tx.objectStore("workspace")).then(
        (value) => {
          result = value;
        },
        (err) => {
          reject(err);
          tx.abort();
        },
      );
    });
  } finally {
    db.close();
  }
}

export function read<T>(store: IDBObjectStore, key: string) {
  return new Promise<T | undefined>((resolve, reject) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readState(store: IDBObjectStore) {
  const now = new Date().toISOString();
  const state = (await read<Operations>(store, "state")) ?? emptyOperations(now);
  state.now = now;
  return state;
}
export async function clearTestData() {
  await transaction(true, async (store) => {
    store.clear();
  });
}
export async function savePhoto(photo: File) {
  const id = crypto.randomUUID();
  const bytes = await photo.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(".");
  await transaction(true, async (store) => {
    store.put(photo, id);
    store.put(hash, "hash:" + id);
  });
  return id;
}
export function getPhoto(id: string) {
  return transaction(false, (store) => read<Blob>(store, id));
}
export function browserSnapshot(user: Account) {
  return transaction(false, async (store) => {
    const state = await readState(store);
    if (user.role === "collector") {
      const ids = new Set(state.route.routes[0]?.stops.map((s) => s.workId));
      state.reports = state.reports.filter((r) => ids.has(r.id));
      state.signals = state.signals.filter((r) => ids.has(r.id));
      state.proofs = state.proofs.filter((p) => ids.has(p.reportId));
      state.events = [];
    }
    return workspaceView(state, user);
  });
}
