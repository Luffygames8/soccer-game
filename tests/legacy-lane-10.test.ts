// A career saved before rival recruitment (rules 10, schema 15) finishes its season exactly as it would have.
// The hashes and the save were recorded on the schema-15 build and must never be re-recorded.
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCareer, fullSeason, fullSeasonEnd, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import type { GameState } from '../src/sim/types';

const HASHES = 'tests/fixtures/legacy-lane-10.json';
const SAVE = 'tests/fixtures/schema15-rules10-save.json.gz';
const hash = (s: GameState) => createHash('sha256').update(serialize(s)).digest('hex').slice(0, 24);
const old = (seed: number): GameState => ({ ...createCareer(seed), schema: 15, rules: 10 });
const playOut = (s: GameState) => { while (nextFixture(s)) s = playMatch(s); return s; };

test('a rules 10 season plays out unchanged', { timeout: 120_000 }, () => {
  const now: Record<string, string> = {};
  for (const seed of [1, 2, 3]) now[seed] = hash(playOut(old(seed)));
  if (process.env.LANE === 'record') {
    writeFileSync(HASHES, `${JSON.stringify(now, null, 2)}\n`);
    let s = old(1);
    for (let i = 0; i < 7; i++) s = playMatch(s);
    writeFileSync(SAVE, gzipSync(serialize(s)));
  }
  expect(now).toEqual(JSON.parse(readFileSync(HASHES, 'utf8')));
});

test('a schema-15 save loads, finishes its season, rolls over and reloads', { timeout: 120_000 }, () => {
  const s = parseSave(gunzipSync(readFileSync(SAVE)).toString());
  const rolled = fullSeasonEnd(playOut(s));
  expect(rolled.season).toBe(1);
  expect(parseSave(serialize(fullSeason(rolled))).season).toBe(2);
});
