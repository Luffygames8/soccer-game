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

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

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
  expect(put.mock.calls.map((x) => x[1])).toEqual([`pending:${SCHEMA}`, `pending:${SCHEMA}`]);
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
