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
 * Every write stamps this tab's name in localStorage first. While the stamp is still ours, nothing else has written
 * since we last saw the current save, so the next write need not read it before replacing it.
 */
const tab = Math.random().toString(36).slice(2);
let stamps = 0;
const stampKey = (which: Store) => `${DB[which]}:written`;
/** Undefined where there is no localStorage: then every write reads first. */
function seen(which: Store): string | undefined {
  try { return localStorage.getItem(stampKey(which)) ?? ''; } catch { return undefined; }
}
function stamp(which: Store): string | undefined {
  try { const mine = `${tab}:${++stamps}`; localStorage.setItem(stampKey(which), mine); return mine; } catch { return undefined; }
}
/** The current save as this tab last saw or sent it, and the stamp at that moment. */
const sure: Partial<Record<Store, { text: string; stamp: string }>> = {};
const issued: Partial<Record<Store, number>> = {};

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
 * `late` says that other things may have happened while a connection was being opened.
 */
function connected<T>(which: Store, use: (db: IDBDatabase, late: boolean) => Promise<T>): Promise<T> {
  const later = () => open(which).then((db) => use(db, true));
  const link = links[which];
  if (link?.db && link.factory === indexedDB) {
    let tx: Promise<T>;
    try { tx = use(link.db, false); } catch { drop(which, link); return later(); }
    return tx;
  }
  return later();
}

function inspect(which: Store, text: string | undefined): 'valid' | 'damaged' | 'newer' | 'absent' {
  if (text === undefined) return 'absent';
  if (text === trusted[which]) return 'valid';
  try { parseSave(text); return 'valid'; } catch (e) { return e instanceof NewerSaveError ? 'newer' : 'damaged'; }
}

/** Resolves when the browser says the transaction is on the device, and only then. */
function committed(tx: IDBTransaction, refused: () => Error | null = () => null): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(refused() ?? tx.error ?? new Error('The save was interrupted'));
  });
}

/** Read the current save, then decide what may become the backup. For a first write, or after anything else wrote. */
function careful(db: IDBDatabase, which: Store, text: string): Promise<void> {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let refused: Error | null = null;
  const prior = store.get('current');
  prior.onsuccess = () => {
    const current = prior.result as string | undefined;
    const found = inspect(which, current);
    if (found === 'newer') {
      refused = refusal();
      tx.abort();
      return;
    }
    if (found === 'valid') store.put(current, 'backup');
    if (found === 'damaged') store.put(current, 'damaged');
    store.put(text, 'current');
  };
  return committed(tx, () => refused);
}

/**
 * Both puts and the commit are handed to the browser at once, with no answer awaited in between: a reload that
 * follows the change cannot leave it half made or unmade. The save being replaced is still read, ahead of the puts:
 * if a writer that left no stamp had put a newer or damaged save there, it is put back or set aside.
 */
function direct(db: IDBDatabase, which: Store, before: string, text: string): Promise<void> {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const done = committed(tx);
  const prior = store.get('current');
  try {
    store.put(before, 'backup');
    store.put(text, 'current');
    tx.commit?.();
  } catch {
    // Refused as it was handed over: undo whatever was queued, and `done` reports it.
    try { tx.abort(); } catch { /* already finished */ }
  }
  return done.then(() => {
    const was = prior.result as string | undefined;
    if (was === before || was === undefined) return;
    const found = inspect(which, was);
    if (found === 'valid') return;
    const again = db.transaction(STORE, 'readwrite');
    again.objectStore(STORE).put(was, found === 'newer' ? 'current' : 'damaged');
    if (found === 'newer') newer.add(which);
    return committed(again);
  });
}

/** Set once a newer version's save has been found: nothing more is written from this page. */
const newer = new Set<Store>();
const refusal = () => new NewerSaveError('A newer version of the game has saved this career. Reload to update.');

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
  if (newer.has(which)) throw refusal();
  const n = issued[which] = (issued[which] ?? 0) + 1;
  const held = sure[which];
  const quick = held && seen(which) === held.stamp ? held : undefined;
  delete sure[which];
  let mine = stamp(which);
  // Set at once on a direct write, so the next change can follow it before this one has finished.
  if (quick && mine !== undefined && links[which]?.db) sure[which] = { text, stamp: mine };
  try {
    await connected(which, (db, late) => {
      if (!late && quick && sure[which]?.text === text) return direct(db, which, quick.text, text);
      // A write that had to wait reads first, and stamps again so another tab that wrote meanwhile does too.
      if (late) { delete sure[which]; mine = stamp(which); }
      return careful(db, which, text);
    });
  } catch (e) {
    if (n === issued[which]) delete sure[which];
    // The connection may be what failed, without saying so: the next try opens a fresh one.
    if (!(e instanceof NewerSaveError)) drop(which, links[which]);
    throw e;
  }
  if (newer.has(which)) { delete sure[which]; throw refusal(); }
  trusted[which] = text;
  if (n === issued[which] && mine !== undefined) sure[which] = { text, stamp: mine };
}

/** Both saves, read together in one transaction. */
function pair(which: Store): Promise<(string | undefined)[]> {
  return connected(which, (db) => {
    const store = db.transaction(STORE).objectStore(STORE);
    const get = (key: string) => new Promise<string | undefined>((resolve, reject) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as string | undefined);
      req.onerror = () => reject(req.error);
    });
    return Promise.all([get('current'), get('backup')]);
  });
}

/** The stored text exactly as it is, so a career that will not open can still be exported. */
export async function rawCareer(which: Store = 'career'): Promise<string | null> {
  const [current, backup] = await pair(which);
  return current === undefined ? null : JSON.stringify({ current, backup: backup ?? null });
}

/** Reads only. Opening a career changes nothing on the device. */
export async function loadCareer(which: Store = 'career'): Promise<{ state: GameState | null; warning: string | null }> {
  const at = seen(which);
  newer.delete(which);
  const [current, backup] = await pair(which);
  delete sure[which];
  if (current === undefined) return { state: null, warning: null };
  try {
    const state = parseSave(current);
    trusted[which] = current;
    if (at !== undefined) sure[which] = { text: current, stamp: at };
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
    req.onsuccess = () => { delete trusted['two-league']; delete sure['two-league']; resolve(); };
    req.onerror = () => reject(req.error);
  });
}
