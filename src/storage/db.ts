import type { GameState } from '../sim/types';
import { NewerSaveError, parseSave, serialize } from '../sim/save';
import { FIXTURE_SCHEMA, SCHEMA } from '../sim/generate';

/** The two-league test world has a database of its own, so it can never touch a real career. */
export type Store = 'career' | 'two-league';
const DB: Record<Store, string> = { career: 'football-annual', 'two-league': 'football-annual-two-league' };
const storeFor = (state: GameState): Store => (state.fixtureMode === 'two-league' ? 'two-league' : 'career');
const STORE = 'career';
/** The save version this build writes to a store. */
const own = (which: Store): number => (which === 'two-league' ? FIXTURE_SCHEMA : SCHEMA);
/** A parked change is filed under the save version that wrote it, so an older build can never write over a newer one's. */
const parkedKey = (which: Store) => `pending:${own(which)}`;

/** The save this session last read or wrote successfully, so it need not be re-checked on every action. */
const trusted: Partial<Record<Store, string>> = {};

/**
 * A mark of a save's whole content. Two tabs can make different saves with the same revision and length, and a
 * tab running an older build writes nothing beside the save, so only the content itself tells them apart.
 */
function digest(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}:${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}`;
}
/** The mark of what is stored, or null for nothing. */
const markOf = (text: string | undefined) => (text === undefined ? null : digest(text));

/**
 * The current save as this session last knew it, so that another tab's save is noticed and not written over.
 * `text` is undefined when there was no save yet. Unset until this session has read or written the store.
 */
type Seen = { factory: IDBFactory; text: string | undefined; mark: string | null };
const known: Partial<Record<Store, Seen>> = {};
const remember = (which: Store, text: string | undefined, mark = markOf(text)) => { known[which] = { factory: indexedDB, text, mark }; };
const seenBy = (which: Store): Seen | undefined => (known[which]?.factory === indexedDB ? known[which] : undefined);

/** Another tab has saved since this one last read or wrote: writing now would throw that save away. */
export class OtherTabError extends Error {
  constructor() { super('Another tab has saved this career since this one read it. Reload to continue from that save.'); }
}

/** The change still being made current, which the next one takes over. `stop` gives back its text if it was in time. */
type Write = { text: string; passed?: string; mark?: string };
const inFlight: Partial<Record<Store, { write: Write; stop: () => string | undefined }>> = {};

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

/** The version a stored text says it is, readable or not by this build. 0 when it says nothing. */
function claimed(text: string | undefined): number {
  try {
    const found = (JSON.parse(text ?? '') as { schema?: unknown }).schema;
    return typeof found === 'number' ? found : 0;
  } catch { return 0; }
}

/** `on`: the marks of the saves a parked change may go over. Absent when the page that parked it did not say. */
type Parked = { key: string; version: number; text: string; on?: (string | null)[] };

/** The record beside a parked change that says what it was made on. */
const baseKey = (key: string) => key.replace('pending', 'base');

/** What that record says, if it is about this text and not one parked under the same key since. */
function madeOn(record: unknown, text: string): (string | null)[] | undefined {
  try {
    const { on, length } = JSON.parse(record as string) as { on: (string | null)[]; length: number };
    return length === text.length && Array.isArray(on) ? on : undefined;
  } catch { return undefined; }
}

/**
 * Ask for every parked change. The answer can be read from any request made after this one has succeeded.
 * `pending` with no version is what an earlier trial build wrote: its own text says which version it is.
 */
function parkedIn(store: IDBObjectStore, then: () => void): () => Parked[] {
  let asked: { key: string; req: IDBRequest; base: IDBRequest }[] = [];
  const keys = store.getAllKeys();
  keys.onsuccess = () => {
    asked = keys.result.map(String).filter((k) => /^pending(:\d+)?$/.test(k))
      .map((key) => ({ key, base: store.get(baseKey(key)), req: store.get(key) }));
    then();
  };
  return () => asked.map(({ key, req, base }) => ({ key, version: Number(key.split(':')[1] ?? claimed(req.result)), text: req.result as string, on: madeOn(base.result, req.result as string) }))
    // Newest first, and a versioned one before the unversioned.
    .sort((a, b) => b.version - a.version || b.key.length - a.key.length);
}

/** Whether a text with no version on its key was made after the save: the same career, further on. */
function follows(text: string, current: string): boolean {
  try {
    const a = JSON.parse(text) as { seed?: number; rev?: number }, b = JSON.parse(current) as { seed?: number; rev?: number };
    return a.seed === b.seed && a.rev! > b.rev!;
  } catch { return false; }
}

/**
 * The parked change that may still become the current save: whole, and not from an older version than the saves
 * already there, so that one left by a page a later build has since overtaken is not recovered. The unversioned
 * `pending` of an earlier trial build may have been passed over by saves of its own version, which never cleared
 * it, so it is recovered only when it is further on than the current save. Nor is a change that was made on a
 * save another tab has since replaced: see `overtaken`.
 */
function recoverable(which: Store, parked: Parked[], current: string | undefined, backup: string | undefined): string | undefined {
  const floor = Math.max(claimed(current), claimed(backup));
  return parked.find((x) => x.version >= floor && inspect(which, x.text) === 'valid' && !overtaken(which, x, current)
    && (x.key !== 'pending' || current === undefined || follows(x.text, current)))?.text;
}

/** Whether another save has taken the place of the one this change was made on. A damaged save takes no place. */
function overtaken(which: Store, x: Parked, current: string | undefined): boolean {
  return x.on !== undefined && inspect(which, current) === 'valid' && !x.on.includes(markOf(current));
}

/**
 * The change goes to a place of its own, put and committed with no answer awaited: a reload that follows at once
 * cannot stop it, and nothing already stored is touched. `promote` then makes it the current save.
 */
function park(db: IDBDatabase, which: Store, text: string, on: (string | null)[] | undefined): void {
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  store.put(text, parkedKey(which));
  if (on) store.put(JSON.stringify({ on, length: text.length }), baseKey(parkedKey(which)));
  else store.delete(baseKey(parkedKey(which)));
  tx.commit?.();
}

/**
 * Current save and previous save change in one transaction: both or neither. What is there is read first: only a
 * save that passes validation becomes the backup, a damaged one is set aside, and nothing is written over a save,
 * current or parked, from a newer version of the game. Without `write`, finishes a change an earlier page parked.
 *
 * A later change stops this one: the next park cannot start while this transaction holds the store, and a reload
 * in that time would lose it. `passed` is the change stopped that way, and is the previous save for this one.
 * Resolves 'stopped' with nothing written here, and 'overtaken' when a parked change was dropped because another
 * tab's save had taken the place of the one it was made on.
 */
function promote(db: IDBDatabase, which: Store, write?: Write): Promise<'done' | 'stopped' | 'overtaken'> {
  const text = write?.text, passed = write?.passed;
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let refused: Error | null = null;
  const refuse = () => { refused = new NewerSaveError('A newer version of the game has saved this career. Reload to update.'); };
  const seen = seenBy(which);
  let written: string | undefined;
  let dropped = false;
  const parked = parkedIn(store, () => {
    const prior = store.get('current'), behind = store.get('backup');
    behind.onsuccess = () => {
      const current = prior.result as string | undefined;
      const left = parked();
      if (left.some((x) => x.version > own(which))) return refuse();
      const next = text ?? recoverable(which, left, current, behind.result);
      const found = inspect(which, current);
      for (const x of left) { store.delete(x.key); store.delete(baseKey(x.key)); }
      dropped = text === undefined && next === undefined && left.some((x) => overtaken(which, x, current));
      if (found === 'newer') return refuse();
      // A change of this session's own must go over a save it knows. Its own parked copy is dropped above, so that
      // the refused change is not recovered over the other tab's save either. `passed` may have just got there.
      if (text !== undefined && seen && found === 'valid' && current !== seen.text && current !== passed
        && current !== known[which]?.text) { refused = new OtherTabError(); return; }
      if (next === undefined) return;
      const previous = passed ?? (found === 'valid' ? current : undefined);
      if (previous !== undefined) store.put(previous, 'backup');
      if (found === 'damaged') store.put(current, 'damaged');
      written = next;
      store.put(next, 'current');
    };
  });
  let stopped = false;
  if (write) {
    inFlight[which] = { write, stop: () => {
      // Throws once the transaction is committing or over, and then there is nothing to take over.
      try { tx.abort(); } catch { return undefined; }
      stopped = true;
      return write.text;
    } };
  }
  // By then this change's mark has been made: see `writeCareer`.
  tx.addEventListener('complete', () => { if (written !== undefined) remember(which, written, written === write?.text ? write.mark : undefined); });
  return committed(tx, () => refused).then(() => (dropped ? 'overtaken' as const : 'done' as const), (e) => {
    if (stopped && !refused) return 'stopped' as const;
    throw e;
  });
}

export async function writeCareer(state: GameState): Promise<void> {
  const text = serialize(state);
  // Never store what a reload would refuse: the last good save and its backup stay as they are.
  parseSave(text);
  const which = storeFor(state);
  let outcome: Awaited<ReturnType<typeof promote>>;
  try {
    outcome = await connected(which, (db) => {
      const ahead = inFlight[which], seen = seenBy(which);
      // What this change may go over: the save this session knows, or its own earlier change if that got there.
      const on = seen && [seen.mark, ...(ahead?.write.mark ? [ahead.write.mark] : [])];
      const passed = ahead?.stop();
      park(db, which, text, on);
      const write: Write = { text, passed };
      const done = promote(db, which, write);
      // Made after the change is parked and on its way, so that it holds nothing up.
      write.mark = digest(text);
      return done;
    });
  } catch (e) {
    // The connection may be what failed, without saying so: the next try opens a fresh one.
    if (!(e instanceof NewerSaveError) && !(e instanceof OtherTabError)) drop(which, links[which]);
    throw e;
  }
  if (outcome !== 'stopped') trusted[which] = text;
}

/** Both saves and every parked change, read together in one transaction. */
function pair(which: Store): Promise<{ current?: string; backup?: string; parked: Parked[] }> {
  return connected(which, (db) => {
    const tx = db.transaction(STORE);
    const store = tx.objectStore(STORE);
    const current = store.get('current'), backup = store.get('backup');
    const parked = parkedIn(store, () => {});
    return committed(tx).then(() => ({ current: current.result, backup: backup.result, parked: parked() }));
  });
}

/** The stored text exactly as it is, so a career that will not open can still be exported. */
export async function rawCareer(which: Store = 'career'): Promise<string | null> {
  const { current, backup, parked } = await pair(which);
  if (current === undefined && backup === undefined && !parked.length) return null;
  return JSON.stringify({ current: current ?? null, backup: backup ?? null, ...(parked.length ? { parked: Object.fromEntries(parked.map((x) => [x.key, x.text])) } : {}) });
}

/**
 * Reads only, unless the last page left a change unfinished: opening a career otherwise changes nothing.
 * `unsaved` says that what was opened is such a change and it still could not be made the current save.
 */
export async function loadCareer(which: Store = 'career'): Promise<{ state: GameState | null; warning: string | null; unsaved?: boolean }> {
  let { current, backup, parked } = await pair(which);
  remember(which, current);
  let overwritten: string | null = null;
  if (parked.length) {
    // A newer version's parked change is left exactly where it is, like a newer current save.
    if (parked.some((x) => x.version > own(which))) throw new NewerSaveError('A newer version of the game has saved this career. Reload to update.');
    // A newer current save refuses this and is reported below; any other failure leaves the change parked.
    await connected(which, (db) => promote(db, which)).then((outcome) => {
      if (outcome === 'overtaken') overwritten = 'A change made in an out-of-date tab was not kept. This is the save the other tab made.';
    }, () => {});
    ({ current, backup, parked } = await pair(which));
    remember(which, current);
    const waiting = inspect(which, current) === 'newer' ? undefined : recoverable(which, parked, current, backup);
    if (waiting !== undefined) return { state: parseSave(waiting), warning: 'Your last change is not saved yet.', unsaved: true };
  }
  if (current === undefined) return { state: null, warning: null };
  try {
    const state = parseSave(current);
    trusted[which] = current;
    return { state, warning: overwritten };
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
    req.onsuccess = () => { delete trusted['two-league']; delete known['two-league']; resolve(); };
    req.onerror = () => reject(req.error);
  });
}
