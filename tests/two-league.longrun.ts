// Two-league test world over 25 seasons (TEST FIXTURE). Run: npx vitest run --config vitest.longrun.config.ts tests/two-league.longrun.ts
// Figures go to stdout as a table; nothing is written to disk.
import { expect, test } from 'vitest';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { DOMESTIC, clubsIn, leagueIds, leagueOf } from '../src/sim/leagues';
import { members } from '../src/sim/squad';
import { coverageGaps } from '../src/sim/generate';
import { SENIOR_MAX, SENIOR_MIN, YEAR } from '../src/sim/rules';
import { gbp } from '../src/sim/money';
import { dispatch } from './helpers';
import { bidWage, sellerFloor } from '../src/sim/market';
import type { GameState } from '../src/sim/types';

const SEEDS = [1, 2, 3];
const HORIZON = 25;
const YEARS = [1, 10, 25];

const out = (line: string) => process.stdout.write(`${line}\n`);
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

interface Tally {
  clubSeasons: number; debt: number; deficit: number; minCash: number;
  emergencies: number; shortages: number; undersized: number; squadMin: number; squadMax: number;
}
const blank = (): Tally => ({ clubSeasons: 0, debt: 0, deficit: 0, minCash: Infinity, emergencies: 0, shortages: 0, undersized: 0, squadMin: Infinity, squadMax: 0 });

/** Season-end audit of one finished season, split by league. The manager's league is DOMESTIC. */
function audit(s: GameState, finished: number, into: Record<string, Tally>, problems: string[]): void {
  const from = finished * YEAR, to = from + YEAR;
  for (const league of leagueIds(s)) {
    const t = into[league];
    for (const c of clubsIn(s, league)) {
      const club = s.clubs[c];
      const squad = members(s, c, 'senior');
      t.clubSeasons++;
      if (!Number.isFinite(club.cash)) problems.push(`season ${finished}: ${c} cash is not finite`);
      t.minCash = Math.min(t.minCash, club.cash);
      t.debt += +(club.cash < 0);
      const net = s.txns.filter((x) => x.clubId === c && x.day >= from && x.day < to && !['transfer', 'prize', 'project'].includes(x.kind))
        .reduce((n, x) => n + x.amount, 0);
      t.deficit += +(net < 0);
      t.shortages += coverageGaps(squad).length;
      t.undersized += +(squad.length < SENIOR_MIN);
      t.squadMin = Math.min(t.squadMin, squad.length);
      t.squadMax = Math.max(t.squadMax, squad.length);
    }
    t.emergencies += s.emergencies.filter((e) => e.day >= from && e.day < to && leagueOf(s, e.clubId) === league).length;
  }
}

/** Foreign squads must hold between the minimum and the maximum, at every round and at every season end. */
function foreignSquads(s: GameState, where: string, problems: string[]): void {
  const [league] = s.leagues ?? [];
  if (!league) return;
  for (const c of league.clubIds) {
    const n = members(s, c, 'senior').length;
    if (n < SENIOR_MIN || n > SENIOR_MAX) problems.push(`${where}: ${c} has ${n} senior players`);
  }
}

/** Anything that crosses the border in transfers or season lines. Empty while the market is closed. */
function crossings(s: GameState): number {
  const league = (c: string | null) => (c ? leagueOf(s, c) : null);
  let n = 0;
  for (const t of s.transfers) {
    const market = s.people[t.personId].league ?? DOMESTIC;
    if ((t.from && league(t.from) !== market) || (t.to && league(t.to) !== market)) n++;
  }
  for (const p of Object.values(s.people)) for (const l of p.seasons) if (league(l.clubId) !== (p.league ?? DOMESTIC)) n++;
  return n;
}

interface Timing { year: number; config: string; afterRound: number; afterRollover: number; roundMs: number; rolloverMs: number; parseMs: number; cloneMs: number }

/** Play one whole career, auditing every season, and time the steps in the years that are reported. */
function career(config: 'one' | 'two', seed: number, tally: Record<string, Tally>, problems: string[], timings: Timing[]): GameState {
  let s = config === 'two' ? twoLeagueCareer(seed) : createCareer(seed);
  for (let season = 0; season < HORIZON; season++) {
    let roundMs = 0;
    for (let r = 0; r < 14; r++) {
      const t = performance.now();
      s = playMatch(s);
      roundMs += performance.now() - t;
      foreignSquads(s, `seed ${seed} season ${season} round ${r + 1}`, problems);
    }
    const afterRound = serialize(s).length;
    const t = performance.now();
    s = fullSeasonEnd(s);
    const rolloverMs = performance.now() - t;
    if (s.season !== season + 1) throw new Error(`season ${season} did not roll over`);
    foreignSquads(s, `seed ${seed} after season ${season}`, problems);
    if (crossings(s) !== 0) problems.push(`seed ${seed} season ${season}: ${crossings(s)} crossings`);
    audit(s, season, tally, problems);
    if (YEARS.includes(season + 1)) {
      const afterRollover = serialize(s).length;
      const text = serialize(s);
      const p1 = performance.now();
      parseSave(text);
      const p2 = performance.now();
      structuredClone(s);
      const p3 = performance.now();
      timings.push({ year: season + 1, config, afterRound, afterRollover, roundMs: roundMs / 14, rolloverMs, parseMs: p2 - p1, cloneMs: p3 - p2 });
    }
  }
  return s;
}

