/**
 * What a finished match shows about itself, read from its stored events. Nothing here is rolled, saved or fed
 * back into the game. Only what happened on the pitch is used, never a rating the manager has not seen.
 */
import { neutralConversion } from './rules';
import type { Fixture, GameState, MatchResult, Shot } from './types';

export type ChanceKind = 'clear chance' | 'half chance' | 'long shot';
export const chanceKind = (quality: number): ChanceKind => (quality >= 0.2 ? 'clear chance' : quality >= 0.08 ? 'half chance' : 'long shot');

export interface GoalMoment {
  minute: number; clubId: string; scorer: string; assist: string | null;
  /** Home and away goals after this one. */
  score: [number, number];
  /** Null once the season's shot record has been cleared. */
  chance: ChanceKind | null;
  mark: 'opener' | 'equaliser' | 'winner' | null;
}

export function goalMoments(f: Fixture): GoalMoment[] {
  const r = f.result;
  if (!r) return [];
  const used = new Set<Shot>();
  let home = 0, away = 0;
  const out = r.goals.map((g, i): GoalMoment => {
    const shot = r.shots.find((x) => !used.has(x) && x.goal && x.minute === g.minute && x.shooter === g.scorer && x.passer === g.assist);
    if (shot) used.add(shot);
    if (g.clubId === f.home) home++; else away++;
    return { ...g, score: [home, away], chance: shot ? chanceKind(shot.quality) : null, mark: i === 0 ? 'opener' : home === away ? 'equaliser' : null };
  });
  // The goal that put the winners ahead for good, unless it was also the first.
  if (home !== away) {
    const winners = home > away ? f.home : f.away;
    const lead = (m: GoalMoment) => (winners === f.home ? m.score[0] - m.score[1] : m.score[1] - m.score[0]);
    const last = out.filter((m) => lead(m) === 1 && m.clubId === winners).at(-1);
    if (last && last !== out[0]) last.mark = 'winner';
  }
  return out;
}

export interface Side { goals: number; shots: number; onTarget: number; xg: number; clear: number }
/** Goals a keeper kept out beyond what an average one would have, over the whole match. */
export interface KeeperWork { personId: string; saves: number; prevented: number }

export function keeperWork(r: MatchResult, clubId: string): KeeperWork | null {
  const k = r.players.find((m) => m.clubId === clubId && m.role === 'GK');
  return k && k.faced ? { personId: k.personId, saves: k.saves, prevented: k.xgFaced - k.conceded } : null;
}

const side = (f: Fixture, clubId: string): Side => {
  const t = clubId === f.home ? f.result!.home : f.result!.away;
  return { goals: t.goals, shots: t.shots, onTarget: t.onTarget, xg: t.xg, clear: f.result!.shots.filter((x) => x.clubId === clubId && chanceKind(x.quality) === 'clear chance').length };
};

/** Chances this far apart, in expected goals, are a real difference and not the run of play. */
const EDGE = 0.5;

/** Why it finished as it did, most important first, from one club's side. At most three lines. */
export function verdict(s: GameState, f: Fixture, clubId: string): string[] {
  const r = f.result;
  if (!r) return [];
  const other = clubId === f.home ? f.away : f.home;
  const me = side(f, clubId), them = side(f, other);
  const [us, they] = [s.clubs[clubId].short, s.clubs[other].short];
  const edge = me.xg - them.xg;
  const net = me.goals - them.goals;
  const out: string[] = [];
  const better = edge >= EDGE ? 1 : edge <= -EDGE ? -1 : 0;
  const numbers = `${me.xg.toFixed(1)} expected goals to ${them.xg.toFixed(1)}`;
  if (net > 0) out.push(better > 0 ? `${us} made the better chances and won: ${numbers}.` : better < 0 ? `${us} won against the run of the chances: ${numbers}.` : `Little between the sides in chances, but ${us} had the goals: ${numbers}.`);
  else if (net < 0) out.push(better > 0 ? `${us} made the better chances and still lost: ${numbers}.` : better < 0 ? `${they} made the better chances: ${numbers}.` : `Little between the sides in chances, but ${they} had the goals: ${numbers}.`);
  else out.push(better > 0 ? `${us} made enough to win it: ${numbers}.` : better < 0 ? `${us} were grateful for the point: ${numbers}.` : `A draw the chances agree with: ${numbers}.`);

  const keepers = [clubId, other].flatMap((c) => { const k = keeperWork(r, c); return k ? [{ c, ...k }] : []; }).sort((a, b) => Math.abs(b.prevented) - Math.abs(a.prevented));
  const k = keepers[0];
  // Under a goal either way, a keeper's afternoon did not settle anything.
  if (k && Math.abs(k.prevented) >= 1) {
    const who = s.people[k.personId].last;
    out.push(k.prevented > 0 ? `${who} kept out about ${Math.round(k.prevented)} more than an average keeper would for ${s.clubs[k.c].short}, with ${k.saves} ${k.saves === 1 ? 'save' : 'saves'}.`
      : `${s.clubs[k.c].short} conceded about ${Math.round(-k.prevented)} more than the shots on ${who}'s goal were worth.`);
  }
  if (r.shots.length && Math.abs(me.clear - them.clear) >= 2) {
    const [a, b, n, m] = me.clear > them.clear ? [us, they, me.clear, them.clear] : [they, us, them.clear, me.clear];
    out.push(`${a} had ${n} clear chances to ${b}'s ${m}.`);
  }
  return out.slice(0, 3);
}

export interface Change { minute: number; clubId: string; on: string[]; off: string[] }

/**
 * Every substitution. The stored match does not say who replaced whom when two players in the same position
 * leave together, so those are told as one change of two rather than guessed at.
 */
export function changes(f: Fixture): Change[] {
  const r = f.result;
  if (!r) return [];
  const out = new Map<string, Change>();
  for (const x of r.stints) {
    if (!x.from) continue;
    const key = `${x.clubId}:${x.from}:${x.role}:${x.label}`;
    const c = out.get(key) ?? { minute: x.from, clubId: x.clubId, on: [], off: r.stints.filter((y) => y.clubId === x.clubId && y.label === x.label && y.role === x.role && y.to === x.from).map((y) => y.personId) };
    c.on.push(x.personId);
    out.set(key, c);
  }
  return [...out.values()].sort((a, b) => a.minute - b.minute);
}

/** The first and second half apart, so a match that turned can be seen turning. Null once the shot record is cleared. */
export function halves(f: Fixture): { half: 1 | 2; home: Side; away: Side }[] | null {
  const r = f.result;
  if (!r?.shots.length) return null;
  const of = (clubId: string, second: boolean): Side => {
    const own = r.shots.filter((x) => x.clubId === clubId && x.minute > 45 === second);
    return {
      goals: own.filter((x) => x.goal).length, shots: own.length, onTarget: own.filter((x) => x.onTarget).length,
      xg: Math.round(own.reduce((t, x) => t + x.quality, 0) * 100) / 100, clear: own.filter((x) => chanceKind(x.quality) === 'clear chance').length,
    };
  };
  return ([1, 2] as const).map((half) => ({ half, home: of(f.home, half === 2), away: of(f.away, half === 2) }));
}

/** What an average keeper would have let in from the shots on target, for tests and reports. */
export const expectedConceded = (r: MatchResult, clubId: string): number =>
  r.shots.filter((x) => x.clubId !== clubId && x.onTarget).reduce((t, x) => t + neutralConversion(x.quality), 0);
