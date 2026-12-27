import { ROLE_LINE, VOTE_SHARES, type Electorate } from './rules';
import type { Award, Candidate, GameState, Person, PlayerMatch, SeasonLine } from './types';
import { Rng, clamp, mean } from './rng';
import { age, fullName } from './ratings';
import { avg, REGIONS_AUD } from './media';
import { table } from './table';
import { emptyLine } from './generate';
import { DOMESTIC, clubsIn, keyTail, leagueIds, leagueOf } from './leagues';

export type Group = 'keeper' | 'defender' | 'midfielder' | 'forward';
const GROUPS: Record<string, Group> = { GK: 'keeper', DEF: 'defender', MID: 'midfielder', FWD: 'forward' };
export const groupOf = (p: Person): Group => GROUPS[ROLE_LINE[p.role]];

type Totals = Omit<SeasonLine, 'season' | 'clubId' | 'attachment' | 'captain' | 'title' | 'score'>;
type Key = keyof Totals;

/** [metric, weight, lower is better]. Ratios shrink toward a prior so no chance is never perfect. */
type Metric = { weight: number; reverse?: boolean; num: (t: Totals) => number; den: (t: Totals) => number; prior: number };
const per90 = (weight: number, key: Key, reverse = false): Metric => ({ weight, reverse, num: (t) => t[key] * 90, den: (t) => t.minutes, prior: 450 });
const METRICS: Record<Group, Metric[]> = {
  // One shot-stopping measure: goals prevented per on-target shot, so volume faced is not rewarded twice.
  keeper: [
    { weight: 80, num: (t) => t.xgFaced - t.conceded, den: (t) => t.faced, prior: 40 },
    { weight: 20, num: (t) => t.cleanSheets, den: (t) => t.apps, prior: 5 },
  ],
  defender: [
    { weight: 40, num: (t) => t.duelsWon, den: (t) => t.duels, prior: 10 },
    per90(35, 'onPitchConceded', true), per90(15, 'chances'), per90(10, 'goals'),
  ],
  midfielder: [per90(35, 'chances'), per90(25, 'assists'), { weight: 25, num: (t) => t.duelsWon, den: (t) => t.duels, prior: 10 }, per90(15, 'goals')],
  forward: [per90(45, 'goals'), per90(25, 'assists'), per90(20, 'chances'), per90(10, 'onTarget')],
};

const zero = (): Totals => {
  const { season: _s, clubId: _c, attachment: _a, captain: _p, title: _t, score: _q, ...rest } = emptyLine(0, '');
  return rest;
};
function add(t: Totals, x: Partial<Totals>): Totals {
  for (const k of Object.keys(t) as Key[]) t[k] += x[k] ?? 0;
  return t;
}
export const fromMatch = (m: PlayerMatch): Partial<Totals> => ({
  apps: 1, starts: m.started ? 1 : 0, minutes: m.minutes, goals: m.goals, assists: m.assists, shots: m.shots, onTarget: m.onTarget,
  chances: m.chances, duels: m.duels, duelsWon: m.duelsWon, faced: m.faced, saves: m.saves, xgFaced: m.xgFaced,
  conceded: m.conceded, onPitchConceded: m.onPitchConceded, cleanSheets: m.cleanSheet ? 1 : 0,
});

/** Midrank percentile, 0-100. */
export function percentile(value: number, group: number[], reverse = false): number {
  if (!group.length) return 50;
  const below = group.filter((v) => (reverse ? v > value + 1e-12 : v < value - 1e-12)).length;
  const equal = group.filter((v) => Math.abs(v - value) <= 1e-12).length;
  return (100 * (below + 0.5 * equal)) / group.length;
}

/** How many leading values of an ascending list pass a test that, once false, stays false. */
function leading(sorted: number[], test: (v: number) => boolean): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (test(sorted[mid])) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** `percentile` for a group already in ascending order: the same tests, counted by bisection. */
function sortedPercentile(value: number, sorted: number[], reverse = false): number {
  if (!sorted.length) return 50;
  const lower = leading(sorted, (v) => v - value < -1e-12);
  const equal = leading(sorted, (v) => v - value <= 1e-12) - lower;
  const below = reverse ? sorted.length - leading(sorted, (v) => !(v > value + 1e-12)) : leading(sorted, (v) => v < value - 1e-12);
  return (100 * (below + 0.5 * equal)) / sorted.length;
}

