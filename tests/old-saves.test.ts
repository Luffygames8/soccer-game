// A career written by every earlier save version still opens, keeps what was in it, and plays on.
// The files were written by the builds themselves (tools/review/record-save.mjs) and are never recorded again.
import { expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { dispatch, fullSeasonEnd, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { SCHEMA } from '../src/sim/generate';
import { RULES_VERSION, YEAR } from '../src/sim/rules';
import { nextFixture } from '../src/sim/season';
import type { GameState } from '../src/sim/types';

const DIR = 'tests/fixtures/old-saves';
const recorded = readdirSync(DIR).map((f): [string, () => string] => [f, () => brotliDecompressSync(readFileSync(`${DIR}/${f}`)).toString()]);
// Earlier fixtures cover the versions the folder does not hold.
const saves: [string, () => string][] = [...recorded,
  ...['c84f9de-season-three', 'schema8-save', 'schema15-9e5c540-save', 'schema15-rules10-save']
    .map((f): [string, () => string] => [f, () => gunzipSync(readFileSync(`tests/fixtures/${f}.json.gz`)).toString()])];

test('there is a save from every earlier version', () => {
  const versions = new Set(saves.map(([, read]) => JSON.parse(read()).schema as number));
  expect([...versions].sort((a, b) => a - b)).toEqual(Array.from({ length: SCHEMA - 1 }, (_, i) => i + 1));
});

/** What the documented repairs add or date. Everything else must come through untouched. */
function withoutRepairs(s: GameState, from: number) {
  const copy = structuredClone(s);
  copy.schema = 0;
  for (const p of Object.values(copy.people)) {
    if (from < 9) delete p.planOwn;
    if (from < 14) delete p.schooled;
    // Only the first schema 15 build's undated comparison is dropped.
    if (from === 15 && p.skillStart && p.skillStart.day === undefined) delete p.skillStart;
  }
  if (from < 5) for (const x of copy.coaching ?? []) delete (x as Partial<typeof x>).from;
  return copy;
}

test.each(saves)('%s opens, keeps its contents and plays on the same after a reload', { timeout: 120_000 }, (_, read) => {
  const text = read();
  const raw = JSON.parse(text) as GameState;
  let s = parseSave(text);
  expect(s.schema).toBe(SCHEMA);
  expect(s.rules, 'rules change only at a new season').toBe(raw.rules);
  expect(withoutRepairs(s, raw.schema)).toEqual(withoutRepairs(raw, raw.schema));
  // Opening twice is opening once.
  expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));

  // The repairs themselves.
  if (raw.schema < 5) for (const x of s.coaching ?? []) expect(x.from).toBe(x.started ? x.season * YEAR : s.day);
  if (raw.schema < 9) {
    for (const p of Object.values(s.people)) expect(p.planOwn, p.id).toBe(p.clubId === s.userClub && p.focus ? true : undefined);
  }
  if (raw.schema < 14) for (const m of s.milestones) if (m.type === 'professional') expect(s.people[m.personId].schooled?.[m.clubId]).toBeLessThanOrEqual(m.day);

  while (nextFixture(s)) s = playMatch(s);
  expect(s.rules).toBe(raw.rules);
  const season = s.season;
  s = fullSeasonEnd(s);
  expect([s.season, s.rules]).toEqual([season + 1, RULES_VERSION]);
  expect(s.history).toHaveLength(season + 1);
  // One copy keeps playing, the other is reloaded before every match.
  let twin = s;
  for (let i = 0; i < 3; i++) { s = playMatch(s); twin = playMatch(parseSave(serialize(twin))); }
  expect(serialize(twin)).toBe(serialize(s));
  expect(dispatch(parseSave(serialize(s)), { type: 'autoLineup' }).error).toBeNull();
});
