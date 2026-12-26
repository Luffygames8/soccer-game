// Persistence regressions (issue #1 finding 3) and compatibility with careers saved by the reviewed build c84f9de.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeEach, expect, test } from 'vitest';
import { createCareer, fullSeason, fullSeasonEnd, must, playMatch } from './helpers';
import { NewerSaveError, parseSave, SaveError, serialize } from '../src/sim/save';
import { loadCareer, writeCareer } from '../src/storage/db';
import { commitments, spendable } from '../src/sim/money';
import { veteranCareer } from '../src/sim/fixtures';
import { SCHEMA } from '../src/sim/generate';
import type { GameState } from '../src/sim/types';

const old = (name: string) => gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url))).toString();
beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

const record = (key: string): Promise<string | undefined> => new Promise((resolve, reject) => {
  const open = indexedDB.open('football-annual', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('career');
  open.onsuccess = () => {
    const get = open.result.transaction('career').objectStore('career').get(key);
    get.onsuccess = () => { open.result.close(); resolve(get.result as string | undefined); };
    get.onerror = () => reject(get.error);
  };
});
const put = (key: string, value: string): Promise<void> => new Promise((resolve, reject) => {
  const open = indexedDB.open('football-annual', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('career');
  open.onsuccess = () => {
    const tx = open.result.transaction('career', 'readwrite');
    tx.objectStore('career').put(value, key);
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  };
});

const corruptions: [string, (s: any) => void][] = [
  ['the reviewed repro: a selected player is deleted', (s) => delete s.people[s.lineup[0]]],
  ['a bid for nobody', (s) => (s.bids[0].personId = 'p99999')],
  ['missing traits', (s) => delete s.people.p1.traits],
  ['a NaN written as null', (s) => (s.people.p1.fitness = null)],
  ['a senior with no contract', (s) => (s.people.p1.contract = null)],
  ['a dossier for nobody', (s) => (s.dossiers.p99999 = { ...Object.values<any>(s.dossiers)[0], personId: 'p99999' })],
  ['a missing fixture', (s) => s.fixtures.pop()],
  ['a half-played round', (s) => (s.fixtures.find((f: any) => f.result).result = null)],
  ['a moved fixture date', (s) => (s.fixtures[0].day += 1)],
  ['a calendar past an unplayed match', (s) => (s.day = 300)],
  ['an id counter behind the ids issued', (s) => (s.serial = 3)],
  ['an unknown league club', (s) => (s.fixtureClubs[0] = 'nowhere')],
  ['a missing delegation flag', (s) => delete s.delegation.lineup],
  ['a club without tactics', (s) => (s.clubs.ashford.formation = '2-2-6')],
];

test('damaged saves are refused', () => {
  const sound = serialize(playMatch(createCareer(1)));
  expect(() => parseSave(sound)).not.toThrow();
  for (const [name, damage] of corruptions) {
    const s = JSON.parse(sound);
    damage(s);
    expect(() => parseSave(JSON.stringify(s)), name).toThrow(SaveError);
  }
});

test('every legitimately produced kind of save is accepted', () => {
  const careers: GameState[] = [createCareer(2), veteranCareer(), must(createCareer(3), { type: 'play' })];
  let long = fullSeason(fullSeason(fullSeason(createCareer(6))));
  careers.push(long);
  long = playMatch(long);
  careers.push(long);
  for (const s of careers) expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));
});

test('careers saved by the reviewed build still load and keep playing', () => {
  const s = parseSave(old('c84f9de-season-three'));
  expect(s.schema).toBe(SCHEMA);
  expect(s.season).toBe(2);
  let next = s;
  while (next.fixtures.some((f) => f.season === 2 && !f.result)) next = playMatch(next);
  next = fullSeasonEnd(next);
  expect(next.season).toBe(3);
  expect(() => parseSave(serialize(next))).not.toThrow();
});

test('an old career with two overcommitted deals settles the first and releases the second', () => {
  let s = parseSave(old('c84f9de-overcommitted'));
  const mine = () => s.bids.filter((b) => b.buyer === s.userClub);
  expect(mine().map((b) => b.status)).toEqual(['agreed', 'agreed']);
  expect(commitments(s, s.userClub).fees).toBe(600_000_000);
  expect(spendable(s, s.userClub).fee).toBe(0);
  while (s.day < 168) s = playMatch(s);
  expect(mine().map((b) => b.status)).toEqual(['completed', 'withdrawn']);
  expect(commitments(s, s.userClub).places).toBe(0);
  expect(s.txns.filter((t) => t.clubId === s.userClub && t.key.startsWith('fee:')).map((t) => t.amount)).toEqual([-300_000_000]);
});

test('reopening a career writes nothing and keeps the backup', async () => {
  const first = createCareer(8);
  await writeCareer(first);
  await writeCareer(must(first, { type: 'play' }));
  const before = [await record('current'), await record('backup')];
  expect(before[1]).toBe(serialize(first));
  for (let i = 0; i < 3; i++) await loadCareer();
  expect([await record('current'), await record('backup')]).toEqual(before);
});

test('a damaged current save is recovered from backup and never replaces it', async () => {
  const good = serialize(createCareer(8));
  await put('current', '{"schema":1,"broken":true}');
  await put('backup', good);
  const loaded = await loadCareer();
  expect(loaded.warning).toMatch(/Restored the previous save/);
  expect(await record('current')).toBe('{"schema":1,"broken":true}');
  await writeCareer(must(loaded.state!, { type: 'play' }));
  expect(await record('backup')).toBe(good);
  expect(await record('damaged')).toBe('{"schema":1,"broken":true}');
});

test('a newer-format save is left alone, with or without an older backup', async () => {
  const s = createCareer(8);
  const newer = JSON.stringify({ ...s, schema: SCHEMA + 1 });
  await put('current', newer);
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  await put('backup', serialize(s));
  await expect(loadCareer()).rejects.toBeInstanceOf(NewerSaveError);
  // A tab still running the old code must not write over it either.
  await expect(writeCareer(s)).rejects.toBeInstanceOf(NewerSaveError);
  expect(await record('current')).toBe(newer);
  expect(await record('backup')).toBe(serialize(s));
});
