// The computer world over many seasons under rules 12 and under rules 13, same seeds: goalkeepers per club, youth
// minutes, debt and save size. A measurement: the only assertion is that each career keeps its own rules.
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 13 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { createCareer, fullSeason } from './helpers';
import { serialize } from '../src/sim/save';
import { YEAR } from '../src/sim/rules';
import { age } from '../src/sim/ratings';

const SEEDS = 8, SEASONS = 20, AT = [1, 5, 10, 20];

/** The size stored as UTF-8: an accented letter in a name takes two bytes, not one. */
function bytes(text: string): number {
  const size = new TextEncoder().encode(text).length;
  expect(size).toBe(Buffer.byteLength(text, 'utf8'));
  return size;
}

function career(rules: number, seed: number) {
  held.rules = rules;
  let s = createCareer(seed);
  const out = [];
  for (let year = 1; year <= SEASONS; year++) {
    s = fullSeason(s);
    expect(s.rules).toBe(rules);
    if (!AT.includes(year)) continue;
    const computers = s.fixtureClubs.filter((c) => c !== s.userClub);
    const people = Object.values(s.people);
    const keepers = computers.map((c) => people.filter((p) => p.clubId === c && p.squad === 'senior' && p.role === 'GK' && !p.temporary).length);
    const played = year - 1;
    out.push({
      season: year, keepers, mostKeepers: Math.max(...keepers),
      youthMinutes: people.reduce((t, p) => t + p.seasons.filter((l) => l.season === played && computers.includes(l.clubId) && age(p, l.season * YEAR) <= 21).reduce((m, l) => m + l.minutes, 0), 0),
      computersInDebt: computers.filter((c) => s.clubs[c].cash < 0).length,
      lowestComputerCash: Math.min(...computers.map((c) => s.clubs[c].cash)),
      managerCash: s.clubs[s.userClub].cash,
      saveBytes: bytes(serialize(s)),
    });
  }
  return { seed, out };
}

test('the computer world over twenty seasons, rules 12 against rules 13', () => {
  const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
  const arms = { rules12: seeds.map((x) => career(12, x)), rules13: seeds.map((x) => career(13, x)) };
  const summary = Object.fromEntries(Object.entries(arms).map(([name, rows]) => [name, AT.map((season, i) => {
    const at = rows.map((r) => r.out[i]);
    const mean = (f: (x: typeof at[number]) => number) => Math.round(at.reduce((t, x) => t + f(x), 0) / at.length);
    const clubs = at.flatMap((x) => x.keepers);
    return {
      season, keepersPerClub: +(clubs.reduce((a, b) => a + b, 0) / clubs.length).toFixed(2), clubsWithFourOrMore: clubs.filter((k) => k >= 4).length,
      clubs: clubs.length, mostKeepers: Math.max(...clubs), youthMinutes: mean((x) => x.youthMinutes), computersInDebt: at.reduce((t, x) => t + x.computersInDebt, 0),
      lowestComputerCash: Math.min(...at.map((x) => x.lowestComputerCash)), managerCash: mean((x) => x.managerCash), saveBytes: mean((x) => x.saveBytes),
    };
  })]));
  mkdirSync('test-output', { recursive: true });
  writeFileSync('test-output/rules-world.json', JSON.stringify({ summary, arms }, null, 2));
});
