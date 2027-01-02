// A trial, on a copy of the code in memory (vitest.misread-trial.config.ts): each club misreads an academy record by its
// own standing opinion of the man, more with weaker staff and fewer matches. Asked for in issue #1 (8288898528).
// With strength 0 the patched code is the game, which the first test proves.
//   CALIBRATE=1 SEEDS=11 npx vitest run --config vitest.misread-trial.config.ts    (many strengths, one world)
//   STRENGTH=.. SEEDS=1 npx vitest run --config vitest.misread-trial.config.ts
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { career } from './free-agents-career';
import { createCareer, fullSeason } from './helpers';
import { judge, publicView, yardstick } from '../src/sim/evidence';
import { parseSave, serialize } from '../src/sim/save';
import type { Person } from '../src/sim/types';

const trial = globalThis as { __misread?: number };
const SEEDS = (process.env.SEEDS ?? '11').split(',').map(Number), YEARS = Number(process.env.YEARS ?? 20), STRENGTH = Number(process.env.STRENGTH ?? 0);
const LADDER = [0, 5, 10, 15, 20, 25, 30];
const at = (k: number) => <T>(go: () => T): T => { const was = trial.__misread; trial.__misread = k; try { return go(); } finally { trial.__misread = was; } };

test('opinions hold still, better evidence and staff narrow them, and the manager\'s view never moves', () => {
  trial.__misread = 0;
  const s = fullSeason(createCareer(11)), clubs = s.fixtureClubs.filter((c) => c !== s.userClub);
  const p = structuredClone(Object.values(s.people).find((x) => x.squad === 'free' && x.youth?.length && !x.seasons.some((l) => l.minutes))!);
  const line = (apps: number) => { p.youth = [{ ...p.youth![0], apps, ratingSum: 6.5 * apps }]; };
  /** What the misreading alone does to this club's estimate. */
  const moved = (c: string, q: number, x: Person = p) => { const y = { ...yardstick(s, c), quality: q }; return at(20)(() => judge(s, c, x, y).level) - at(0)(() => judge(s, c, x, y).level); };
  for (const c of clubs) {
    line(28);
    const weak = Math.abs(moved(c, 0.35)), strong = Math.abs(moved(c, 0.9));
    expect(strong).toBeLessThan(weak);
    // The whole move grows to 14 matches, as the record comes to count, and shrinks after. Per unit of the record used,
    // which is how unsure the club is of it, more matches never make it worse.
    const size = [4, 8, 13, 14, 15, 28, 42, 140].map((n) => { line(n); const m = Math.abs(moved(c, 0.35)); return { m, unsure: m / (n / (n + 11.9)) }; });
    for (let i = 1; i < size.length; i++) {
      if (i <= 3) expect(size[i].m).toBeGreaterThan(size[i - 1].m); else expect(size[i].m).toBeLessThan(size[i - 1].m);
      expect(size[i].unsure).toBeLessThanOrEqual(size[i - 1].unsure + 1e-9);
    }
    line(28);
    // The same way and by the same amount with a club or without, and after a reload.
    expect(moved(c, 0.5, { ...p, clubId: clubs[0], squad: 'senior' })).toBeCloseTo(moved(c, 0.5));
    const again = parseSave(serialize(s));
    expect(at(20)(() => judge(again, c, p).level)).toBe(at(20)(() => judge(s, c, p).level));
    // Senior football takes over.
    const line0 = Object.values(s.people).flatMap((x) => x.seasons)[0];
    const played = { ...p, seasons: [{ ...line0, season: s.season - 1, apps: 30, minutes: 2700, ratingSum: 195 }] };
    expect(Math.abs(moved(c, 0.5, played))).toBeLessThan(0.05);
    expect(moved(c, 0.5, { ...p, youth: [] })).toBe(0);
  }
  expect(at(20)(() => publicView(s, p))).toEqual(at(0)(() => publicView(s, p)));
});

test.each(SEEDS)('seed %i', { timeout: 3_600_000 }, (seed) => {
  mkdirSync('test-output', { recursive: true });
  const run = (k: number, views: number[]) => { trial.__misread = k; return career(14, seed, YEARS, views.map((v) => ({ rules: 14, during: at(v) }))); };
  if (process.env.CALIBRATE) { writeFileSync(`test-output/misread-calibrate-${seed}.json`, JSON.stringify({ ladder: LADDER, rows: run(0, LADDER).rows })); return; }
  expect(STRENGTH).toBeGreaterThan(0);
  writeFileSync(`test-output/misread-${seed}.json`, JSON.stringify({ seed, strength: STRENGTH, game: run(0, [0, STRENGTH]), trial: run(STRENGTH, [0, STRENGTH]) }));
});
