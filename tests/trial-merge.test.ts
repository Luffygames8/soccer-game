// Where the scouting work (schema 17, rules 12) and the match work (match orders, captain) meet.
import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { createCareer, dispatch, fullSeasonEnd, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { SCHEMA } from '../src/sim/generate';
import { nextFixture } from '../src/sim/season';
import type { GameState } from '../src/sim/types';

const must = (s: GameState, c: Parameters<typeof dispatch>[1]) => {
  const out = dispatch(s, c);
  expect(out.error).toBeNull();
  return out.state;
};

test('match orders saved by a schema 16 build are kept when the save moves to schema 17', () => {
  const raw = JSON.parse(brotliDecompressSync(readFileSync('tests/fixtures/old-saves/schema16-rules11-3bdeb19.json.br')).toString()) as GameState;
  raw.clubs[raw.userClub].plan = { behind: 'attack', ahead: 'defend' };
  let s = parseSave(JSON.stringify(raw));
  expect([s.schema, s.rules]).toEqual([SCHEMA, 11]);
  expect(s.clubs[s.userClub].plan).toEqual({ behind: 'attack', ahead: 'defend' });
  while (nextFixture(s)) s = playMatch(s);
  s = fullSeasonEnd(s);
  expect(s.clubs[s.userClub].plan).toEqual({ behind: 'attack', ahead: 'defend' });
});

test('match orders, staff scouting and a watch run together and reload the same', () => {
  let s = createCareer(16);
  s = must(s, { type: 'plan', when: 'behind', approach: 'attack' });
  s = must(s, { type: 'delegate', key: 'scouting', value: true });
  let twin = s;
  for (let i = 0; i < 6; i++) { s = playMatch(s); twin = playMatch(parseSave(serialize(twin))); }
  expect(serialize(twin)).toBe(serialize(s));
  expect(Object.keys(s.dossiers).length).toBeGreaterThan(0);
  expect(s.clubs[s.userClub].plan).toEqual({ behind: 'attack' });
});
