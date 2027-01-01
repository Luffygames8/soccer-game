// Players clubs let go, under rules 13 and rules 14 on the same seeds: how each club would judge them the day before and
// the day of release, who finds a club and who plays within a fixed time, and what it does to the world around them. Releases
// come from the game's record of moves, so one answered in the same summer is counted (tests/released-cohort.ts).
// A measurement: it asserts only that each career keeps its own rules and that every club's ledger still adds up.
//   SEEDS=1,2 YEARS=20 npx vitest run --config vitest.longrun.config.ts tests/free-agents.longrun.ts
//   node scripts/free-agents.mjs 1,2
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 14 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { after, releases } from './released-cohort';
import { judge, marks, yardstick } from '../src/sim/evidence';
import { age, ovr } from '../src/sim/ratings';
import { YEAR } from '../src/sim/rules';
import { nextFixture } from '../src/sim/season';
import type { GameState, Person } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '1').split(',').map(Number), YEARS = Number(process.env.YEARS ?? 20);
const r1 = (v: number) => Math.round(v * 10) / 10;
const computers = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);
/** What a club's money started from, which no season may change. */
const books = (x: GameState) => Object.values(x.clubs).map((c) => c.cash - (x.ledgerCarry[c.id] ?? 0) - x.txns.filter((t) => t.clubId === c.id).reduce((a, t) => a + t.amount, 0));

interface Seen { role: string; age: number; real: number; senior: number; academyApps: number; /** One row a club: its recruitment quality, then its estimate held and released under rules 13, held and released under rules 14. */ clubs: number[][] }

function career(rules: number, seed: number) {
  held.rules = rules;
  let s = createCareer(seed), counted = 0;
  const opened = books(s), seen: Seen[] = [], world: object[] = [];
  /** The men just let go, as they stood in the state before, so nothing but the release itself has changed. */
  const note = (was: GameState) => {
    const fresh = s.transfers.slice(counted).filter((t) => t.from && !t.to);
    counted = s.transfers.length;
    if (!fresh.length) return;
    const league = marks(was), ys = new Map(computers(was).map((c) => [c, yardstick(was, c, league)]));
    for (const t of fresh) {
      const p = was.people[t.personId] as Person | undefined;
      // Brought in and let go between two matches: there is no state to judge him in.
      if (!p) { seen.push({ role: '?', age: 0, real: 0, senior: 0, academyApps: 0, clubs: [] }); continue; }
      const gone: Person = { ...p, clubId: null, squad: 'free', contract: null };
      seen.push({
        role: p.role, age: age(p, was.day), real: r1(ovr(p)), senior: p.seasons.reduce((a, l) => a + l.minutes, 0),
        academyApps: (p.youth ?? []).filter((l) => l.season > was.season - 3).reduce((a, l) => a + l.apps, 0),
        clubs: computers(was).filter((c) => c !== t.from).map((c) => [ys.get(c)!.quality, ...[13, 14].flatMap((as) => [p, gone].map((x) => r1(judge({ ...was, rules: as }, c, x, ys.get(c)!).level)))]),
      });
    }
  };
  for (let year = 0; year < YEARS; year++) {
    while (nextFixture(s)) { const was = s; s = playMatch(s); note(was); }
    const played = s.season, was = s;
    s = fullSeasonEnd(s);
    note(was);
    expect(s.rules).toBe(rules);
    expect(books(s)).toEqual(opened);
    const people = Object.values(s.people), clubs = computers(s);
    const squads = clubs.map((c) => people.filter((p) => p.clubId === c && p.squad === 'senior' && !p.temporary));
    world.push({
      season: s.season, squad: squads.reduce((t, q) => t + q.length, 0) / squads.length, crowded: squads.filter((q) => q.filter((p) => p.role === 'GK').length >= 4).length,
      best14: clubs.reduce((t, c) => t + yardstick(s, c).mean, 0) / clubs.length,
      youthMinutes: people.reduce((t, p) => t + p.seasons.filter((l) => l.season === played && clubs.includes(l.clubId) && age(p, l.season * YEAR) <= 21).reduce((m, l) => m + l.minutes, 0), 0),
      debt: clubs.filter((c) => s.clubs[c].cash < 0).length, lowest: Math.min(...clubs.map((c) => s.clubs[c].cash)), managerCash: s.clubs[s.userClub].cash, cover: s.emergencies.length,
    });
  }
  const all = releases(s.transfers);
  expect(all.length).toBe(seen.length);
  const rows = all.map((r, i) => {
    const next = all.slice(i + 1).find((x) => x.personId === r.personId);
    return { ...seen[i], id: r.personId, from: r.from === s.userClub ? 'manager' : 'computer', first: r.first, sameTurn: !!r.signed?.sameTurn, to: r.signed && (r.signed.to === s.userClub ? 'manager' : 'computer'), ...after(r, s.people[r.personId], YEARS, next?.first) };
  });
  return { seed, rows, world };
}

test.each(SEEDS)('seed %i, rules 13 against rules 14', { timeout: 3_600_000 }, (seed) => {
  const out = { years: YEARS, rules13: career(13, seed), rules14: career(14, seed) };
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/free-agents-${seed}.json`, JSON.stringify(out));
});