/** Share of a standard normal below z (Abramowitz and Stegun 26.2.17). */
export function normalCdf(z: number): number {
  const k = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989422804014327 * Math.exp((-z * z) / 2)
    * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/**
 * Two readings of one season. `composite` is the weighted percentile blend that legacy thresholds
 * are written against; `calibrated` puts the four roles on one scale for award merit.
 */
/**
 * How far award performance moves from the measured composite towards the common role scale.
 * 0 let keepers win about a third of awards; 1 all but shut them out. Chosen on seeds 1-3 and
 * checked on seeds 11-15.
 */
const RESCALE = 0.6;
const performance = (score: ReturnType<typeof scorer>, t: Totals): number => RESCALE * score.calibrated(t) + (1 - RESCALE) * score.composite(t);

function scorer(group: Group, reference: Totals[]): { composite: (t: Totals) => number; calibrated: (t: Totals) => number } {
  const metrics = METRICS[group].map((m) => {
    const num = reference.reduce((s, t) => s + m.num(t), 0), den = reference.reduce((s, t) => s + m.den(t), 0);
    const centre = den > 0 ? num / den : 0;
    const shrunk = (t: Totals) => (m.num(t) + centre * m.prior) / (m.den(t) + m.prior);
    return { m, shrunk, values: reference.map(shrunk).sort((a, b) => a - b) };
  });
  if (!reference.length) return { composite: () => 50, calibrated: () => 50 };
  const composite = (t: Totals) => metrics.reduce((s, { m, shrunk, values }) => s + m.weight * sortedPercentile(shrunk(t), values, m.reverse), 0) / 100;
  // Roles blend different numbers of measures, so their composites spread very differently: a
  // two-measure keeper reaches extremes that a four-measure midfielder almost never does.
  // Scoring each composite by its distance from the role average, in role standard deviations,
  // puts all four on one scale while a truly exceptional season still stands out.
  const all = reference.map(composite);
  const centre = mean(all);
  const spread = Math.sqrt(mean(all.map((v) => (v - centre) ** 2)));
  return { composite, calibrated: (t) => (spread > 1e-9 ? 100 * normalCdf((composite(t) - centre) / spread) : 50) };
}

export const merit = (p: number, d: number, c: number, t: number): number => 0.6 * p + 0.15 * d + 0.15 * c + 0.1 * t;

export interface Performance { personId: string; clubId: string; group: Group; minutes: number; p: number; d: number; c: number; t: number; merit: number; totals: Totals; composite: number }

/** Merit for everyone who played this season. Popularity never enters. */
export function performances(s: GameState, league = DOMESTIC): Performance[] {
  const clubs = clubsIn(s, league);
  const played = s.fixtures.filter((f) => f.season === s.season && f.result && (f.competition ?? DOMESTIC) === league);
  const rows = new Map<string, { total: Totals; vsTop: Totals; byClub: Record<string, number>; starts: PlayerMatch[] }>();
  const topFor = new Map<number, Set<string>>();
  for (const f of played) {
    if (!topFor.has(f.round)) {
      topFor.set(f.round, f.round >= 3 ? new Set(table(s, f.round, league).slice(0, Math.ceil(clubs.length / 4)).map((r) => r.clubId)) : new Set());
    }
    for (const m of f.result!.players) {
      let row = rows.get(m.personId);
      if (!row) rows.set(m.personId, (row = { total: zero(), vsTop: zero(), byClub: {}, starts: [] }));
      add(row.total, fromMatch(m));
      row.byClub[m.clubId] = (row.byClub[m.clubId] ?? 0) + m.minutes;
      if (topFor.get(f.round)!.has(m.clubId === f.home ? f.away : f.home)) add(row.vsTop, fromMatch(m));
      if (m.started) row.starts.push(m);
    }
  }
  const ids = [...rows.keys()].sort();
  const full = 90 * 14;
  const out: Performance[] = [];
  const ranks = table(s, Infinity, league).map((r) => r.clubId);
  for (const group of Object.values(GROUPS)) {
    const mine = ids.filter((id) => groupOf(s.people[id]) === group);
    let ref = mine.filter((id) => rows.get(id)!.total.minutes >= 0.4 * full);
    if (ref.length < 5) ref = mine.filter((id) => rows.get(id)!.total.minutes >= 180);
    const score = scorer(group, ref.map((id) => rows.get(id)!.total));
    const starts = mine.map((id) => rows.get(id)!.starts.map((m) => add(zero(), fromMatch(m))));
    const singles = starts.flat();
    const matchScore = scorer(group, singles).calibrated;
    // Each start is scored once: for the median here, and against it below.
    const scores = starts.map((list) => list.map(matchScore));
    const median = scores.flat().sort((a, b) => a - b)[Math.floor(singles.length / 2)] ?? 50;
    for (const [i, id] of mine.entries()) {
      const row = rows.get(id)!;
      const p = performance(score, row.total);
      const d = row.vsTop.minutes ? (performance(score, row.vsTop) * row.vsTop.minutes + p * 270) / (row.vsTop.minutes + 270) : p;
      const good = scores[i].filter((v) => v >= median).length;
      const c = (100 * (good + 1.5)) / (row.starts.length + 3);
      const t = Object.entries(row.byClub).reduce((sum, [club, min]) =>
        sum + min * (100 * (ranks.length - 1 - ranks.indexOf(club))) / (ranks.length - 1), 0) / row.total.minutes;
      const clubId = Object.entries(row.byClub).sort((a, b) => b[1] - a[1])[0][0];
      out.push({ personId: id, clubId, group, minutes: row.total.minutes, p, d, c, t, merit: merit(p, d, c, t), totals: row.total, composite: score.composite(row.total) });
    }
  }
  return out;
}

/** Best five with merit >= 55, at most two per club. Never padded. */
export function shortlist(pool: Performance[]): Performance[] {
  const out: Performance[] = [];
  const perClub: Record<string, number> = {};
  for (const x of [...pool].sort((a, b) => b.merit - a.merit || a.personId.localeCompare(b.personId))) {
    if (x.merit < 55 || x.minutes < 504 || (perClub[x.clubId] ?? 0) >= 2) continue;
    out.push(x);
    perClub[x.clubId] = (perClub[x.clubId] ?? 0) + 1;
    if (out.length === 5) break;
  }
  return out;
}

/** points[group][candidate] -> percentage totals. Groups with no valid votes are dropped and the rest renormalised. */
export function tally(ids: string[], points: Record<Electorate, Record<string, number>>) {
  const shares: Record<string, Record<Electorate, number>> = {};
  const groups = Object.keys(VOTE_SHARES) as Electorate[];
  const cast = Object.fromEntries(groups.map((g) => [g, ids.reduce((s, id) => s + (points[g][id] ?? 0), 0)])) as Record<Electorate, number>;
  const weight = groups.reduce((s, g) => s + (cast[g] > 0 ? VOTE_SHARES[g] : 0), 0);
  const totals: Record<string, number> = {};
  for (const id of ids) {
    shares[id] = Object.fromEntries(groups.map((g) => [g, cast[g] ? (100 * (points[g][id] ?? 0)) / cast[g] : 0])) as Record<Electorate, number>;
    totals[id] = weight ? groups.reduce((s, g) => s + (cast[g] ? (VOTE_SHARES[g] / weight) * shares[id][g] : 0), 0) : 0;
  }
  return { shares, totals, valid: weight > 0 };
}

interface Voter { id: string; self?: string; score: (x: Performance) => number }

function ballot(s: GameState, awardId: string, group: Electorate, voters: Voter[], list: Performance[]): Record<string, number> {
  const points: Record<string, number> = {};
  for (const v of voters) {
    const rng = new Rng(s.seed, 'ballot', awardId, group, v.id);
    const ranked = list.filter((x) => x.personId !== v.self)
      .map((x) => ({ x, pref: v.score(x) + rng.uniform(-2, 2) }))
      .sort((a, b) => b.pref - a.pref || b.x.merit - a.x.merit || a.x.personId.localeCompare(b.x.personId));
    ranked.slice(0, 3).forEach((r, i) => { points[r.x.personId] = (points[r.x.personId] ?? 0) + [5, 3, 1][i]; });
  }
  return points;
}

export function holdVote(s: GameState, awardId: string, list: Performance[], all: Performance[], league = DOMESTIC) {
  const person = (x: Performance) => s.people[x.personId];
  const headToHead = (x: Performance, club: string) => {
    const ratings = s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === club || f.away === club))
      .flatMap((f) => f.result!.players.filter((m) => m.personId === x.personId && m.clubId !== club).map((m) => m.rating));
    return ratings.length ? clamp((mean(ratings) - 4) * 20, 0, 100) : x.p;
  };
  const attention = (p: Person) => (p.attnWeeks ? p.attnSum / p.attnWeeks : 0);
  const active = Object.values(s.people).filter((p) => p.squad === 'senior');
  const voters: Record<Electorate, Voter[]> = {
    // Equal numbers per region give equal regional weight.
    fans: REGIONS_AUD.flatMap((r) => [...Array<number>(20)].map((_, i) => ({
      id: `${r}${i}`,
      score: (x: Performance) => 0.55 * x.merit + 0.2 * person(x).reach[r] + 0.15 * person(x).approval[r] + 0.1 * s.clubs[x.clubId].reach[r],
    }))),
    press: [...Array<number>(12)].map((_, i) => ({ id: `j${i}`, score: (x) => 0.7 * x.merit + 0.2 * x.d + 0.1 * attention(person(x)) })),
    captains: clubsIn(s, league).map((c) => s.clubs[c].captainId).filter((id): id is string => !!id && s.people[id].squad === 'senior')
      .map((id) => ({ id, self: id, score: (x) => 0.65 * x.merit + 0.25 * x.p + 0.1 * person(x).standing })),
    coaches: clubsIn(s, league).map((c) => ({ id: c, score: (x) => 0.6 * x.merit + 0.25 * x.c + 0.15 * x.d })),
    // A player who has moved between leagues votes only where they are registered.
    players: active.filter((p) => leagueOf(s, p.clubId!) === league && all.some((x) => x.personId === p.id))
      .map((p) => ({ id: p.id, self: p.id, score: (x) => 0.6 * x.merit + 0.3 * x.p + 0.1 * headToHead(x, p.clubId!) })),
  };
  const points = Object.fromEntries((Object.keys(voters) as Electorate[]).map((g) => [g, ballot(s, awardId, g, voters[g], list)])) as Record<Electorate, Record<string, number>>;
  return tally(list.map((x) => x.personId), points);
}

