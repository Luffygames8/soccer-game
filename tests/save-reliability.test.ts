// The quick write path: taken only while nothing else has written, and never over a newer save.
import 'fake-indexeddb/auto';
import { IDBDatabase, IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { beforeEach, expect, test, vi } from 'vitest';
import { createCareer, must, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { NewerSaveError } from '../src/sim/save';
import { loadCareer, rawCareer, writeCareer } from '../src/storage/db';
import { SCHEMA } from '../src/sim/generate';
import type { GameState } from '../src/sim/types';

const marks = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => marks.get(k) ?? null, setItem: (k: string, v: string) => void marks.set(k, v) } as Storage;
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); marks.clear(); });

const stored = async () => JSON.parse((await rawCareer())!) as { current: string; backup: string | null };
/** Another tab writes, as a build does: it stamps first. */
function elsewhere(text: string): Promise<void> {
  marks.set('football-annual:written', 'another-tab:1');
  return new Promise((resolve) => {
    const open = indexedDB.open('football-annual', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('career', 'readwrite');
      tx.objectStore('career').put(text, 'current');
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  });
}
function three(): GameState[] {
  const a = createCareer(8);
  const b = must(a, { type: 'tactics', formation: a.clubs[a.userClub].formation, approach: 'attack' });
  return [a, b, must(b, { type: 'tactics', formation: b.clubs[b.userClub].formation, approach: 'defend' })];
}

test('changes sent without waiting land in order, with the one before as backup', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  await loadCareer();
  const put = vi.spyOn(IDBObjectStore.prototype, 'put');
  const second = writeCareer(b), third = writeCareer(c);
  // Both changes are with the browser before anything has been awaited: a reload here loses neither.
  expect(put.mock.calls.map((x) => x[1])).toEqual(['backup', 'current', 'backup', 'current']);
  put.mockRestore();
  await Promise.all([third, second]);
  expect(await stored()).toEqual({ current: serialize(c), backup: serialize(b) });
});

test('after another tab has written, its save is read before anything replaces it', async () => {
  const [a, b] = three();
  await writeCareer(a);
  await loadCareer();
  const theirs = serialize(playMatch(a));
  await elsewhere(theirs);
  await writeCareer(b);
  expect(await stored()).toEqual({ current: serialize(b), backup: theirs });
});

test('a newer version of the game is not written over, however often this tab tries', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  await loadCareer();
  const newer = JSON.stringify({ ...parseSave(serialize(a)), schema: SCHEMA + 1 });
  await elsewhere(newer);
  const tries = [writeCareer(b), writeCareer(c)];
  for (const t of tries) await expect(t).rejects.toBeInstanceOf(NewerSaveError);
  await expect(writeCareer(c)).rejects.toBeInstanceOf(NewerSaveError);
  expect((await stored()).current).toBe(newer);
});

test('a write that had to reconnect reads first, so a newer save that arrived meanwhile stays', async () => {
  const [a, b] = three();
  await writeCareer(a);
  await loadCareer();
  const ours = marks.get('football-annual:written')!;
  const newer = JSON.stringify({ ...parseSave(serialize(a)), schema: SCHEMA + 1 });
  await elsewhere(newer);
  // This tab has not heard of the other write yet, and its connection has died without saying so.
  marks.set('football-annual:written', ours);
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new Error('connection lost'); });
  await expect(writeCareer(b)).rejects.toBeInstanceOf(NewerSaveError);
  expect((await stored()).current).toBe(newer);
});

test('a newer save left by a writer that stamped nothing is put back, and nothing more is written', async () => {
  const [a, b, c] = three();
  await writeCareer(a);
  await loadCareer();
  const ours = marks.get('football-annual:written')!;
  const newer = JSON.stringify({ ...parseSave(serialize(a)), schema: SCHEMA + 1 });
  await elsewhere(newer);
  marks.set('football-annual:written', ours);
  await expect(writeCareer(b)).rejects.toBeInstanceOf(NewerSaveError);
  expect((await stored()).current).toBe(newer);
  await expect(writeCareer(c)).rejects.toBeInstanceOf(NewerSaveError);
  expect((await stored()).current).toBe(newer);
});
