// Where a two-league season changeover spends its time (TEST FIXTURE). Run with nothing else running:
//   npx vitest run --config vitest.longrun.config.ts tests/perf.longrun.ts
// The careers timed are built once and cached in PERF_DIR (if set), so a before and an after time the same states.
import { test } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { createCareer, dispatch, fullSeason, must, playMatch, settle } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import type { GameState } from '../src/sim/types';

const DIR = process.env.PERF_DIR ?? '';
const YEARS = [1, 10, 25];
const RUNS = Number(process.env.PERF_RUNS ?? 7);
const out = (line: string) => process.stdout.write(`${line}\n`);

/** The career just after its last match of the given year, before the changeover. */
function states(config: 'one' | 'two'): Record<number, GameState> {
  const made: Record<number, GameState> = {};
  const file = (y: number) => `${DIR}/perf-${config}-${y}.json`;
  if (DIR && YEARS.every((y) => existsSync(file(y)))) {
    for (const y of YEARS) made[y] = parseSave(readFileSync(file(y), 'utf8'));
    return made;
  }
  let s = config === 'two' ? twoLeagueCareer(1) : createCareer(1);
  for (let y = 1; y <= Math.max(...YEARS); y++) {
    if (YEARS.includes(y)) {
      let t = s;
      while (nextFixture(t)) t = playMatch(t);
      made[y] = t;
      if (DIR) writeFileSync(file(y), serialize(t));
    }
    if (y < Math.max(...YEARS)) s = fullSeason(s);
  }
  return made;
}

function time(label: string, run: () => void): string {
  const ms: number[] = [];
  for (let i = 0; i < RUNS; i++) { const at = performance.now(); run(); ms.push(performance.now() - at); }
  ms.sort((a, b) => a - b);
  return `${label} ${ms[Math.floor(RUNS / 2)].toFixed(1)} (${ms[RUNS - 1].toFixed(1)})`;
}

test('where the time goes: median (slowest) ms over repeated runs', () => {
  for (const config of ['one', 'two'] as const) {
    const at = states(config);
    for (const year of YEARS) {
      let s = at[year];
      // Settle anything waiting and walk to the eve of the changeover, so only the last step is timed.
      s = settle(s);
      let before = s;
      for (let guard = 0; guard < 20; guard++) {
        const next = must(before, { type: 'endSeason', letContractsLapse: true });
        if (next.season !== before.season) break;
        before = settle(next);
      }
      const after = dispatch(before, { type: 'endSeason', letContractsLapse: true }).state;
      const text = serialize(after);
      const eve = settle(after);
      out(`${config} year ${year} (ms): ${[
        time('changeover command', () => dispatch(before, { type: 'endSeason', letContractsLapse: true })),
        time('match command', () => dispatch(eve, { type: 'play' })),
        time('copy', () => structuredClone(before)),
        time('serialize', () => serialize(after)),
        time('parse+validate', () => parseSave(text)),
        time('JSON.parse alone', () => JSON.parse(text)),
      ].join(' | ')} | save ${(text.length / 1024).toFixed(0)} KB`);
    }
  }
});
