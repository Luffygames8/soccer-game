// A change survives an immediate reload, and never replaces a newer version's save.
import 'fake-indexeddb/auto';
import { IDBDatabase, IDBFactory, IDBObjectStore, IDBTransaction } from 'fake-indexeddb';
import { beforeEach, expect, test, vi } from 'vitest';
import { createCareer, must } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { NewerSaveError } from '../src/sim/save';
import { loadCareer, rawCareer, writeCareer } from '../src/storage/db';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { SCHEMA } from '../src/sim/generate';
import type { GameState } from '../src/sim/types';

beforeEach(() => { vi.restoreAllMocks(); globalThis.indexedDB = new IDBFactory(); });

type Kept = Record<string, string>;
/** The store as it is, read past the game. */
function raw(change?: (store: IDBObjectStore) => void): Promise<Kept> {
  return new Promise((resolve) => {
    const open = indexedDB.open('football-annual', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('career');
    open.onsuccess = () => {
      const tx = open.result.transaction('career', 'readwrite');
      const store = tx.objectStore('career');
      change?.(store);
      const gets = (['current', 'backup', 'pending', `pending:${SCHEMA - 1}`, `pending:${SCHEMA}`, `pending:${SCHEMA + 1}`] as const).map((k) => [k, store.get(k)] as const);
      tx.oncomplete = () => { open.result.close(); resolve(Object.fromEntries(gets.filter(([, r]) => r.result !== undefined).map(([k, r]) => [k, r.result]))); };
    };
  });
}
function three(): GameState[] {
  const a = createCareer(8);
  const b = must(a, { type: 'tactics', formation: a.clubs[a.userClub].formation, approach: 'attack' });
  return [a, b, must(b, { type: 'tactics', formation: b.clubs[b.userClub].formation, approach: 'defend' })];
}
const newerThan = (s: GameState) => JSON.stringify({ ...parseSave(serialize(s)), schema: SCHEMA + 1 });

test('a change is with the browser before anything is awaited, and quick ones land in order', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  const second = writeCareer(b), third = writeCareer(c);
  // A reload here loses neither.
  expect(put.mock.calls.map((x) => x[1])).toEqual([`pending:${SCHEMA}`, `base:${SCHEMA}`, `pending:${SCHEMA}`, `base:${SCHEMA}`]);
  put.mockRestore();
  await Promise.all([third, second]);
  expect(await raw()).toEqual({ current: serialize(c), backup: serialize(b) });
});

/** Wait until the store has been asked to write `key`, as it has when the read before it is done. */
const askedFor = (key: string) => new Promise<void>((resolve) => {
  const real = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, at) {
    if (at === key) { spy.mockRestore(); resolve(); }
    return real.call(this, value, at);
  });
});

test('a later change stops the one still being made current, so its own first write does not wait behind it', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  const making = askedFor('current');
  const second = writeCareer(b);
  await making;
  const abort = vi.spyOn(IDBTransaction.prototype, 'abort');
  const third = writeCareer(c);
  expect(abort).toHaveBeenCalledTimes(1);
  abort.mockRestore();
  await Promise.all([second, third]);
  expect(await raw()).toEqual({ current: serialize(c), backup: serialize(b) });
});

/** Refuse writes to these keys, which must already hold something, the way a full device does: after the call, not in it. */
const noRoom = (...keys: string[]) => {
  const real = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, at) {
    return keys.includes(String(at)) ? this.add(value, at) : real.call(this, value, at);
  });
};
/** Save A, start B, and take it over with C while B is still being made current. */
async function takeOver(before: () => void = () => {}) {
  const [a, b, c] = three();
  await writeCareer(a);
  const making = askedFor('current');
  const second = writeCareer(b);
  await making;
  before();
  const third = writeCareer(c);
  return { a, b, c, second, third };
}

