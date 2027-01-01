/**
 * What a computer club can know about a player it does not employ (rules 11). `publicFacts` is the only reader
 * of the player; `judge` turns those facts into an estimate. Hidden figures (skills, ceiling, curve, traits,
 * spells, wishes) and private ones (trust, chances, the manager's files, other clubs' wages) are never read.
 */
import { ACADEMY_RECORD, ROLE_LINE, type Line, type Role } from './rules';
import type { GameState, Person, SeasonLine } from './types';
import { Rng, clamp } from './rng';
import { age, ovr } from './ratings';
import { members } from './squad';

export interface PublicFacts {
  id: string; age: number; role: Role;
  /** Senior minutes over three seasons, the older ones counting for less. */
  minutes: number;
  /** Share of a season played: this season's matches so far, the rest taken to go as last season did. */
  share: number | null;
  /** Average match mark over the same minutes. */
  rating: number | null;
  /** The club he played most for, or his own if he has not played. */
  club: string | null;
  /** The level of football it was played at: that club's standing, set by where it finished last season. */
  competition: number | null;
  contractLeft: number | null;
  /** On a club's books. Being without one says something. */
  attached: boolean;
  /** Matches and average mark in academy football over the last few seasons (rules 14). Null under earlier rules. */
  academy: { apps: number; rating: number } | null;
}

const WEIGHT = [1, 0.6, 0.3];

export function publicFacts(s: GameState, p: Person): PublicFacts {
  const lines = p.seasons.filter((l) => l.season >= s.season - 2 && l.apps > 0);
  const weight = (l: SeasonLine) => WEIGHT[s.season - l.season];
  const minutes = lines.reduce((t, l) => t + l.minutes * weight(l), 0);
  const apps = lines.reduce((t, l) => t + l.apps * weight(l), 0);
  const main = [...lines].sort((a, b) => b.minutes * weight(b) - a.minutes * weight(a) || a.clubId.localeCompare(b.clubId))[0];
  const played = (season: number, clubId: string) => s.fixtures.filter((f) => f.season === season && f.result && (f.home === clubId || f.away === clubId)).length;
  // One match settles little, so it cannot swing the figure from a whole season to nothing.
  const now = p.clubId ? played(s.season, p.clubId) : 0;
  const last = p.seasons.filter((l) => l.season === s.season - 1);
  const before = last.length ? clamp(last.reduce((t, l) => t + l.minutes, 0) / (14 * 90), 0, 1) : null;
  let share = before;
  if (now) {
    // Minutes at every club this season, so a mid-season move does not read as a lost place.
    const sofar = p.seasons.filter((l) => l.season === s.season).reduce((t, l) => t + l.minutes, 0);
    const season = Math.max(now, 14);
    share = (sofar + (before ?? 0.45) * (season - now) * 90) / (season * 90);
  }
  return {
    id: p.id, age: age(p, s.day), role: p.role, minutes, share: share === null ? null : clamp(share, 0, 1),
    rating: apps ? lines.reduce((t, l) => t + l.ratingSum * weight(l), 0) / apps : null,
    club: main?.clubId ?? p.clubId,
    competition: main ? s.clubs[main.clubId]?.strength ?? null : p.clubId ? s.clubs[p.clubId].strength : null,
    contractLeft: p.contract ? p.contract.until - s.season : null, attached: p.clubId !== null,
    academy: academyRecord(s, p),
  };
}

function academyRecord(s: GameState, p: Person): PublicFacts['academy'] {
  if (s.rules < 14) return null;
  const lines = (p.youth ?? []).filter((l) => l.season > s.season - 1 - ACADEMY_RECORD.seasons && l.apps > 0);
  const apps = lines.reduce((t, l) => t + l.apps, 0);
  return apps ? { apps, rating: lines.reduce((t, l) => t + l.ratingSum, 0) / apps } : null;
}

/** Each line's ordinary match mark and its spread, over the last two seasons of public marks. */
export type Marks = Record<Line, { mean: number; sd: number }>;
export function marks(s: GameState): Marks {
  const seen: Record<Line, number[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of Object.values(s.people)) {
    for (const l of p.seasons) if (l.season >= s.season - 1 && l.apps >= 3) seen[ROLE_LINE[p.role]].push(l.ratingSum / l.apps);
  }
  const of = (v: number[]) => {
    const mean = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 6.5;
    return { mean, sd: v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) : 0.5 };
  };
  return { GK: of(seen.GK), DEF: of(seen.DEF), MID: of(seen.MID), FWD: of(seen.FWD) };
}

/** How good a club's recruitment staff are, fixed for the career. */
export const recruitmentQuality = (s: GameState, clubId: string): number => new Rng(s.seed, 'recruit-dept', clubId).uniform(0.35, 0.9);

export interface Judgement { level: number; spread: number; confidence: number }

