// Rival recruitment (rules 11) against the previous rules (rules 10): same seeds, same staff handling of the
// manager's club (playMatch and fullSeasonEnd answer offers and decisions exactly as in the other long runs).
// Measured and printed; the only gates are basic invariants. Run from the repository root with:
//   npx vitest run --config vitest.longrun.config.ts tests/recruit-balance.longrun.ts --disableConsoleIntercept
// SEEDS (count, from seed 21) and YEARS may shorten a run; the defaults are 8 seeds x 25 seasons.
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, playSeason } from './helpers';
import { needs, shortlist } from '../src/sim/recruit';
import { serialize } from '../src/sim/save';
import { coverageGaps } from '../src/sim/generate';
import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
import { SENIOR_MIN, YEAR } from '../src/sim/rules';
import type { Club, GameState } from '../src/sim/types';

const SEED_COUNT = Number(process.env.SEEDS ?? 8);
const YEARS = Number(process.env.YEARS ?? 25);
const SEEDS = Array.from({ length: SEED_COUNT }, (_, i) => 21 + i);
const POLICIES: Club['policy'][] = ['academy', 'trader', 'challenger', 'veteran'];
const YOUNG = 21;

interface Deal { policy: Club['policy']; age: number; fee: number }

interface Run {
  seed: number;
  rules: 10 | 11;
  /** Per season, from the snapshot taken before rollover or from the final books. */
  signings: number[]; moves: number[]; offers: number[];
  debt: number[]; lowest: number[]; topShare: number[];
  champions: string[];
  sizes: number[]; gapClubs: number; underClubs: number; ovrs: number[];
  youthMin: number; totalMin: number;
  /** Clubs shortlisting each shortlisted player, one value per player per season (rules 11 only). */
  shortCounts: number[] | null;
  emergencies: number; emergenciesUser: number;
  deals: Deal[];
  bytes: number[]; ms: number[];
  violations: string[];
}

/** Season-start squads, cover and ability, from the state after rollover. */
function seasonStart(s: GameState, run: Run): void {
  for (const c of s.fixtureClubs) {
    const squad = members(s, c, 'senior');
    run.sizes.push(squad.length);
    run.ovrs.push(...squad.map(ovr));
    if (squad.length < SENIOR_MIN) { run.underClubs++; run.violations.push(`${s.season} ${c} senior ${squad.length}`); }
    if (coverageGaps(squad).length) { run.gapClubs++; run.violations.push(`${s.season} ${c} cover ${coverageGaps(squad).join(',')}`); }
  }
}

/** Computer clubs' shortlists for the first window, sampled on a copy with nothing skipped. */
function shortlistCounts(s: GameState): number[] {
  const probe = structuredClone(s);
  const clubs = probe.fixtureClubs.filter((c) => c !== probe.userClub);
  const counts = new Map<string, number>();
  for (const club of clubs) {
    const seen = new Set<string>();
    for (const need of needs(probe, club)) for (const t of shortlist(probe, club, need, new Set())) seen.add(t.person.id);
    for (const id of seen) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts.values()];
}

