// One career for the studies of players clubs let go (free-agents.longrun.ts, misread.longrun.ts): every release judged
// by every other club, followed for a fixed time, with the state of the world each season. Not a test by itself.
import { expect } from 'vitest';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { academyMatches, after, releases } from './released-cohort';
import { judge, marks, publicFacts, yardstick } from '../src/sim/evidence';
import { age, ovr } from '../src/sim/ratings';
import { YEAR } from '../src/sim/rules';
import { nextFixture } from '../src/sim/season';
import type { GameState, Person } from '../src/sim/types';

/** One way of judging: the rules version, and anything to switch on around it. */
export interface View { rules: number; during?: <T>(go: () => T) => T }

const r1 = (v: number) => Math.round(v * 10) / 10;
const computers = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);
/** What a club's money started from, which no season may change. */
const books = (x: GameState) => Object.values(x.clubs).map((c) => c.cash - (x.ledgerCarry[c.id] ?? 0) - x.txns.filter((t) => t.clubId === c.id).reduce((a, t) => a + t.amount, 0));

interface Seen { role: string; age: number; real: number; senior: number; /** Academy matches that put him in the cohort, and those a club's evidence covers. */ academyApps: number; evidenceApps: number; /** One row a club: its recruitment quality, then its estimate with and without his club for each way of judging. */ clubs: number[][] }

export function career(rules: number, seed: number, YEARS: number, views: View[]) {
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
      if (!p) { seen.push({ role: '?', age: 0, real: 0, senior: 0, academyApps: 0, evidenceApps: 0, clubs: [] }); continue; }
      const gone: Person = { ...p, clubId: null, squad: 'free', contract: null };
      seen.push({
        role: p.role, age: age(p, was.day), real: r1(ovr(p)), senior: p.seasons.reduce((a, l) => a + l.minutes, 0),
        academyApps: academyMatches(p, was.season), evidenceApps: publicFacts({ ...was, rules: 14 }, p).academy?.apps ?? 0,
        clubs: computers(was).filter((c) => c !== t.from).map((c) => [ys.get(c)!.quality, ...views.flatMap((v) => (v.during ?? ((go) => go()))(() => [p, gone].map((x) => r1(judge({ ...was, rules: v.rules }, c, x, ys.get(c)!).level))))]),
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
