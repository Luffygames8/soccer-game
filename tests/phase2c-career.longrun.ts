// Long careers measured in plain terms, so one build can be compared with another. Prints; gates are loose.
//   npx vitest run --config vitest.longrun.config.ts phase2c-career     (SEEDS=8 YEARS=25)
import { expect, test } from 'vitest';
import { createCareer, fullSeason } from './helpers';
import { serialize } from '../src/sim/save';
import { age, ovr } from '../src/sim/ratings';
import { POUND } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const SEEDS = Number(process.env.SEEDS ?? 8), YEARS = Number(process.env.YEARS ?? 25);
const median = (x: number[]) => [...x].sort((a, b) => a - b)[x.length >> 1];
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);

/** Money is held in pence. */
const millions = (pence: number) => pence / (POUND * 1e6);

test('cash is reported in millions of pounds', () => expect(millions(1_000_000 * POUND)).toBe(1));

test('long careers', () => {
  const rows: Record<string, number>[] = [];
  for (let i = 0; i < SEEDS; i++) {
    let s: GameState = createCareer(21 + i);
    const gains: number[] = [], stars: number[] = [];
    let spellsUp = 0, spellsDown = 0;
    for (let year = 1; year <= YEARS; year++) {
      const young = Object.values(s.people).filter((p) => p.clubId && age(p, s.day) <= 20).map((p) => [p.id, ovr(p)] as const);
      s = fullSeason(s);
      for (const [id, before] of young) if (s.people[id].clubId) gains.push(ovr(s.people[id]) - before);
      stars.push(Object.values(s.people).filter((p) => p.squad === 'senior' && ovr(p) >= 80).length);
      for (const p of Object.values(s.people)) { const x = (p as { spell?: { k: number } }).spell; if (x?.k === 1) spellsUp++; if (x?.k === -1) spellsDown++; }
    }
    const seniors = Object.values(s.people).filter((p) => p.squad === 'senior');
    rows.push({
      seed: 21 + i, median: median(seniors.map(ovr)), best: Math.max(...seniors.map(ovr)), stars: mean(stars),
      youngGain: mean(gains), gainSD: Math.sqrt(mean(gains.map((g) => (g - mean(gains)) ** 2))), over6: gains.filter((g) => g >= 6).length / gains.length, under05: gains.filter((g) => g < 0.5).length / gains.length, spellsUp: spellsUp / YEARS, spellsDown: spellsDown / YEARS,
      cashM: millions(median(Object.values(s.clubs).map((c) => c.cash))), saveMB: serialize(s).length / 1e6,
    });
  }
  const keys = Object.keys(rows[0]).filter((k) => k !== 'seed');
  const fmt = (r: Record<string, number>) => keys.map((k) => `${k} ${r[k].toFixed(2)}`).join('  ');
  process.stdout.write([...rows.map((r) => `seed ${r.seed}  ${fmt(r)}`), `MEAN     ${fmt(Object.fromEntries(keys.map((k) => [k, mean(rows.map((r) => r[k]))])))}`, ''].join('\n'));
  expect(rows.length).toBe(SEEDS);
});
