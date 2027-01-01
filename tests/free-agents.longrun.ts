// Players without a club under rules 13 and under rules 14, same seeds: how well clubs judge them, who finds a new
// club and who plays, and what it does to squads, money and young players' minutes. A measurement: the only
// assertion is that each career keeps its own rules. SEEDS=1,2 YEARS=20; results go to test-output/.
//   SEEDS=1,2 npx vitest run --config vitest.longrun.config.ts tests/free-agents.longrun.ts
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 14 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { judge, publicFacts, yardstick } from '../src/sim/evidence';
import { sameMarket } from '../src/sim/leagues';
import { age, ovr } from '../src/sim/ratings';
import { YEAR } from '../src/sim/rules';
import { nextFixture } from '../src/sim/season';
import type { GameState, Person } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '1').split(',').map(Number), YEARS = Number(process.env.YEARS ?? 20);
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const computers = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);

/** One row for each player a club let go: what clubs then thought of them under each rule, and what became of them. */
interface Let { id: string; season: number; role: string; age: number; real: number; before: boolean; academyApps: number; est13: number; est14: number; signed: number | null; how: string | null; minutes: number; mins: number | null }

function career(rules: number, seed: number) {
  held.rules = rules;
  let s = createCareer(seed), seen = 0;
  const rows = new Map<string, Let>(), world: object[] = [];
  const opinions = (p: Person, as: number, ys: ReturnType<typeof yardstick>[]) => { const v = { ...s, rules: as }; return mean(computers(s).map((c, i) => judge(v, c, p, ys[i]).level)); };
  const note = () => {
    for (const t of s.transfers.slice(seen)) {
      // The latest time he was let go is the one a signing answers.
      const r = [...rows.values()].filter((x) => x.id === t.personId).at(-1);
      if (!t.to || !r || r.signed !== null) continue;
      r.signed = t.day;
      r.how = t.to === s.userClub ? 'manager' : (s.interest ?? []).find((x) => x.personId === t.personId && x.clubId === t.to && x.status === 'signed')?.reason ?? 'season turn';
      r.mins = 0;
    }
    seen = s.transfers.length;
  };
  for (let year = 0; year < YEARS; year++) {
    while (nextFixture(s)) { s = playMatch(s); note(); }
    const played = s.season, latest = new Map([...rows.values()].map((r) => [r.id, r]));
    for (const r of latest.values()) if (r.signed !== null) r.mins! += s.people[r.id]?.seasons.filter((l) => l.season === played).reduce((t, l) => t + l.minutes, 0) ?? 0;
    s = fullSeasonEnd(s);
    note();
    expect(s.rules).toBe(rules);
    const ys = computers(s).map((c) => yardstick(s, c));
    for (const p of Object.values(s.people)) {
      if (p.squad !== 'free' || p.unattachedSeasons !== 1 || !sameMarket(s, computers(s)[0], p)) continue;
      const f = publicFacts({ ...s, rules: 14 }, p);
      rows.set(`${s.season}:${p.id}`, { id: p.id, season: s.season, role: p.role, age: age(p, s.day), real: ovr(p), before: p.seasons.some((l) => l.minutes > 0), academyApps: f.academy?.apps ?? 0,
        minutes: f.minutes, est13: opinions(p, 13, ys), est14: opinions(p, 14, ys), signed: null, how: null, mins: null });
    }
    const people = Object.values(s.people), clubs = computers(s);
    const squads = clubs.map((c) => people.filter((p) => p.clubId === c && p.squad === 'senior' && !p.temporary));
    world.push({
      season: s.season, squad: mean(squads.map((q) => q.length)), crowded: squads.filter((q) => q.filter((p) => p.role === 'GK').length >= 4).length,
      best14: mean(ys.map((y) => y.mean)), youthMinutes: people.reduce((t, p) => t + p.seasons.filter((l) => l.season === played && clubs.includes(l.clubId) && age(p, l.season * YEAR) <= 21).reduce((m, l) => m + l.minutes, 0), 0),
      debt: clubs.filter((c) => s.clubs[c].cash < 0).length, lowest: Math.min(...clubs.map((c) => s.clubs[c].cash)), managerCash: s.clubs[s.userClub].cash,
      cover: s.emergencies.length, pages: JSON.stringify(s).length,
    });
  }
  return { seed, rows: [...rows.values()], world };
}

test.each(SEEDS)('seed %i, rules 13 against rules 14', { timeout: 3_600_000 }, (seed) => {
  const out = { rules13: career(13, seed), rules14: career(14, seed) };
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/free-agents-${seed}.json`, JSON.stringify(out));
});