test('interrupted after the later change is parked: it is recovered over the last save that was current', async () => {
  let full!: ReturnType<typeof noRoom>;
  // Parked, but never made current, as when the page leaves in between.
  const { a, c, second, third } = await takeOver(() => { full = noRoom('current'); });
  await second;
  await expect(third).rejects.toThrow();
  full.mockRestore();
  expect(await raw()).toEqual({ current: serialize(a), [`pending:${SCHEMA}`]: serialize(c) });
  expect(serialize((await loadCareer()).state!)).toBe(serialize(c));
  expect(await raw()).toEqual({ current: serialize(c), backup: serialize(a) });
});

test('the later change cannot even be parked: the stopped one is still there to finish', async () => {
  let full!: ReturnType<typeof noRoom>;
  const { a, b, second, third } = await takeOver(() => { full = noRoom('current', `pending:${SCHEMA}`); });
  await second;
  await expect(third).rejects.toThrow();
  full.mockRestore();
  expect(await raw()).toEqual({ current: serialize(a), [`pending:${SCHEMA}`]: serialize(b) });
  expect(serialize((await loadCareer()).state!)).toBe(serialize(b));
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

test('a newer version saving between the two changes is not written over', async () => {
  const newer = newerThan(three()[0]);
  await raw();
  const other = await new Promise<IDBDatabase>((resolve) => {
    const open = indexedDB.open('football-annual', 1);
    open.onsuccess = () => resolve(open.result);
  });
  // Asked for before the later change, so the store takes it first.
  const { second, third } = await takeOver(() => { other.transaction('career', 'readwrite').objectStore('career').put(newer, `pending:${SCHEMA + 1}`); });
  await second;
  await expect(third).rejects.toBeInstanceOf(NewerSaveError);
  other.close();
  expect((await raw())[`pending:${SCHEMA + 1}`]).toBe(newer);
});

/** A second tab: the same store through its own copy of the storage module. */
async function tab() {
  vi.resetModules();
  return await import('../src/storage/db');
}

test('a stale tab is told, and does not write over what another tab saved', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  const first = await tab(), second = await tab();
  await first.loadCareer();
  await second.loadCareer();
  await first.writeCareer(b);
  await expect(second.writeCareer(c)).rejects.toThrow('Another tab has saved');
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
  // Trying again is refused again; a reload reads the other tab's save and carries on from it.
  await expect(second.writeCareer(c)).rejects.toThrow('Another tab has saved');
  await second.loadCareer();
  await second.writeCareer(c);
  expect(await raw()).toEqual({ current: serialize(c), backup: serialize(b) });
});

test('a stale tab whose two quick changes stop one another is refused too', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  const stale = await tab();
  await stale.loadCareer();
  await writeCareer(b);
  const one = stale.writeCareer(c), two = stale.writeCareer(c);
  await expect(two).rejects.toThrow('Another tab has saved');
  await one.catch(() => {});
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

/** Let a write park its change, then lose the page before anything else is done with it. */
function leaveAfterParking() {
  const real = IDBObjectStore.prototype.getAllKeys;
  vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(function (this: IDBObjectStore) {
    const asked = real.call(this);
    this.transaction.abort();
    return asked;
  });
}

test('a stale tab reloaded before it was refused does not bring its change back over the other save', async () => {
  const [a, b] = three();
  // The same revision as b, and a different save.
  const c = must(a, { type: 'tactics', formation: a.clubs[a.userClub].formation, approach: 'defend' });
  expect(c.rev).toBe(b.rev);
  await writeCareer(a);
  const first = await tab(), second = await tab();
  await first.loadCareer();
  await second.loadCareer();
  await first.writeCareer(b);
  leaveAfterParking();
  await expect(second.writeCareer(c)).rejects.toThrow();
  expect((await raw())[`pending:${SCHEMA}`]).toBe(serialize(c));
  const opened = await (await tab()).loadCareer();
  expect(serialize(opened.state!)).toBe(serialize(b));
  expect(opened.warning).toMatch('out-of-date tab');
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

/** What a build from before parked changes said what they were made on does to save: the two records only. */
const olderBuildSaves = (text: string, previous: string) => raw((store) => { store.put(previous, 'backup'); store.put(text, 'current'); });

test('a save by a tab running an older build is kept too, though it writes nothing beside the save', async () => {
  const [a, b] = three();
  const c = must(a, { type: 'tactics', formation: a.clubs[a.userClub].formation, approach: 'defend' });
  expect([c.rev, serialize(c) === serialize(b)]).toEqual([b.rev, false]);
  await writeCareer(a);
  const newer = await tab();
  await newer.loadCareer();
  await olderBuildSaves(serialize(b), serialize(a));
  leaveAfterParking();
  await expect(newer.writeCareer(c)).rejects.toThrow();
  const opened = await (await tab()).loadCareer();
  expect(serialize(opened.state!)).toBe(serialize(b));
  expect(opened.warning).toMatch('out-of-date tab');
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

test('saves of one length are told apart by what is in them', async () => {
  const [a, b] = three();
  await writeCareer(a);
  const only = await tab();
  await only.loadCareer();
  // Another save of the same revision and length as the one this tab read.
  const other = serialize(a).replace(/"seed":8/, '"seed":9');
  expect([other.length, other === serialize(a)]).toEqual([serialize(a).length, false]);
  await olderBuildSaves(other, serialize(a));
  leaveAfterParking();
  await expect(only.writeCareer(b)).rejects.toThrow();
  await (await tab()).loadCareer().catch(() => {});
  expect((await raw()).current).toBe(other);
});

test('a change parked by an older build, which says nothing of what it was made on, is still finished', async () => {
  const [a, b] = three();
  await writeCareer(a);
  await raw((store) => store.put(serialize(b), `pending:${SCHEMA}`));
  const opened = await (await tab()).loadCareer();
  expect([serialize(opened.state!), opened.warning]).toEqual([serialize(b), null]);
});

test('a change parked over the save it was made on is still finished', async () => {
  const [a, b] = three();
  await writeCareer(a);
  const only = await tab();
  await only.loadCareer();
  leaveAfterParking();
  await expect(only.writeCareer(b)).rejects.toThrow();
  const opened = await (await tab()).loadCareer();
  expect(serialize(opened.state!)).toBe(serialize(b));
  expect(opened.warning).toBeNull();
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

test('two tabs that both started a new career do not replace one another', async () => {
  const [a, b] = three();
  const first = await tab(), second = await tab();
  await first.loadCareer();
  await second.loadCareer();
  await first.writeCareer(a);
  await expect(second.writeCareer(b)).rejects.toThrow('Another tab has saved');
  expect((await raw()).current).toBe(serialize(a));
});

test('a change left unfinished is finished when the career is next opened', async () => {
  const [a, b] = three();
  await writeCareer(a);
  await raw((store) => store.put(serialize(b), `pending:${SCHEMA}`));
  expect(serialize((await loadCareer()).state!)).toBe(serialize(b));
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

test('a newer save is never written over, whether the older page is writing or was interrupted', async () => {
  const [a, b] = three();
  await writeCareer(a);
  const newer = newerThan(a);
  await raw((store) => store.put(newer, 'current'));
  await expect(writeCareer(b)).rejects.toBeInstanceOf(NewerSaveError);
  expect((await raw()).current).toBe(newer);
  await raw((store) => store.put(serialize(b), `pending:${SCHEMA}`));
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  expect(await raw()).toEqual({ current: newer });
});

test('a write whose connection has died without saying so goes to a new one', async () => {
  const [a, b] = three();
  await writeCareer(a);
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new Error('connection lost'); });
  await writeCareer(b);
  expect((await raw()).current).toBe(serialize(b));
});

test('a change a newer version parked and never finished is left alone by an older page', async () => {
  const [a, b] = three();
  await writeCareer(a);
  const theirs = newerThan(b), key = `pending:${SCHEMA + 1}`;
  await raw((store) => store.put(theirs, key));
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  await expect(writeCareer(b)).rejects.toBeInstanceOf(NewerSaveError);
  const kept = await raw();
  expect([kept.current, kept[key]]).toEqual([serialize(a), theirs]);
});

/** A career written by the last build of the version before this one. */
const earlier = brotliDecompressSync(readFileSync('tests/fixtures/old-saves/schema16-rules11-3bdeb19.json.br')).toString();

for (const key of [`pending:${SCHEMA - 1}`, 'pending']) {
  test(`a change an older page parked (${key}) never replaces a later build's save`, async () => {
    const [a, b] = three();
    await writeCareer(a);
    await raw((store) => store.put(earlier, key));
    expect(serialize((await loadCareer()).state!)).toBe(serialize(a));
    expect(await raw()).toEqual({ current: serialize(a) });
    await writeCareer(b);
    expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
  });

  test(`a change parked (${key}) over a save of its own version is finished after the upgrade`, async () => {
    const old = parseSave(earlier);
    await raw((store) => { store.put(earlier, 'current'); store.put(earlier.replace('"day":', '"day": '), key); });
    const loaded = await loadCareer();
    expect([loaded.unsaved, serialize(loaded.state!)]).toEqual([undefined, serialize(old)]);
    expect((await raw())[key]).toBeUndefined();
    await writeCareer(loaded.state!);
    expect((await raw()).current).toBe(serialize(old));
  });
}

test('a newer parked change can be exported, with or without a current save', async () => {
  const [a] = three();
  const theirs = newerThan(a), key = `pending:${SCHEMA + 1}`;
  await raw((store) => store.put(theirs, key));
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  await expect(writeCareer(a)).rejects.toBeInstanceOf(NewerSaveError);
  expect(JSON.parse((await rawCareer())!)).toMatchObject({ current: null, parked: { [key]: theirs } });
  // The unversioned key of the earlier trial build is read the same way.
  await raw((store) => { store.clear(); store.put(theirs, 'pending'); });
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  expect(JSON.parse((await rawCareer())!).parked).toEqual({ pending: theirs });
});

test('a recovered change that cannot be written yet is opened as not saved', async () => {
  const [a, b] = three();
  await writeCareer(a);
  await raw((store) => store.put(serialize(b), `pending:${SCHEMA}`));
  const put = IDBObjectStore.prototype.put;
  const failing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (key === 'current') throw new Error('the device is full');
    return put.call(this, value, key);
  });
  const loaded = await loadCareer();
  failing.mockRestore();
  expect([loaded.unsaved, serialize(loaded.state!)]).toEqual([true, serialize(b)]);
});

test("the earlier trial build's left-over change does not replace a later save of the same version", async () => {
  const [a, b, c] = three();
  await raw((store) => { store.put(serialize(c), 'current'); store.put(serialize(b), 'backup'); store.put(serialize(a), 'pending'); });
  expect(serialize((await loadCareer()).state!)).toBe(serialize(c));
  expect(await raw()).toEqual({ current: serialize(c), backup: serialize(b) });
});

test("the earlier trial build's unfinished change is still finished", async () => {
  const [a, b] = three();
  await raw((store) => { store.put(serialize(a), 'current'); store.put(serialize(b), 'pending'); });
  expect(serialize((await loadCareer()).state!)).toBe(serialize(b));
  expect(await raw()).toEqual({ current: serialize(b), backup: serialize(a) });
});

test('an older change is not recovered over a damaged save whose backup is newer', async () => {
  const [a] = three();
  await raw((store) => { store.put('{broken', 'current'); store.put(serialize(a), 'backup'); store.put(earlier, `pending:${SCHEMA - 1}`); });
  const loaded = await loadCareer();
  expect([loaded.warning?.includes('Restored the previous save'), serialize(loaded.state!)]).toEqual([true, serialize(a)]);
  await writeCareer(loaded.state!);
  expect((await raw()).backup).toBe(serialize(a));
});
