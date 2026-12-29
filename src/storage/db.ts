import type { GameState } from '../sim/types';
import { NewerSaveError, parseSave, serialize } from '../sim/save';

/** The two-league test world has a database of its own, so it can never touch a real career. */
export type Store = 'career' | 'two-league';
const DB: Record<Store, string> = { career: 'football-annual', 'two-league': 'football-annual-two-league' };
const storeFor = (state: GameState): Store => (state.fixtureMode === 'two-league' ? 'two-league' : 'career');
const STORE = 'career';

/** The save this session last read or wrote successfully, so it need not be re-checked on every action. */
const trusted: Partial<Record<Store, string>> = {};

/**
 * One connection per store, kept. With it ready, a write starts its transaction in the same task as the change
 * that made it, so a reload straight afterwards cannot get in first. `factory` notices a replaced database engine.
 */
type Link = { factory: IDBFactory; db?: IDBDatabase; opening: Promise<IDBDatabase> };
const links: Partial<Record<Store, Link>> = {};

function drop(which: Store, link: Link | undefined): void {
  if (link && links[which] === link) delete links[which];
  link?.db?.close();
}

function open(which: Store): Promise<IDBDatabase> {
  const held = links[which];
  if (held?.factory === indexedDB) return held.opening;
  const link: Link = { factory: indexedDB, opening: undefined! };
  links[which] = link;
  link.opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB[which], 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      link.db = db;
      // Closed by the browser, or wanted by another tab: the next use opens a fresh one.
      db.onclose = db.onversionchange = () => drop(which, link);
      resolve(db);
    };
    req.onerror = () => { drop(which, link); reject(req.error); };
  });
  return link.opening;
}

/**
 * Run `use` on the store's connection, at once when it is already open. A connection that has died without
 * saying so throws as the transaction is made; it is replaced once. Calls stay in the order they were made.
 */
function connected<T>(which: Store, use: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const link = links[which];
  if (link?.db && link.factory === indexedDB) {
    let done: Promise<T>;
    try { done = use(link.db); } catch { drop(which, link); return open(which).then(use); }
    return done;
  }
  return open(which).then(use);
}

function inspect(which: Store, text: string | undefined): 'valid' | 'damaged' | 'newer' | 'absent' {
  if (text === undefined) return 'absent';
  if (text === trusted[which]) return 'valid';
  try { parseSave(text); return 'valid'; } catch (e) { return e instanceof NewerSaveError ? 'newer' : 'damaged'; }
}

/** Resolves when the browser says the transaction is on the device, and only then. */
function committed(tx: IDBTransaction, refused: () => Error | null = () => null): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => (refused() ? reject(refused()) : resolve());
    tx.onerror = tx.onabort = () => reject(refused() ?? tx.error ?? new Error('The save was interrupted'));
  });
}

/**
 * The change goes to a place of its own, put and committed with no answer awaited: a reload that follows at once
 * cannot stop it, and nothing already stored is touched. `promote` then makes it the current save.
 */
function park(db: IDBDatabase, text: string): void {
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(text, 'pending');
  tx.commit?.();
}

/**
 * Current save and previous save change in one transaction: both or neither. The current save is read first:
 * only one that passes validation becomes the backup, a damaged one is set aside, and one from a newer version
 * of the game is never overwritten. Without `text`, finishes a change an earlier page parked and did not finish.
 */
function promote(db: IDBDatabase, which: Store, text?: string): Promise<void> {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let refused: Error | null = null;
  const parked = store.get('pending');
  const prior = store.get('current');
  prior.onsuccess = () => {
    const current = prior.result as string | undefined;
    const waiting = parked.result as string | undefined;
    const next = text ?? (waiting !== undefined && inspect(which, waiting) === 'valid' ? waiting : undefined);
    const found = inspect(which, current);
    store.delete('pending');
    if (found === 'newer') {
      refused = new NewerSaveError('A newer version of the game has saved this career. Reload to update.');
      return;
    }
    if (next === undefined) return;
    if (found === 'valid') store.put(current, 'backup');
    if (found === 'damaged') store.put(current, 'damaged');
    store.put(next, 'current');
  };
  return committed(tx, () => refused);
}

export async function writeCareer(state: GameState): Promise<void> {
  const text = serialize(state);
  // Never store what a reload would refuse: the last good save and its backup stay as they are.
  parseSave(text);
  const which = storeFor(state);
  try {
    await connected(which, (db) => {
      park(db, text);
      return promote(db, which, text);
    });
  } catch (e) {
    // The connection may be what failed, without saying so: the next try opens a fresh one.
    if (!(e instanceof NewerSaveError)) drop(which, links[which]);
    throw e;
  }
  trusted[which] = text;
}

/** Both saves and any parked change, read together in one transaction. */
function pair(which: Store): Promise<(string | undefined)[]> {
  return connected(which, (db) => {
    const store = db.transaction(STORE).objectStore(STORE);
    const get = (key: string) => new Promise<string | undefined>((resolve, reject) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
    return Promise.all([get('current'), get('backup'), get('pending')]);
  });
}

/** The stored text exactly as it is, so a career that will not open can still be exported. */
export async function rawCareer(which: Store = 'career'): Promise<string | null> {
  const [current, backup] = await pair(which);
  return current === undefined ? null : JSON.stringify({ current, backup: backup ?? null });
}

/** Reads only, unless the last page left a change unfinished: opening a career otherwise changes nothing. */
export async function loadCareer(which: Store = 'career'): Promise<{ state: GameState | null; warning: string | null }> {
  let [current, backup, waiting] = await pair(which);
  if (waiting !== undefined) {
    // A newer save refuses this and is reported below; any other failure leaves the change parked for next time.
    await connected(which, (db) => promote(db, which)).catch(() => {});
    [current, backup, waiting] = await pair(which);
    if (waiting !== undefined && inspect(which, current) !== 'newer' && inspect(which, waiting) === 'valid') {
      return { state: parseSave(waiting), warning: 'Your last change could not be saved yet.' };
    }
  }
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
  drop('two-league', links['two-league']);
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB['two-league']);
    req.onsuccess = () => { delete trusted['two-league']; resolve(); };
    req.onerror = () => reject(req.error);
  });
}
