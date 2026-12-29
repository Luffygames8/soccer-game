// A career saved before watching briefs (rules 11, schema 16) finishes its season exactly as it would have.
// The hashes and the save were recorded on the schema-16 build and must never be re-recorded.
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createCareer, fullSeason, fullSeasonEnd, must, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import type { GameState } from '../src/sim/types';

const HASHES = 'tests/fixtures/legacy-lane-11.json';
const SAVE = 'tests/fixtures/schema16-rules11-save.json.gz';
const hash = (s: GameState) => createHash('sha256').update(serialize(s)).digest('hex').slice(0, 24);
const old = (seed: number): GameState => ({ ...createCareer(seed), schema: 16, rules: 11 });
const playOut = (s: GameState) => { while (nextFixture(s)) s = playMatch(s); return s; };

/** Both scouts keep visiting players, prospects and rival seniors, so every kind of trip is on record. */
function scouting(seed: number, rounds = 14): GameState {
  let s = old(seed);
  for (let i = 0; i < rounds; i++) {
    const known = Object.values(s.dossiers).map((d) => s.people[d.personId]).filter((p) => p.squad === 'pool');
    const senior = Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub);
    for (const [k, list] of [known, senior].entries()) {
      const p = list.sort((a, b) => a.id.localeCompare(b.id))[Math.floor(i / 2)];
      if (p && s.scouts.every((x) => k !== s.scouts.indexOf(x) || !s.assignments.some((a) => a.scoutId === x.id))) s = must(s, { type: 'scout', scoutId: s.scouts[k].id, personId: p.id, region: null });
    }
    s = playMatch(s);
  }
  return s;
}

test('a rules 11 season plays out unchanged', { timeout: 120_000 }, () => {
  const now: Record<string, string> = {};
  for (const seed of [1, 2, 3]) { now[seed] = hash(playOut(old(seed))); now[`${seed}:scouting`] = hash(scouting(seed)); }
  if (process.env.LANE === 'record') {
    writeFileSync(HASHES, `${JSON.stringify(now, null, 2)}\n`);
    // Kept with a scout still out on a trip.
    let s = scouting(1, 7);
    s = must(s, { type: 'scout', scoutId: s.scouts[0].id, personId: Object.values(s.people).find((p) => p.squad === 'senior' && p.clubId !== s.userClub)!.id, region: null });
    writeFileSync(SAVE, gzipSync(serialize(s)));
  }
  expect(now).toEqual(JSON.parse(readFileSync(HASHES, 'utf8')));
});

test('a schema-16 save loads, finishes its season, rolls over and reloads', { timeout: 120_000 }, () => {
  const s = parseSave(gunzipSync(readFileSync(SAVE)).toString());
  expect(s.assignments).toHaveLength(1);
  const rolled = fullSeasonEnd(playOut(s));
  expect(rolled.season).toBe(1);
  expect(parseSave(serialize(fullSeason(rolled))).season).toBe(2);
});
