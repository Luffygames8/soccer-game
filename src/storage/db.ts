import type { GameState } from '../sim/types';
import { NewerSaveError, parseSave, serialize } from '../sim/save';
import { SCHEMA } from '../sim/generate';

/** The two-league test world has a database of its own, so it can never touch a real career. */
export type Store = 'career' | 'two-league';
const DB: Record<Store, string> = { career: 'football-annual', 'two-league': 'football-annual-two-league' };
const storeFor = (state: GameState): Store => (state.fixtureMode === 'two-league' ? 'two-league' : 'career');
const STORE = 'career';
/** A parked change is filed under the save version that wrote it, so an older build can never write over a newer one's. */
const parkedKey = `pending:${SCHEMA}`;
const version = (key: IDBValidKey) => /^pending:(\d+)$/.exec(String(key))?.[1];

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
  tx.objectStore(STORE).put(text, parkedKey);
  tx.commit?.();
}

/**
 * Current save and previous save change in one transaction: both or neither. What is there is read first: only a
 * save that passes validation becomes the backup, a damaged one is set aside, and nothing is written over a save,
 * current or parked, from a newer version of the game. Without `text`, finishes a change an earlier page parked.
 */
function promote(db: IDBDatabase, which: Store, text?: string): Promise<void> {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let refused: Error | null = null;
  const refuse = () => { refused = new NewerSaveError('A newer version of the game has saved this career. Reload to update.'); };
  const keys = store.getAllKeys();
  keys.onsuccess = () => {
    const parked = keys.result.filter((k) => version(k) !== undefined).sort((a, b) => Number(version(b)) - Number(version(a)));
    if (parked.some((k) => Number(version(k)) > SCHEMA)) return refuse();
    const waiting = parked.length ? store.get(parked[0]) : null;
    const prior = store.get('current');
    prior.onsuccess = () => {
      const current = prior.result as string | undefined;
      const left = waiting?.result as string | undefined;
      const next = text ?? (left !== undefined && inspect(which, left) === 'valid' ? left : undefined);
      const found = inspect(which, current);
      for (const k of parked) store.delete(k);
      if (found === 'newer') return refuse();
      if (next === undefined) return;
      if (found === 'valid') store.put(current, 'backup');
      if (found === 'damaged') store.put(current, 'damaged');
      store.put(next, 'current');
    };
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

/** Both saves and any parked change (the newest version's first), read together in one transaction. */
function pair(which: Store): Promise<{ current?: string; backup?: string; parked?: { version: number; text: string } }> {
  return connected(which, (db) => {
    const tx = db.transaction(STORE);
    const store = tx.objectStore(STORE);
    const current = store.get('current'), backup = store.get('backup'), keys = store.getAllKeys();
    let at = 0, text: IDBRequest | undefined;
    keys.onsuccess = () => {
      at = Math.max(0, ...keys.result.map((k) => Number(version(k) ?? 0)));
      if (at) text = store.get(`pending:${at}`);
    };
    return committed(tx).then(() => ({ current: current.result, backup: backup.result, parked: text && { version: at, text: text.result as string } }));
  });
}

/** The stored text exactly as it is, so a career that will not open can still be exported. */
export async function rawCareer(which: Store = 'career'): Promise<string | null> {
  const { current, backup } = await pair(which);
  return current === undefined ? null : JSON.stringify({ current, backup: backup ?? null });
}

/** Reads only, unless the last page left a change unfinished: opening a career otherwise changes nothing. */
export async function loadCareer(which: Store = 'career'): Promise<{ state: GameState | null; warning: string | null }> {
  let { current, backup, parked } = await pair(which);
  if (parked) {
    // A newer version's parked change is left exactly where it is, like a newer current save.
    if (parked.version > SCHEMA) throw new NewerSaveError('A newer version of the game has saved this career. Reload to update.');
    // A newer current save refuses this and is reported below; any other failure leaves the change parked.
    await connected(which, (db) => promote(db, which)).catch(() => {});
    ({ current, backup, parked } = await pair(which));
    if (parked && inspect(which, current) !== 'newer' && inspect(which, parked.text) === 'valid') {
      return { state: parseSave(parked.text), warning: 'Your last change could not be saved yet.' };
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
