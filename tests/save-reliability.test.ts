// A change survives an immediate reload, and never replaces a newer version's save.
import 'fake-indexeddb/auto';
import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { beforeEach, expect, test, vi } from 'vitest';
import { createCareer, must } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { NewerSaveError } from '../src/sim/save';
import { loadCareer, writeCareer } from '../src/storage/db';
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
      const gets = (['current', 'backup', `pending:${SCHEMA}`, `pending:${SCHEMA + 1}`] as const).map((k) => [k, store.get(k)] as const);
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
