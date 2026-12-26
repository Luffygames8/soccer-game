// Rules 2: goalkeepers influence saves, and existing careers change over only between seasons.
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { goalChance } from '../src/sim/match';
import { RULES_VERSION } from '../src/sim/rules';
import { SCHEMA } from '../src/sim/generate';
import { parseSave, SaveError, serialize } from '../src/sim/save';

const old = () => gunzipSync(readFileSync('tests/fixtures/c84f9de-season-three.json.gz')).toString();

test('an identical shot is harder to score past a better keeper', () => {
  const [poor, average, good] = [55, 65, 75].map((g) => goalChance(0.12, g, 2));
  expect(average).toBeCloseTo(0.3, 10);
  expect(good).toBeCloseTo(0.3 * Math.exp(-1.5 / 28), 10);
  expect(good).toBeCloseTo(0.284, 3);
  expect(poor).toBeGreaterThan(average);
  // Bounded at twenty points either side, and never outside a probability.
  expect(goalChance(0.12, 99, 2)).toBe(goalChance(0.12, 85, 2));
  expect(goalChance(0.28, 1, 2)).toBeLessThanOrEqual(1);
  expect(goalChance(0.5, 30, 2)).toBe(1);
});

test('rules 1 ignore the keeper', () => {
  expect(goalChance(0.12, 90, 1)).toBe(0.12 / 0.4);
});

test('an existing career finishes its season on the old rules and changes over at rollover', () => {
  let s = parseSave(old());
  expect([s.schema, s.rules]).toEqual([SCHEMA, 1]);
  const season = s.season;
  s = playMatch(s);
  expect(s.rules).toBe(1);
  // A reload part way through changes nothing that follows.
  const reloaded = playMatch(parseSave(serialize(s)));
  expect(serialize(reloaded)).toBe(serialize(playMatch(s)));
  s = reloaded;
  const history = structuredClone(s.history);
  while (s.fixtures.some((f) => f.season === season && !f.result)) {
    s = playMatch(s);
    if (s.season === season) expect(s.rules).toBe(1);
  }
  s = fullSeasonEnd(s);
  expect([s.season, s.rules]).toEqual([season + 1, RULES_VERSION]);
  expect(s.history.slice(0, history.length)).toEqual(history);
  expect(parseSave(serialize(s)).rules).toBe(RULES_VERSION);
});

test('results already played are kept as they were', () => {
  const loaded = parseSave(old());
  const before = loaded.fixtures.filter((f) => f.result).map((f) => JSON.stringify(f));
  const after = playMatch(loaded).fixtures.filter((f) => f.result).map((f) => JSON.stringify(f));
  expect(before.length).toBeGreaterThan(0);
  expect(after.slice(0, before.length)).toEqual(before);
});

test('new careers start on the current rules, and unknown rule versions are refused', () => {
  const s = createCareer(1);
  expect(s.rules).toBe(RULES_VERSION);
  for (const rules of [0, 1.5, RULES_VERSION + 1]) expect(() => parseSave(JSON.stringify({ ...s, rules }))).toThrow(SaveError);
});