test('two leagues over 25 seasons: foreign squads, cash, debt, emergencies and shortages, and the cost of the second league', () => {
  const problems: string[] = [];
  const timings: Timing[] = [];
  const byLeague: Record<string, Tally> = { [DOMESTIC]: blank(), iberia: blank() };
  const perSeed: string[] = [];
  for (const seed of SEEDS) {
    const tally: Record<string, Tally> = { [DOMESTIC]: blank(), iberia: blank() };
    const s = career('two', seed, tally, problems, seed === SEEDS[0] ? timings : []);
    for (const league of [DOMESTIC, 'iberia']) {
      const t = tally[league];
      for (const k of ['clubSeasons', 'debt', 'deficit', 'emergencies', 'shortages', 'undersized'] as const) byLeague[league][k] += t[k];
      byLeague[league].minCash = Math.min(byLeague[league].minCash, t.minCash);
      byLeague[league].squadMin = Math.min(byLeague[league].squadMin, t.squadMin);
      byLeague[league].squadMax = Math.max(byLeague[league].squadMax, t.squadMax);
      perSeed.push(`seed ${seed} ${league === DOMESTIC ? 'manager league' : 'iberia'}: club-seasons ${t.clubSeasons}, debt ${t.debt}, deficit ${t.deficit}, emergencies ${t.emergencies}, shortage club-seasons ${t.shortages}, under 18 ${t.undersized}, min cash ${gbp(t.minCash)}`);
    }
    expect(s.season, `seed ${seed}`).toBe(HORIZON);
  }
  // One-league career for the size and timing comparison (seed 1).
  const plain: Record<string, Tally> = { [DOMESTIC]: blank() };
  career('one', SEEDS[0], plain, [], timings);

  out('');
  out(`TWO-LEAGUE LONGRUN  seeds ${SEEDS.join(',')}  seasons ${HORIZON}  (club-season = one club at one season end)`);
  out('league          | club-seasons | debt | deficit | min cash | emergencies | shortage c-s | under 18 | squad size');
  for (const league of [DOMESTIC, 'iberia']) {
    const t = byLeague[league];
    out(`${(league === DOMESTIC ? 'manager league' : 'iberia').padEnd(15)} | ${String(t.clubSeasons).padStart(12)} | ${String(t.debt).padStart(4)} | ${String(t.deficit).padStart(7)} | ${gbp(t.minCash).padStart(8)} | ${String(t.emergencies).padStart(11)} | ${String(t.shortages).padStart(12)} | ${String(t.undersized).padStart(8)} | ${t.squadMin}-${t.squadMax}`);
  }
  for (const line of perSeed) out(`  ${line}`);

  out('');
  out('SAVE SIZE AND TIMING (seed 1; sizes in KB; times in ms, round = mean of the season\'s 14 rounds)');
  out('year | config | size after round 14 | size after rollover | round | rollover | parseSave | structuredClone');
  for (const t of timings.sort((a, b) => a.year - b.year || a.config.localeCompare(b.config))) {
    out(`${String(t.year).padStart(4)} | ${t.config.padEnd(6)} | ${String(round(t.afterRound / 1024, 0)).padStart(19)} | ${String(round(t.afterRollover / 1024, 0)).padStart(19)} | ${String(round(t.roundMs)).padStart(5)} | ${String(round(t.rolloverMs)).padStart(8)} | ${String(round(t.parseMs)).padStart(9)} | ${round(t.cloneMs)}`);
  }
  out(`problems: ${problems.length}${problems.length ? ` (first: ${problems.slice(0, 5).join('; ')})` : ''}`);

  expect(problems).toEqual([]);
  for (const league of [DOMESTIC, 'iberia']) expect(Number.isFinite(byLeague[league].minCash)).toBe(true);
  expect(YEARS.length * 2).toBe(timings.length);
});

// The save rules for moves between leagues must never refuse a career the game itself produced.
// CONTROLLED: the club is given money each season so that a purchase can be made.
test('25 seasons of buying from abroad, releasing and ageing: every save still loads', () => {
  for (const seed of SEEDS) {
    let s = twoLeagueCareer(seed);
    let bought = 0;
    for (let season = 0; season < HORIZON; season++) {
      for (let r = 0; r < 14; r++) {
        // Once early (the open window or a queued deal) and once late in the season.
        if (r === season % 3 || r === 9) {
          const club = s.clubs[s.userClub];
          club.cash = Math.max(club.cash, 20_000_000_000);
          club.board = 3_000_000_000;
          const squad = members(s, s.userClub, 'senior').filter((p) => !p.temporary);
          if (squad.length >= SENIOR_MAX - 2) {
            for (const p of squad.sort((a, b) => a.born - b.born).slice(0, 3)) s = dispatch(s, { type: 'release', personId: p.id }).state;
          }
          const foreign = Object.values(s.people).filter((p) => p.league === 'iberia' && p.squad === 'senior' && p.clubId)
            .sort((a, b) => a.id.localeCompare(b.id));
          for (let i = 0; i < foreign.length; i++) {
            const p = foreign[(i + season * 7 + r) % foreign.length];
            const out = dispatch(s, { type: 'bid', personId: p.id, fee: sellerFloor(s, p) * 2, wage: bidWage(s, p) });
            const bid = out.state.bids.at(-1);
            if (!out.error && bid?.personId === p.id && (bid.status === 'agreed' || bid.status === 'completed')) { s = out.state; bought++; break; }
          }
        }
        s = playMatch(s);
        parseSave(serialize(s));
      }
      s = fullSeasonEnd(s);
      parseSave(serialize(s));
    }
    out(`seed ${seed}: ${bought} purchases agreed over ${HORIZON} seasons, ${s.transfers.filter((t) => t.from && t.to && leagueOf(s, t.from) !== leagueOf(s, t.to)).length} moves across`);
    expect(bought).toBeGreaterThan(20);
  }
});
