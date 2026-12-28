import { project, youthCoaching } from './projects';
import { attended as enrol } from './careers';
import { coached, counts, fillPlaces, hasPlaces, placesOf } from './coaching';
import { COACHING, FAMILIES, FAMILY_SKILLS, RETRAIN, ROLE_WEIGHTS, YEAR, type Role } from './rules';
import { learn, planned, seasonPlans } from './plans';
import { dynamic, spellRate, startSpell, timingShift } from './spells';
import type { GameState, Person } from './types';
import { Rng, clamp } from './rng';
import { age, familyMean, ovr, roleScore } from './ratings';

const base = (years: number): number =>
  years <= 15 ? 3 : years <= 18 ? 4 : years <= 21 ? 3.2 : years <= 24 ? 2 : years <= 27 ? 0.9 : years <= 30 ? 0.35 : 0.15;

export function timing(curve: Person['curve'], years: number): number {
  if (curve === 'early') return years <= 19 ? 1.2 : 0.75;
  if (curve === 'late') return years <= 20 ? 0.75 : years <= 26 ? 1.35 : 1.1;
  return 1;
}

export interface GrowthInput {
  years: number; role: Role; curve: Person['curve']; q: number; coaching: number; professionalism: number;
  readiness: number; variation: number; gap: number; rounds: number; shift?: number;
}
/** One round's OVR growth. coaching and professionalism are 0-100. */
export function growth(x: GrowthInput): number {
  const shifted = x.role === 'GK' ? x.years - 2 : x.years;
  return (base(shifted) * timing(x.curve, shifted - (x.shift ?? 0)) * x.variation
    * (0.45 + 0.55 * x.q) * (0.8 + 0.4 * x.coaching / 100) * (0.8 + 0.4 * x.professionalism / 100)
    * x.readiness * Math.min(1, x.gap / 8)) / x.rounds;
}

/** Add skill points so the natural role rises by `gain`, never crossing the ceiling. */
export function applyGrowth(p: Person, gain: number, boosts: Record<number, number> = {}): void {
  const weights = ROLE_WEIGHTS[p.role];
  const mult = new Array<number>(30).fill(0);
  let weighted = 0;
  for (const f of FAMILIES) {
    if (!weights[f]) continue;
    const m = p.focus === f ? 1.5 : 1;
    for (const i of FAMILY_SKILLS[f]) mult[i] = m;
    weighted += (weights[f] / 100) * m;
  }
  if (!weighted || gain <= 0) return;
  const add = mult.map((m, i) => (m * gain * (1 + (boosts[i] ?? 0))) / weighted);
  const apply = (k: number) => p.skills.map((v, i) => Math.min(99, v + add[i] * k));
  let k = 1;
  if (roleScore(apply(1), p.role) > p.ceiling) {
    let lo = 0, hi = 1;
    for (let n = 0; n < 30; n++) { const mid = (lo + hi) / 2; if (roleScore(apply(mid), p.role) > p.ceiling) hi = mid; else lo = mid; }
    k = lo;
  }
  p.skills = apply(k).map((v) => Math.round(v * 1e5) / 1e5);
}

/** 06: the better of the rolling senior-minutes share and the rolling academy-session share. */
export function opportunity(minutes: number[], sessions: number[], years: number): number {
  const share = (values: number[], full: number) => {
    const window = values.slice(-4);
    return window.length ? window.reduce((a, b) => a + b, 0) / (full * window.length) : 0;
  };
  return clamp(Math.max(share(minutes, 90), share(sessions, 1) * (years < 19 ? 0.65 : 0.35)), 0, 1);
}

/** The day the training interval ending at this round began: the previous round, or day 0 of the season. */
export function intervalStart(s: GameState): number {
  const opening = s.season * YEAR;
  return Math.max(opening, ...s.fixtures.filter((f) => f.season === s.season && f.day < s.day).map((f) => f.day));
}

/**
 * Called once per league round, after the match minutes are recorded.
 * `injuredBefore` is each player's injury date as the lineups locked, so an injury picked up
 * today is charged to the next interval, not to the one just completed.
 */
