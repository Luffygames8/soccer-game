// Goalkeeper build-up at computer clubs: how many, how they arrived and why they stay. Measured, not tuned.
//   npx vitest run --config vitest.longrun.config.ts tests/keepers.longrun.ts --disableConsoleIntercept
// SEEDS (count, from seed 21) and YEARS may shorten a run. The manager's club, academy keepers, temporary cover
// and players made as emergency cover are left out.
import { expect, test } from 'vitest';
import { createCareer, fullSeason } from './helpers';
import { registered } from '../src/sim/market';
import { age, ovr } from '../src/sim/ratings';
import { serialize } from '../src/sim/save';
import { ROLES, type Role } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const COUNT = Number(process.env.SEEDS ?? 8);
const YEARS = Number(process.env.YEARS ?? 25);
const SEEDS = Array.from({ length: COUNT }, (_, i) => 21 + i);
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const f = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');

const ordinary = (s: GameState, c: string): Person[] => {
  const made = new Set(s.emergencies.map((e) => e.personId));
  return registered(s, c).filter((p) => !made.has(p.id));
};
const keepers = (s: GameState, c: string) => ordinary(s, c).filter((p) => p.role === 'GK').sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id));

test('goalkeeper build-up', () => {
  const byYear: number[][] = Array.from({ length: YEARS + 1 }, () => []);
  const hist: Record<number, number> = {};
  const roles = Object.fromEntries(ROLES.map((r) => [r, [] as number[]])) as Record<Role, number[]>;
  const joined: Record<string, number> = {};
  const left: Record<string, number> = {};
  // Keepers third or lower at their club, at the start of a season.
  const spare = { seasons: 0, minutes: 0, wages: 0, wageBill: 0, ages: [] as number[], gap: [] as number[], stay: 0 };
  let most = 0, bytes = 0;
  for (const seed of SEEDS) {
    let s = createCareer(seed);
    for (let y = 0; y <= YEARS; y++) {
      const before = new Map<string, string>();
      const third: { id: string; club: string }[] = [];
      for (const c of s.fixtureClubs) {
        if (c === s.userClub) continue;
        const ks = keepers(s, c);
        byYear[y].push(ks.length);
        hist[ks.length] = (hist[ks.length] ?? 0) + 1;
        most = Math.max(most, ks.length);
        const squad = ordinary(s, c);
        for (const r of ROLES) if (y >= 5) roles[r].push(squad.filter((p) => p.role === r).length);
        for (const p of ks) before.set(p.id, c);
        spare.wageBill += squad.reduce((t, p) => t + p.contract!.wage, 0);
        for (const p of ks.slice(2)) {
          third.push({ id: p.id, club: c });
          spare.seasons++;
          spare.wages += p.contract!.wage;
          spare.ages.push(age(p, s.day));
          spare.gap.push(ovr(ks[0]) - ovr(p));
        }
      }
      if (y === YEARS) break;
      const from = s.day;
      s = fullSeason(s);
      for (const x of third) spare.minutes += s.people[x.id].seasons.filter((l) => l.season === y).reduce((t, l) => t + l.minutes, 0);
      for (const x of third) spare.stay += +(s.people[x.id].clubId === x.club);
      const moves = s.transfers.filter((t) => t.day >= from && s.people[t.personId].role === 'GK');
      for (const c of s.fixtureClubs) {
        if (c === s.userClub) continue;
        for (const p of keepers(s, c)) {
          if (before.get(p.id) === c) continue;
          const t = [...moves].reverse().find((m) => m.personId === p.id && m.to === c);
          const how = !t ? 'promoted from academy' : t.from ? 'bought from a club' : 'signed unattached';
          joined[how] = (joined[how] ?? 0) + 1;
        }
      }
      for (const [id, c] of before) {
        const p = s.people[id];
        if (p.clubId === c) continue;
        const how = p.squad === 'retired' ? 'retired' : p.clubId ? 'moved to a club' : 'let go';
        left[how] = (left[how] ?? 0) + 1;
      }
    }
    bytes += serialize(s).length / 1e6;
    expect(s.season).toBe(YEARS);
  }
  const clubYears = Object.values(hist).reduce((a, b) => a + b, 0);
  const lines = [
    `goalkeepers, computer clubs, seeds ${SEEDS[0]}-${SEEDS.at(-1)}, ${YEARS} seasons`,
    `mean per club at season start, by year: ${byYear.map((v, i) => (i % 5 === 0 || i === YEARS ? `y${i} ${f(mean(v))}` : '')).filter(Boolean).join('  ')}`,
    `club-seasons by number of keepers: ${Object.entries(hist).map(([k, v]) => `${k}: ${(100 * v / clubYears).toFixed(1)}%`).join('  ')} (most ${most})`,
    `mean by position from year 5: ${ROLES.map((r) => `${r} ${f(mean(roles[r]))}`).join('  ')}`,
    `arrivals: ${JSON.stringify(joined)}   departures: ${JSON.stringify(left)}`,
    `third keeper or lower: ${spare.seasons} player-seasons, ${f(spare.minutes / Math.max(1, spare.seasons), 0)} minutes a season each, ${f(100 * spare.wages / spare.wageBill, 1)}% of wages, mean age ${f(mean(spare.ages), 1)}, ${f(mean(spare.gap), 1)} below the first keeper, ${f(100 * spare.stay / Math.max(1, spare.seasons), 0)}% still there a year later`,
    `save ${f(bytes / COUNT)} MB`,
  ];
  console.log(lines.join('\n'));
});
