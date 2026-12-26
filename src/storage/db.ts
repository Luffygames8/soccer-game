import type { GameState } from '../sim/types';
import { parseSave, serialize } from '../sim/save';

const DB = 'football-annual';
const STORE = 'career';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function read(db: IDBDatabase, key: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as string | undefined);
    req.onerror = () => reject(req.error);
  });
}

/** Current save and previous save change in one transaction: both or neither. */
export async function writeCareer(state: GameState): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const prior = store.get('current');
    prior.onsuccess = () => {
      if (prior.result) store.put(prior.result, 'backup');
      store.put(serialize(state), 'current');
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

export async function loadCareer(): Promise<{ state: GameState | null; warning: string | null }> {
  const db = await open();
  const [current, backup] = [await read(db, 'current'), await read(db, 'backup')];
  db.close();
  if (!current) return { state: null, warning: null };
  try {
    return { state: parseSave(current), warning: null };
  } catch (e) {
    const why = (e as Error).message;
    // A newer save must be left alone rather than replaced with the older backup.
    if (backup && !why.includes('newer version')) {
      try { return { state: parseSave(backup), warning: `${why}. Restored the previous save.` }; } catch { /* fall through */ }
    }
    throw e;
  }
}
