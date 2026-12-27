import type { GameState } from '../sim/types';
import { NewerSaveError, parseSave, serialize } from '../sim/save';

/** The two-league test world has a database of its own, so it can never touch a real career. */
export type Store = 'career' | 'two-league';
const DB: Record<Store, string> = { career: 'football-annual', 'two-league': 'football-annual-two-league' };
const storeFor = (state: GameState): Store => (state.fixtureMode === 'two-league' ? 'two-league' : 'career');
const STORE = 'career';

/** The save this session last read or wrote successfully, so it need not be re-checked on every action. */
const trusted: Partial<Record<Store, string>> = {};

function open(which: Store): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB[which], 1);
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

function inspect(which: Store, text: string | undefined): 'valid' | 'damaged' | 'newer' | 'absent' {
  if (text === undefined) return 'absent';
  if (text === trusted[which]) return 'valid';
  try { parseSave(text); return 'valid'; } catch (e) { return e instanceof NewerSaveError ? 'newer' : 'damaged'; }
}

/**
 * Current save and previous save change in one transaction: both or neither.
 * Only a save that passes validation becomes the backup; a damaged one is set aside, and a save
 * from a newer version of the game is never overwritten.
 */
export async function writeCareer(state: GameState): Promise<void> {
  const text = serialize(state);
  // Never store what a reload would refuse: the last good save and its backup stay as they are.
  parseSave(text);
  const which = storeFor(state);
  const db = await open(which);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      let refused: Error | null = null;
      const prior = store.get('current');
      prior.onsuccess = () => {
        const current = prior.result as string | undefined;
        const found = inspect(which, current);
        if (found === 'newer') {
          refused = new NewerSaveError('A newer version of the game has saved this career. Reload to update.');
          tx.abort();
          return;
        }
        if (found === 'valid') store.put(current, 'backup');
        if (found === 'damaged') store.put(current, 'damaged');
        store.put(text, 'current');
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(refused ?? tx.error);
      tx.onabort = () => reject(refused ?? tx.error);
    });
    trusted[which] = text;
  } finally {
    db.close();
  }
}

/** The stored text exactly as it is, so a career that will not open can still be exported. */
export async function rawCareer(which: Store = 'career'): Promise<string | null> {
  const db = await open(which);
  const [current, backup] = [await read(db, 'current'), await read(db, 'backup')];
  db.close();
  return current === undefined ? null : JSON.stringify({ current, backup: backup ?? null });
}

/** Reads only. Opening a career changes nothing on the device. */
export async function loadCareer(which: Store = 'career'): Promise<{ state: GameState | null; warning: string | null }> {
  const db = await open(which);
  const [current, backup] = [await read(db, 'current'), await read(db, 'backup')];
  db.close();
  if (current === undefined) return { state: null, warning: null };
  try {
    const state = parseSave(current);
    trusted[which] = current;
    return { state, warning: null };
  } catch (e) {
    // A newer save must be left alone rather than replaced with the older backup.
    if (backup !== undefined && !(e instanceof NewerSaveError)) {
      try { return { state: parseSave(backup), warning: `${(e as Error).message}. Restored the previous save.` }; } catch { /* fall through */ }
    }
    throw e;
  }
}

/** Throw away the test world, the only store that may be deleted: one from another version cannot be written over. */
export function resetTestWorld(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB['two-league']);
    req.onsuccess = () => { delete trusted['two-league']; resolve(); };
    req.onerror = () => reject(req.error);
  });
}
