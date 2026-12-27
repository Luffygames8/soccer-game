// Where a two-league season changeover spends its time (TEST FIXTURE). Run with nothing else running:
//   npx vitest run --config vitest.longrun.config.ts tests/perf.longrun.ts
// The careers timed are built once and cached in PERF_DIR (if set), so a before and an after time the same states.
import { expect, test } from 'vitest';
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

/** The settled state whose next Play command resolves the coming round, checked to resolve it exactly once. */
function beforeRound(from: GameState): { ready: GameState; round: number } {
  const target = nextFixture(from)!.id;
  const played = (s: GameState) => s.fixtures.filter((f) => f.season === s.season && f.result).length;
  let ready = from;
  for (let guard = 0; guard < 40; guard++) {
    const out = dispatch(ready, { type: 'play' });
    expect(out.error).toBeNull();
    if (out.state.fixtures.find((f) => f.id === target)!.result) {
      expect(played(ready)).toBe(0);
      expect(out.state.fixtures.filter((f) => f.id === target && f.result)).toHaveLength(1);
      expect(played(out.state)).toBe(from.fixtureClubs.length / 2 * (1 + (from.leagues?.length ?? 0)));
      return { ready, round: played(out.state) };
    }
    ready = settle(out.state);
  }
  throw new Error('the round was never played');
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
      // Two different commands after a changeover: the first may only stop for news, so both are timed.
      const eve = settle(after);
      const { ready, round } = beforeRound(eve);
      out(`${config} year ${year} (ms): ${[
        time('changeover command', () => dispatch(before, { type: 'endSeason', letContractsLapse: true })),
        time('to first interruption', () => dispatch(eve, { type: 'play' })),
        time(`round of ${round} played`, () => dispatch(ready, { type: 'play' })),
        time('copy', () => structuredClone(before)),
        time('serialize', () => serialize(after)),
        time('parse+validate', () => parseSave(text)),
        time('JSON.parse alone', () => JSON.parse(text)),
      ].join(' | ')} | save ${(text.length / 1024).toFixed(0)} KB`);
    }
  }
});