/** What the judging club knows of itself: its own players it can rate properly. */
export interface Yardstick { mean: number; strength: number; quality: number; marks: Marks }
export function yardstick(s: GameState, clubId: string, league: Marks = marks(s)): Yardstick {
  const own = members(s, clubId, 'senior').map(ovr).sort((a, b) => b - a).slice(0, 14);
  return {
    mean: own.length ? own.reduce((a, b) => a + b, 0) / own.length : 60,
    strength: s.clubs[clubId].strength, quality: recruitmentQuality(s, clubId), marks: league,
  };
}

/** What the public record alone supports, before any one club's own leaning. */
function record(f: PublicFacts, y: Yardstick): Judgement {
  const confidence = f.minutes / (f.minutes + 900 * (1.4 - 0.6 * y.quality));
  const where = f.competition === null ? 0 : 0.8 * (f.competition - y.strength);
  // With nothing seen on a senior pitch it is a guess from age and the company he keeps.
  let base = Math.min(y.mean - 6, y.mean - 16 + 2 * (f.age - 17)) + where / 2;
  // An academy record is evidence of its own, and worth the same whether or not a club still holds him.
  const schooled = f.academy ? f.academy.apps / (f.academy.apps + ACADEMY_RECORD.apps * (1.4 - 0.6 * y.quality)) : 0;
  if (f.academy) {
    const a = ACADEMY_RECORD;
    const shown = a.level + a.perMark * (f.academy.rating - a.mark) + a.perYear * (Math.min(f.age, a.until) - a.age);
    base += (shown - base) * schooled;
  }
  if (f.minutes > 0) {
    const line = y.marks[ROLE_LINE[f.role]];
    const form = f.rating === null ? 0 : clamp((f.rating - line.mean) / Math.max(line.sd, 0.25), -2, 2);
    const seen = y.mean - 2 + where + (f.share === null ? 0 : 5 * (f.share - 0.45)) + 2.5 * form * confidence;
    // What has been seen takes over from the guess across about ten matches.
    base += (seen - base) * Math.min(1, f.minutes / 900);
  }
  // Being without a club counts against him most where there is little else to go on.
  if (!f.attached) base -= 14 * (1 - Math.max(confidence, schooled));
  return { level: base, spread: 2.5 + (6 + (f.age <= 21 ? 2 : 0)) * (1 - Math.max(confidence, schooled * 0.8)), confidence };
}

/** A league first team's usual level and club strength over long careers (seeds 21-23: 67-70 and 65). Fixed, so nobody's squad moves it. */
const COMMON = { mean: 69, strength: 65, quality: 0.6 };
const UNSEEN: Marks = { GK: { mean: 0, sd: 1 }, DEF: { mean: 0, sd: 1 }, MID: { mean: 0, sd: 1 }, FWD: { mean: 0, sd: 1 } };
/**
 * How an ordinary observer would rate a player from what the manager can also see: age, senior minutes, whether he
 * has a club, and that club's standing, which is where it finished last season. Unlike a computer club's judgement
 * it leaves out match marks, academy ones included, because the manager is not shown other clubs' and could work them back from the range.
 */
export const publicView = (s: GameState, p: Person): Judgement => record({ ...publicFacts(s, p), rating: null, academy: null }, { ...COMMON, marks: UNSEEN });

export function judgeFacts(s: GameState, clubId: string, f: PublicFacts, y: Yardstick): Judgement {
  const { level: base, spread, confidence } = record(f, y);
  const bias = new Rng(s.seed, 'recruit-bias', clubId, f.id).uniform(-1, 1);
  const noise = new Rng(s.seed, 'recruit-noise', clubId, f.id, s.season, s.day % 364 < 100 ? 0 : 1).uniform(-1, 1);
  return { level: base + 0.5 * spread * (1.3 - 0.6 * y.quality) * (0.6 * bias + 0.4 * noise), spread, confidence };
}

export const judge = (s: GameState, clubId: string, p: Person, y: Yardstick = yardstick(s, clubId)): Judgement =>
  judgeFacts(s, clubId, publicFacts(s, p), y);

/**
 * How a club ranks players it might take: its own it knows. From rules 11 a computer club rates anyone else on
 * public evidence; the manager's staff keep to the manager's own figures. Built once for a pass over many players.
 */
export function sight(s: GameState, clubId: string): (p: Person) => number {
  if (s.rules < 11 || clubId === s.userClub) return ovr;
  const y = yardstick(s, clubId);
  const seen = new Map<string, number>();
  return (p) => {
    if (p.clubId === clubId) return ovr(p);
    let v = seen.get(p.id);
    if (v === undefined) seen.set(p.id, v = judge(s, clubId, p, y).level);
    return v;
  };
}

/**
 * Players a club's staff pass over. The manager's own keep off the shortlist and
 * anyone the manager has passed on. Under rules 11 other clubs cannot
 * know it, and also never see a free agent who is still in the game only because the manager shortlisted him.
 */
export const leftForManager = (s: GameState, clubId: string, p: Person, sameMarket: boolean): boolean =>
  s.rules >= 11 && clubId !== s.userClub ? p.squad === 'free' && p.unattachedSeasons > 2
    : (!!s.dossiers[p.id]?.shortlisted || s.dossiers[p.id]?.passed !== undefined) && sameMarket;
