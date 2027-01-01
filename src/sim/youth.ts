/**
 * Academy competition (rules 7). Academies play the same fixtures as the first teams, settled from the
 * players' ability with keyed draws. It is a record to follow and a case for promotion: it adds no growth,
 * pays nothing and injures nobody.
 */
import { attended } from './careers';
import { YOUTH, FAMILY_SKILLS, ROLE_LINE } from './rules';
import type { Fixture, GameState, Person, YouthLine } from './types';
import { Rng, clamp } from './rng';
import { fullName, ovr } from './ratings';
import { members } from './squad';
import { addMilestone } from './milestones';
import { clubsIn, leagueIds, DOMESTIC } from './leagues';

export const youthOn = (s: GameState): boolean => s.rules >= 7;

/** The season's line at the player's present club, or the last one they had that season. */
export function youthLine(p: Person, season: number): YouthLine | undefined {
  const lines = p.youth?.filter((l) => l.season === season);
  return lines?.find((l) => l.clubId === p.clubId) ?? lines?.at(-1);
}
export const youthRating = (l: YouthLine): number => l.ratingSum / Math.max(1, l.apps);

interface Turnout { p: Person | null; role: Person['role']; ability: number; minutes: number }

const turnout = (p: Person | null, role: Person['role'], minutes: number): Turnout => ({ p, role, minutes, ability: p ? ovr(p) : YOUTH.guest });

/**
 * Eleven places of ninety minutes each. A reserve keeper shares the goal, taking turns if there are several,
 * and each spare outfield player comes on for one of the weaker starters. Guests fill any gap.
 */
function side(s: GameState, clubId: string, round: number, injuredBefore: Record<string, number>): Turnout[] {
  const fit = members(s, clubId, 'academy').filter((p) => (injuredBefore[p.id] ?? p.injuredUntil) <= s.day)
    .sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id));
  const [keeper, ...reserves] = fit.filter((p) => p.role === 'GK');
  const outfield = fit.filter((p) => p.role !== 'GK');
  const starters = outfield.slice(0, 10);
  const bench = outfield.slice(10);
  const reserve = reserves.length ? reserves[round % reserves.length] : undefined;
  const out: Turnout[] = [turnout(keeper ?? null, 'GK', reserve ? 90 - YOUTH.keeperMinutes : 90)];
  if (reserve) out.push(turnout(reserve, 'GK', YOUTH.keeperMinutes));
  starters.forEach((p, i) => out.push(turnout(p, p.role, i >= starters.length - bench.length ? 90 - YOUTH.benchMinutes : 90)));
  for (const p of bench) out.push(turnout(p, p.role, YOUTH.benchMinutes));
  for (let i = starters.length; i < 10; i++) out.push(turnout(null, 'CM', 90));
  return out;
}

const strength = (team: Turnout[]): number => team.reduce((t, x) => t + x.ability * x.minutes, 0) / (11 * 90);

function playOne(s: GameState, f: Fixture, injuredBefore: Record<string, number>): [number, number] {
  const teams = [f.home, f.away].map((c) => side(s, c, f.round, injuredBefore));
  const power = teams.map(strength);
  const rng = new Rng(s.seed, 'youth', f.id);
  const score = [0, 1].map((i) => rng.poisson(clamp(YOUTH.goals * Math.exp((power[i] - power[1 - i] + (i ? 0 : 1)) / 14), 0.3, 4))) as [number, number];
  teams.forEach((team, i) => {
    const pick = (family: number[], line: Record<string, number>, not?: Turnout) =>
      rng.weighted(team.filter((x) => x !== not), (x) => (line[ROLE_LINE[x.role]] * (x.p ? family.reduce((t, k) => t + x.p!.skills[k], 0) / family.length : YOUTH.guest) * x.minutes) / 90);
    const goals = new Map<Turnout, number>(), assists = new Map<Turnout, number>();
    for (let g = 0; g < score[i]; g++) {
      const scorer = pick(FAMILY_SKILLS.A, { GK: 0, DEF: 0.3, MID: 1, FWD: 2 });
      goals.set(scorer, (goals.get(scorer) ?? 0) + 1);
      if (rng.chance(0.7)) {
        const helper = pick(FAMILY_SKILLS.C, { GK: 0.05, DEF: 0.6, MID: 1.5, FWD: 1 }, scorer);
        assists.set(helper, (assists.get(helper) ?? 0) + 1);
      }
    }
    for (const x of team) {
      // Drawn for every place, so one player's presence cannot move another's mark.
      const day = rng.uniform(-1, 1) + rng.uniform(-0.6, 0.6);
      if (!x.p) continue;
      const result = Math.sign(score[i] - score[1 - i]) * 0.2;
      const rating = clamp(6.3 + (x.ability - power[1 - i]) / 20 + day + 0.8 * (goals.get(x) ?? 0) + 0.45 * (assists.get(x) ?? 0) + result, 4, 10);
      const clubId = i ? f.away : f.home;
      // Before this match has a line, so the day kept is today and not the season's first.
      attended(s, x.p);
      let line = x.p.youth?.find((l) => l.season === s.season && l.clubId === clubId);
      if (!line) (x.p.youth ??= []).push((line = { season: s.season, clubId, apps: 0, minutes: 0, goals: 0, assists: 0, ratingSum: 0 }));
      line.apps++;
      line.minutes += x.minutes;
      line.goals += goals.get(x) ?? 0;
      line.assists += assists.get(x) ?? 0;
      line.ratingSum = Math.round((line.ratingSum + rating) * 100) / 100;
      if (x.p.clubId === s.userClub && (goals.get(x) ?? 0) >= 3) {
        s.inbox.push({ id: `in-youth-${x.p.id}-${f.id}`, day: s.day, rank: 3, link: `player:${x.p.id}`, title: `${fullName(x.p)} scores ${goals.get(x)} for the academy`, body: `Against ${s.clubs[i ? f.home : f.away].short}. The staff have noted it.` });
      }
    }
  });
  return score;
}