function run(seed: number, rules: 10 | 11): Run {
  let s: GameState = createCareer(seed);
  const out: Run = {
    seed, rules, signings: [], moves: [], offers: [], debt: [], lowest: [], topShare: [], champions: [],
    sizes: [], gapClubs: 0, underClubs: 0, ovrs: [], youthMin: 0, totalMin: 0,
    shortCounts: rules === 11 ? [] : null, emergencies: 0, emergenciesUser: 0, deals: [], bytes: [], ms: [], violations: [],
  };
  // Opening state: the career is created on the current rules, then pinned. Rollover bumps the pin, so it is set again every season.
  for (let season = 0; season < YEARS; season++) {
    s.rules = rules;
    if (season === 0) seasonStart(s, out);
    const t0 = performance.now();
    s = playSeason(s);
    // Bids, fixture minutes and plans are pruned at rollover, so they are read from the season just played.
    if (s.rules !== rules) out.violations.push(`${season} pin changed mid-season to ${s.rules}`);
    out.offers.push(s.bids.filter((b) => Math.floor(b.day / YEAR) === season && b.seller === s.userClub).length);
    for (const f of s.fixtures) {
      if (f.season !== season || !f.result) continue;
      for (const p of f.result.players) {
        out.totalMin += p.minutes;
        if (age(s.people[p.personId], f.day) <= YOUNG) out.youthMin += p.minutes;
      }
    }
    s = fullSeasonEnd(s);
    out.ms.push(performance.now() - t0);
    if (s.season !== season + 1) out.violations.push(`rollover did not advance: season ${s.season}`);
    const cash = s.fixtureClubs.map((c) => s.clubs[c].cash);
    for (const c of cash) if (!Number.isFinite(c)) out.violations.push(`${season} non-finite cash`);
    out.debt.push(cash.filter((c) => c < 0).length);
    out.lowest.push(Math.min(...cash) / 1e8);
    const positive = cash.filter((c) => c > 0);
    out.topShare.push(positive.length ? Math.max(...positive) / positive.reduce((a, b) => a + b, 0) : 0);
    out.champions.push(s.history.at(-1)!.champion);
    seasonStart(s, out);
    if (rules === 11) out.shortCounts!.push(...shortlistCounts(s));
    out.bytes.push(serialize(s).length);
  }
  // Transfers, emergencies and the books are kept for the whole career, so these are read at the end.
  for (const t of s.transfers) {
    const k = Math.floor(t.day / YEAR);
    if (k < 0 || k >= YEARS || !t.to || t.to === s.userClub) continue;
    out.signings[k] = (out.signings[k] ?? 0) + 1;
    if (t.from && t.from !== s.userClub) out.moves[k] = (out.moves[k] ?? 0) + 1;
    out.deals.push({ policy: s.clubs[t.to].policy, age: age(s.people[t.personId], t.day), fee: t.fee });
  }
  out.emergencies = s.emergencies.length;
  out.emergenciesUser = s.emergencies.filter((e) => e.clubId === s.userClub).length;
  return out;
}

