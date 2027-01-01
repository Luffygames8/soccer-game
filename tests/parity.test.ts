// Ordinary single-league careers must not change while a second league is built beside them. The hashes
// were recorded before any two-league code; regenerate with PARITY=record only for a deliberate change.
import { expect, test, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const held = vi.hoisted(() => ({ rules: 0 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<{ RULES_VERSION: number }>();
  return { ...real, get RULES_VERSION() { return held.rules || real.RULES_VERSION; } };
});
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const FILE = 'tests/fixtures/single-league-parity.json';
/** What the last build on rules 13 recorded (`1161f82`). Never recorded again. */
const RULES13 = 'tests/fixtures/single-league-parity-rules13.json';
// Re-recorded for rules 14, which changes how computer clubs judge players with an academy record and lets them sign
// backups. With the rules held at 13 the earlier hashes, kept in their own file, must still match. The labels below are replaced so that a later schema-only change does not move them.
const hash = (s: GameState) => createHash('sha256').update(serialize(s).replace(/"schema":19,"rules":1[34],/, '"schema":16,"rules":11,')).digest('hex').slice(0, 24);

/** Scouting, a desk, a trialist, a bid and lapsing contracts, so the market paths are covered too. */
function busy(seed: number): GameState {
  let s = must(createCareer(seed), { type: 'project', kind: 'desk', region: 'Iberia' });
  s = must(s, { type: 'scout', scoutId: s.scouts[0].id, personId: null, region: 'Iberia' });
  s = must(s, { type: 'delegate', key: 'contracts', value: false });
  for (let i = 0; i < 3; i++) s = playMatch(s);
  const prospect = Object.values(s.people).filter((p) => p.squad === 'pool' && age(p, s.day) <= 18).sort((a, b) => a.id.localeCompare(b.id))[0];
  const tried = dispatch(settle(s), { type: 'signTrial', personId: prospect.id, to: 'academy' });
  if (!tried.error) s = tried.state;
  for (const p of Object.values(s.people).filter((x) => x.squad === 'senior' && x.clubId !== s.userClub).sort((a, b) => a.id.localeCompare(b.id)).slice(0, 4)) {
    const bid = dispatch(settle(s), { type: 'bid', personId: p.id, fee: 100_000_000 });
    if (!bid.error) s = bid.state;
  }
  while (nextFixture(s)) s = playMatch(s);
  s = fullSeasonEnd(s);
  for (let i = 0; i < 14; i++) s = playMatch(s);
  return s;
}

function snapshots(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const seed of [1, 2, 3]) {
    let s = createCareer(seed);
    out[`${seed}:day0`] = hash(s);
    for (let i = 0; i < 7; i++) s = playMatch(s);
    out[`${seed}:round7`] = hash(s);
    for (let season = 1; season <= (seed === 1 ? 10 : 3); season++) {
      while (nextFixture(s)) s = playMatch(s);
      s = fullSeasonEnd(s);
      if ([1, 3, 10].includes(season)) out[`${seed}:season${season}`] = hash(s);
    }
    out[`${seed}:busy`] = hash(busy(seed));
  }
  return out;
}

test('ordinary careers are byte for byte what they were before the second league', { timeout: 120_000 }, () => {
  const now = snapshots();
  if (process.env.PARITY === 'record') writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
  expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')));
});

test('with the rules held at 13 they are what the rules 13 build made them', { timeout: 120_000 }, () => {
  held.rules = 13;
  try { expect(snapshots()).toEqual(JSON.parse(readFileSync(RULES13, 'utf8'))); } finally { held.rules = 0; }
});