export function playYouthRound(s: GameState, round: Fixture[], injuredBefore: Record<string, number>): void {
  if (!youthOn(s)) return;
  if (s.youth?.season !== s.season) s.youth = { season: s.season, results: {} };
  for (const f of round) s.youth.results[f.id] ??= playOne(s, f, injuredBefore);
}

export interface YouthRow { clubId: string; played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }

export function youthTable(s: GameState, league = DOMESTIC): YouthRow[] {
  const rows: Record<string, YouthRow> = {};
  for (const c of clubsIn(s, league)) rows[c] = { clubId: c, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
  for (const f of s.fixtures) {
    const result = f.season === s.season && (f.competition ?? DOMESTIC) === league ? s.youth?.results[f.id] : undefined;
    if (!result) continue;
    for (const [id, gf, ga] of [[f.home, result[0], result[1]], [f.away, result[1], result[0]]] as const) {
      const r = rows[id];
      r.played++; r.gf += gf; r.ga += ga;
      r[gf > ga ? 'won' : gf < ga ? 'lost' : 'drawn']++;
      r.points += gf > ga ? 3 : gf === ga ? 1 : 0;
    }
  }
  return Object.values(rows).sort((a, b) => b.points - a.points || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || a.clubId.localeCompare(b.clubId));
}

/** A season's leading academy players of a league (this one unless told), those with enough matches to be judged. */
export function youthLeaders(s: GameState, league = DOMESTIC, minApps: number = YOUTH.minApps, season = s.season): { p: Person; line: YouthLine }[] {
  const clubs = new Set(clubsIn(s, league));
  return Object.values(s.people)
    .map((p) => ({ p, line: youthLine(p, season)! }))
    .filter((x) => x.line && clubs.has(x.line.clubId) && x.line.apps >= minApps)
    .sort((a, b) => youthRating(b.line) - youthRating(a.line) || b.line.goals - a.line.goals || a.p.id.localeCompare(b.p.id));
}

/** How far academy form argues for or against promotion, in ability points: at most one either way. */
export function youthNudge(s: GameState, p: Person): number {
  const line = youthOn(s) ? youthLine(p, s.season) : undefined;
  return !line || line.apps < YOUTH.minApps ? 0 : clamp((youthRating(line) - YOUTH.average) * 1.5, -1, 1);
}

/** Before the season turns: record the champions and each league's best academy player. */
export function closeYouthSeason(s: GameState): void {
  if (!youthOn(s) || s.youth?.season !== s.season) return;
  for (const league of leagueIds(s)) {
    const table = youthTable(s, league);
    if (!table[0]?.played) continue;
    const best = youthLeaders(s, league)[0];
    if (best) addMilestone(s, best.p.id, best.line.clubId, 'academy-honour', 'Academy Player of the Season', `honour:${league}:${s.season}`);
    const mine = table.findIndex((r) => r.clubId === s.userClub);
    (s.youthHistory ??= []).push({ season: s.season, ...(league === DOMESTIC ? {} : { league }), champion: table[0].clubId, userRank: mine < 0 ? null : mine + 1, best: best?.p.id ?? null });
    if (mine >= 0) s.inbox.push({ id: `in-youth-season-${s.season}`, day: s.day, rank: 3, link: 'academy', title: mine === 0 ? 'The academy are champions' : `The academy finish ${mine + 1} of ${table.length}`, body: best ? `Player of the season: ${fullName(best.p)} (${s.clubs[best.line.clubId].short}).` : 'No one played enough to be judged.' });
  }
  delete s.youth;
}

/** Youth records of people who went nowhere are dropped, so a long career does not grow without end. */
export function pruneYouth(s: GameState): void {
  const kept = new Set(s.transfers.filter((t) => t.to === s.userClub || t.from === s.userClub).map((t) => t.personId));
  for (const p of Object.values(s.people)) {
    if (p.youth && p.squad === 'departed' && !kept.has(p.id) && !s.dossiers[p.id] && !p.seasons.some((l) => l.apps > 0)) delete p.youth;
  }
}