export function developRound(s: GameState, legacyBoost: (clubId: string) => Record<number, number>, injuredBefore: Record<string, number>): void {
  const start = intervalStart(s);
  const length = Math.max(1, s.day - start);
  const boosts: Record<string, Record<number, number>> = {};
  for (const id of Object.keys(s.clubs)) {
    boosts[id] = legacyBoost(id);
    fillPlaces(s, id);
  }
  const plans = planned(s);
  if (plans && start <= s.season * YEAR) seasonPlans(s, start);
  // Minutes in each position at this round's matches, for position training.
  const played = new Map<string, { role: Role; minutes: number }>();
  if (plans) for (const f of s.fixtures) if (f.day === s.day && f.result) for (const m of f.result.players) played.set(m.personId, { role: m.role, minutes: m.minutes });
  // Academy sessions only count from the day a player joined the club.
  const joined = new Map<string, number>();
  for (const t of s.transfers) if (t.to && t.day > start) joined.set(`${t.personId}:${t.to}`, t.day);
  for (const p of Object.values(s.people)) {
    if (p.squad === 'retired' || p.squad === 'departed') continue;
    const years = age(p, s.day);
    const injured = clamp((injuredBefore[p.id] ?? p.injuredUntil) - start, 0, length);
    const readiness = 1 - injured / length;
    const club = p.clubId ? s.clubs[p.clubId] : null;
    if (club) {
      const since = joined.get(`${p.id}:${club.id}`) ?? start;
      const attended = clamp(readiness - (since - start) / length, 0, 1);
      p.recent.youth = [...(p.recent.youth ?? []), p.squad === 'academy' ? attended : 0].slice(-4);
      // A whole interval in the academy, fit for at least part of it.
      if (p.squad === 'academy' && since <= start && attended > 0) enrol(s, p);
    }
    const q = club ? opportunity(p.recent.minutes, p.recent.youth!, years) : 0.3;
    const variation = new Rng(s.seed, 'variation', p.id, s.season).uniform(0.85, 1.15);
    const moving = dynamic(s);
    if (moving) startSpell(s, p, q);
    // The curve's years are shifted a little per player, so the ages alone do not give it away.
    const gain = growth({
      shift: moving ? timingShift(s.seed, p.id) : 0,
      years, role: p.role, curve: p.curve, q, coaching: !club ? 40 : p.squad === 'academy' ? youthCoaching(s, club.id, start) : club.coaching, professionalism: p.traits.professionalism,
      readiness, variation, gap: Math.max(0, p.ceiling - ovr(p)), rounds: 14,
    });
    // A project bought, or a player named, part way through an interval counts from the next one.
    const bought = club && p.squad === 'academy' && hasPlaces(s, club.id) ? project(s, club.id, 'coaching')! : null;
    const place = bought && counts(s, bought.day, start)
      ? placesOf(s, club!.id).find((x) => x.personId === p.id && (x.started || counts(s, x.from, start))) : undefined;
    // The first interval a player is fit to train fixes the place, whether or not there is room to grow.
    if (place && readiness > 0) place.started = true;
    const rate = moving ? spellRate(p) : 1;
    const before = ovr(p);
    if (plans && club?.id === s.userClub && (p.skillStart?.season !== s.season || p.skillStart.focus !== p.focus)) {
      p.skillStart = { season: s.season, day: s.day, focus: p.focus, means: FAMILIES.map((f) => Math.round(familyMean(p.skills, f))) };
    }
    const second = plans && club ? p.retrain?.role : undefined;
    // Only the days that were both fit and under the plan count, for progress and for what it costs.
    const fit = length - injured;
    const training = second ? clamp(s.day - Math.max(start + injured, p.retrain!.from), 0, fit) : 0;
    // Time spent learning a position is time not spent improving: that share of the growth is forgone.
    applyGrowth(p, gain * (fit ? 1 - RETRAIN.share * (training / fit) : 1) * rate, club && p.squad === 'academy' ? boosts[club.id] : {});
    if (training) {
      const there = played.get(p.id);
      learn(s, p, training / length, there && there.role === second ? there.minutes : 0);
    }
    if (place) {
      const extra = Math.min((ovr(p) - before) * COACHING.bonus, COACHING.cap - coached(s, p.id));
      const trained = ovr(p);
      // No legacy boosts here: they would carry the extra past its cap.
      if (extra > 0) applyGrowth(p, extra);
      place.bonus = Math.min(COACHING.cap, place.bonus + Math.max(0, ovr(p) - trained));
    }
    if (plans && club?.id === s.userClub) {
      const log = (p.growthLog ??= []);
      if (log.at(-1)?.[0] !== s.season) log.push([s.season, Math.round(before * 10), Math.round(before * 10)]);
      log.at(-1)![2] = Math.round(ovr(p) * 10);
    }
  }
}

/** Development credit: one documented day for each fit day registered, through age 21. */
export function creditTraining(s: GameState): void {
  for (const p of Object.values(s.people)) {
    if (!p.clubId || p.injuredUntil > s.day || age(p, s.day) > 21) continue;
    p.trainingDays[p.clubId] = (p.trainingDays[p.clubId] ?? 0) + 1;
  }
}

export function agePlayer(p: Person, day: number): void {
  const years = age(p, day) - (p.role === 'GK' ? 2 : 0);
  if (years < 29) return;
  const [move, phys, other] = years <= 31 ? [0.7, 0, 0] : years <= 34 ? [1.6, 0.8, 0.3] : [2.5, 1.3, 0.8];
  p.skills = p.skills.map((v, i) => {
    const loss = FAMILY_SKILLS.M.includes(i) ? move : FAMILY_SKILLS.P.includes(i) ? phys : other;
    return Math.max(1, v - loss);
  });
}