// ---- reporting -------------------------------------------------------------------------------------------

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const median = (v: number[]) => { const a = [...v].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
const fx = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');
/** Mean across seeds with the min to max across seeds in brackets. */
const spread = (v: number[], d = 1) => (v.length ? `${fx(mean(v), d)} [${fx(Math.min(...v), d)}-${fx(Math.max(...v), d)}]` : 'n/a');
const seasonMean = (v: number[]) => mean(v.map((x) => x ?? 0));

function summarise(runs: Run[]) {
  const rows: [string, string][] = [];
  const per = (f: (r: Run) => number) => runs.map(f);
  rows.push(['Signings by computer clubs per season', spread(per((r) => r.signings.reduce((a, b) => a + (b ?? 0), 0) / YEARS))]);
  rows.push(['Computer-to-computer moves per season', spread(per((r) => r.moves.reduce((a, b) => a + (b ?? 0), 0) / YEARS))]);
  rows.push(['Offers made to the manager club per season', spread(per((r) => r.offers.reduce((a, b) => a + b, 0) / YEARS))]);
  rows.push(['Clubs in debt per season (cash < 0 at season end)', spread(per((r) => seasonMean(r.debt)), 2)]);
  rows.push(['Lowest club cash in any season (£m)', spread(per((r) => Math.min(...r.lowest)), 2)]);
  rows.push(['Emergency-cover signings per season (all clubs)', spread(per((r) => r.emergencies / YEARS), 2)]);
  rows.push(['  of which the manager club', spread(per((r) => r.emergenciesUser / YEARS), 2)]);
  rows.push(['Top club share of positive cash (mean per season)', spread(per((r) => seasonMean(r.topShare)), 3)]);
  rows.push(['Distinct champions in the career', spread(per((r) => new Set(r.champions).size), 1)]);
  rows.push(['Most titles by one club in the career', spread(per((r) => Math.max(...Object.values(r.champions.reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {})))), 1)]);
  const sizes = runs.flatMap((r) => r.sizes);
  rows.push(['Senior squad size at season start: min / median / max', `${Math.min(...sizes)} / ${median(sizes)} / ${Math.max(...sizes)} (pooled)`]);
  rows.push(['Club-seasons below 18 or without positional cover (at season start)', `${runs.reduce((a, r) => a + r.underClubs, 0)} below 18, ${runs.reduce((a, r) => a + r.gapClubs, 0)} without cover`]);
  rows.push(['Median senior ability, simulation only (per career)', spread(per((r) => median(r.ovrs)), 1)]);
  // One season-start snapshot per club for every season plus the opening one, so clubs = snapshots / (YEARS + 1).
  rows.push(['Senior minutes to players 21 and under, per club-season', spread(per((r) => r.youthMin / (r.sizes.length / (YEARS + 1)) / YEARS), 0)]);
  rows.push(['  share of all senior minutes', spread(per((r) => (r.totalMin ? r.youthMin / r.totalMin : NaN)), 3)]);
  for (const p of POLICIES) {
    const d = runs.flatMap((r) => r.deals.filter((x) => x.policy === p));
    const n = d.length / (runs.length * YEARS);
    const paid = d.filter((x) => x.fee > 0).length / (d.length || 1);
    rows.push([`Signings, ${p}: per season / mean age / mean fee £m / share paid`, `${fx(n, 2)} / ${fx(mean(d.map((x) => x.age)), 1)} / ${fx(mean(d.map((x) => x.fee / 1e8)), 2)} / ${fx(paid, 2)}`]);
  }
  // The same rows for both versions: rules 10 has no computer shortlists, so its cells say so.
  const shortlisted = runs.some((r) => r.shortCounts);
  if (shortlisted) {
    const all = runs.flatMap((r) => r.shortCounts ?? []);
    rows.push(['Shortlisted players per season (distinct, per seed)', spread(per((r) => (r.shortCounts ?? []).length / YEARS), 0)]);
    rows.push(['Clubs shortlisting the same player: mean (pooled)', fx(mean(all), 2)]);
    rows.push(['  share of shortlisted players on two or more shortlists (pooled)', fx(all.filter((c) => c >= 2).length / (all.length || 1), 3)]);
  } else {
    rows.push(['Shortlisted players per season', 'n/a: no computer shortlists under rules 10']);
    rows.push(['Clubs shortlisting the same player: mean', 'n/a: no computer shortlists under rules 10']);
    rows.push(['  share of shortlisted players on two or more shortlists', 'n/a: no computer shortlists under rules 10']);
  }
  rows.push(['Save JSON size, final season (MB)', spread(per((r) => r.bytes.at(-1)! / 1048576), 2)]);
  rows.push(['Save JSON size, mean over seasons (MB)', spread(per((r) => mean(r.bytes) / 1048576), 2)]);
  rows.push(['Runtime per season (ms, play plus rollover)', spread(per((r) => mean(r.ms)), 0)]);
  return rows;
}

test('rival recruitment: rules 10 against rules 11 on the same seeds', { timeout: 3_600_000 }, () => {
  const byRules: Record<'10' | '11', Run[]> = { '10': [], '11': [] };
  for (const rules of [10, 11] as const) {
    for (const seed of SEEDS) byRules[String(rules) as '10' | '11'].push(run(seed, rules));
  }
  const table10 = summarise(byRules['10']);
  const table11 = summarise(byRules['11']);
  const lines = [
    `Rival recruitment, ${SEEDS.length} seeds (${SEEDS[0]}-${SEEDS.at(-1)}) x ${YEARS} seasons per rules version. Cells: mean [min-max across seeds].`,
    `${'Measure'.padEnd(68)} | ${'Rules 10'.padEnd(44)} | Rules 11`,
    '-'.repeat(160),
    ...table10.map(([label, v10], i) => `${label.padEnd(68)} | ${v10.padEnd(44)} | ${table11[i][1]}`),
  ];
  console.log(lines.join('\n'));
  // Rules 10 can leave a full squad short of a line (fixed from rules 11), so only the new rules are held to it.
  const violations = byRules['11'].flatMap((r) => r.violations.map((v) => `rules ${r.rules} seed ${r.seed}: ${v}`));
  expect([...violations, ...byRules['10'].flatMap((r) => r.violations.filter((v) => v.includes('pin changed')))]).toEqual([]);
});
