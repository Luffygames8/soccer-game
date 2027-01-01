// Players clubs let go, under rules 13 and rules 14 on the same seeds: how each club would judge them the day before and
// the day of release, who finds a club and who plays within a fixed time, and what it does to the world around them. Releases
// come from the game's record of moves, so one answered in the same summer is counted (tests/released-cohort.ts).
// A measurement: it asserts only that each career keeps its own rules and that every club's ledger still adds up.
//   SEEDS=1,2 YEARS=20 npx vitest run --config vitest.longrun.config.ts tests/free-agents.longrun.ts
//   node scripts/free-agents.mjs 1,2
import { test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 14 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { career } from './free-agents-career';

const SEEDS = (process.env.SEEDS ?? '1').split(',').map(Number), YEARS = Number(process.env.YEARS ?? 20);
const play = (rules: number, seed: number) => { held.rules = rules; return career(rules, seed, YEARS, [{ rules: 13 }, { rules: 14 }]); };

test.each(SEEDS)('seed %i, rules 13 against rules 14', { timeout: 3_600_000 }, (seed) => {
  const out = { years: YEARS, rules13: play(13, seed), rules14: play(14, seed) };
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/free-agents-${seed}.json`, JSON.stringify(out));
});
