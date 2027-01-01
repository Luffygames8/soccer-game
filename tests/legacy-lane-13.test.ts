// A career saved on rules 13 (schema 18) finishes its season on this build exactly as it would have on its own.
// The save and the hashes were made by that build, `1161f82`, and must never be recorded again.
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { fullSeasonEnd, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';

const HASHES = 'tests/fixtures/legacy-lane-13.json';
const SAVE = 'tests/fixtures/old-saves/schema18-rules13-1161f82.json.br';

test('a schema 18 save plays its season out unchanged, match by match, and only then takes the new rules', { timeout: 60_000 }, () => {
  let s = parseSave(brotliDecompressSync(readFileSync(SAVE)).toString());
  expect(s.rules).toBe(13);
  const now: string[] = [];
  while (nextFixture(s)) { s = playMatch(s); now.push(createHash('sha256').update(serialize(s).replace(/"schema":\d+,/, '"schema":18,')).digest('hex').slice(0, 24)); }
  expect(now.length).toBeGreaterThan(0);
  if (process.env.LANE === 'record') writeFileSync(HASHES, `${JSON.stringify(now, null, 2)}\n`);
  expect(now).toEqual(JSON.parse(readFileSync(HASHES, 'utf8')));
  expect(s.rules).toBe(13);
  expect(fullSeasonEnd(s).rules).toBeGreaterThan(13);
});
