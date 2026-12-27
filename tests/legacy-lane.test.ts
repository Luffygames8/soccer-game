// A career saved before Phase 2C finishes its season exactly as it would have. The hashes were recorded on the
// schema-8 build and must never be re-recorded. tests/fixtures/schema8-save.json.gz is a save that build wrote.
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCareer, fullSeason, fullSeasonEnd, must, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import type { GameState } from '../src/sim/types';

const HASHES = 'tests/fixtures/legacy-lane.json';
const SAVE = 'tests/fixtures/schema8-save.json.gz';
const hash = (s: GameState) => createHash('sha256').update(serialize(s)).digest('hex').slice(0, 24);
const old = (seed: number): GameState => ({ ...createCareer(seed), schema: 8, rules: 4 });
const playOut = (s: GameState) => { while (nextFixture(s)) s = playMatch(s); return s; };

test('a season started on the old rules plays out unchanged', { timeout: 120_000 }, () => {
  const now: Record<string, string> = {};
  for (const seed of [1, 2, 3]) now[seed] = hash(playOut(old(seed)));
  if (process.env.LANE === 'record') {
    writeFileSync(HASHES, `${JSON.stringify(now, null, 2)}\n`);
    let s = old(1);
    const kid = members(s, s.userClub, 'academy')[0];
    s = must(s, { type: 'focus', personId: kid.id, focus: 'C' });
    for (let i = 0; i < 7; i++) s = playMatch(s);
    writeFileSync(SAVE, gzipSync(serialize(s)));
  }
  expect(now).toEqual(JSON.parse(readFileSync(HASHES, 'utf8')));
});

test('a schema-8 save loads, finishes its season, rolls over and reloads', { timeout: 120_000 }, () => {
  const s = parseSave(gunzipSync(readFileSync(SAVE)).toString());
  const rolled = fullSeasonEnd(playOut(s));
  expect(rolled.season).toBe(1);
  expect(parseSave(serialize(fullSeason(rolled))).season).toBe(2);
});