/** Order candidates: total, merit, P, D. Anything still level shares the award. */
export function rank(list: Candidate[]): { order: Candidate[]; winners: string[] } {
  const key = (c: Candidate) => [c.total, c.merit, c.p, c.d];
  const cmp = (a: Candidate, b: Candidate) => {
    for (let i = 0; i < 4; i++) if (Math.abs(key(b)[i] - key(a)[i]) > 1e-9) return key(b)[i] - key(a)[i];
    return 0;
  };
  const order = [...list].sort((a, b) => cmp(a, b) || a.personId.localeCompare(b.personId));
  return { order, winners: order.filter((c) => cmp(c, order[0]) === 0).map((c) => c.personId) };
}

/** `measured`, when given, holds `performances` for each of `leagueIds(s)`, already worked out. */
export function decideAwards(s: GameState, measured?: Performance[][]): void {
  leagueIds(s).forEach((league, i) => leagueAwards(s, league, measured?.[i] ?? performances(s, league)));
}

function leagueAwards(s: GameState, league: string, all: Performance[]): void {
  const opening = s.season * 364;
  for (const kind of ['player', 'youth'] as const) {
    const id = [kind, s.season, ...keyTail(league)].join(':');
    if (s.done[`award:${id}`]) continue;
    s.done[`award:${id}`] = true;
    const eligible = kind === 'youth' ? all.filter((x) => age(s.people[x.personId], opening) <= 21) : all;
    const list = shortlist(eligible);
    const vote = list.length ? holdVote(s, id, list, all, league) : null;
    const candidates: Candidate[] = vote && vote.valid ? list.map((x) => ({
      personId: x.personId, clubId: x.clubId, merit: x.merit, p: x.p, d: x.d, c: x.c, t: x.t, group: x.group,
      minutes: x.minutes, goals: x.totals.goals, assists: x.totals.assists, cleanSheets: x.totals.cleanSheets,
      shares: vote.shares[x.personId], total: vote.totals[x.personId],
    })) : [];
    const { order, winners } = candidates.length ? rank(candidates) : { order: [], winners: [] as string[] };
    const note = !list.length ? 'No player reached the merit threshold. No award.' : list.length === 1 ? 'Only one player qualified: unopposed.'
      : order.length > 1 && order[0].total - order[1].total < 1e-9 ? 'Level on votes; separated by merit, performance, then big matches.' : '';
    const award: Award = { id, season: s.season, day: s.day, kind, winners, candidates: order, note };
    if (league !== DOMESTIC) award.competition = league;
    s.awards.push(award);
    for (const w of winners) {
      const p = s.people[w];
      const abroad = s.leagues?.find((l) => l.id === league);
      const label = `${kind === 'youth' ? 'Young Player of the Season' : 'League Player of the Season'}${abroad ? ` (${abroad.name})` : ''}`;
      const clubId = order.find((c) => c.personId === w)!.clubId;
      s.milestones.push({ id: `m${++s.serial}`, day: s.day, personId: w, clubId, type: kind === 'youth' ? 'award-youth' : 'award', text: `${label}, season ${s.season + 1}` });
      p.reputation = clamp(p.reputation + 8, 0, 100);
      for (const r of REGIONS_AUD) p.reach[r] = clamp(p.reach[r] + 6, 0, 100);
      s.stories.push({
        id: `award:${id}:${w}`, day: s.day, type: 'award', personId: w, clubId, verified: true,
        headline: `${fullName(p)} is ${label}`, body: `Voted by supporters, journalists, captains, coaches and players. Reach ${Math.round(avg(p.reach))}.`,
        reactions: [], effects: ['Reputation +8', 'Reach +6'],
      });
    }
  }
}
