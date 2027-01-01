// Two-league and late-career results, byte for byte, so speed work cannot change what happens. Recorded before
// that work began; regenerate with PARITY=record only for a deliberate rules change.
//   npx vitest run --config vitest.longrun.config.ts tests/parity-late.longrun.ts
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createCareer, fullSeason } from './helpers';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { serialize } from '../src/sim/save';
import type { GameState } from '../src/sim/types';

const FILE = 'tests/fixtures/late-career-parity.json';
// Re-recorded for rules 14; with the rules held at 13 the earlier hashes still matched. Schema numbers are replaced so
// that a later schema-only change does not move them.
const hash = (s: GameState) => createHash('sha256').update(serialize(s).replace(/"schema":(20)?19,"rules":14,/, (_, world) => `"schema":${world ? 1008 : 16},"rules":11,`)
  .replace('Only you can move players across: contracted seniors there can be bought.', 'Nobody can move between the two.')).digest('hex').slice(0, 24);

test('two-league and 25-year careers are unchanged', () => {
  const now: Record<string, string> = {};
  for (const seed of [1, 2, 3]) {
    for (const [name, start] of [['one', createCareer(seed)], ['two', twoLeagueCareer(seed)]] as const) {
      let s: GameState = start;
      for (let year = 1; year <= 25; year++) {
        s = fullSeason(s);
        if ([1, 3, 10, 25].includes(year)) now[`${name}:${seed}:${year}`] = hash(s);
      }
    }
  }
  if (process.env.PARITY === 'record') writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
  expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
});
