import { FAMILIES, FAMILY_SKILLS, ROLE_WEIGHTS, type Role } from './rules';
import type { GameState, Person } from './types';
import { Rng, clamp } from './rng';
import { age, ovr, roleScore } from './ratings';

const base = (years: number): number =>
  years <= 15 ? 3 : years <= 18 ? 4 : years <= 21 ? 3.2 : years <= 24 ? 2 : years <= 27 ? 0.9 : years <= 30 ? 0.35 : 0.15;

export function timing(curve: Person['curve'], years: number): number {
  if (curve === 'early') return years <= 19 ? 1.2 : 0.75;
  if (curve === 'late') return years <= 20 ? 0.75 : years <= 26 ? 1.35 : 1.1;
  return 1;
}

export interface GrowthInput {
  years: number; role: Role; curve: Person['curve']; q: number; coaching: number; professionalism: number;
  readiness: number; variation: number; gap: number; rounds: number;
}
/** One round's OVR growth. coaching and professionalism are 0-100. */
export function growth(x: GrowthInput): number {
  const shifted = x.role === 'GK' ? x.years - 2 : x.years;
  return (base(shifted) * timing(x.curve, shifted) * x.variation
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

export function opportunity(minutes: number[], readiness: number, years: number): number {
  const window = minutes.slice(-4);
  const senior = window.length ? window.reduce((a, b) => a + b, 0) / (90 * window.length) : 0;
  const youth = readiness * (years < 19 ? 0.65 : 0.35);
  return clamp(Math.max(senior, youth), 0, 1);
}

/** Called once per league round, after the match minutes are recorded. */
export function developRound(s: GameState, legacyBoost: (clubId: string) => Record<number, number>): void {
  const roundStart = s.day - 24;
  const boosts: Record<string, Record<number, number>> = {};
  for (const id of Object.keys(s.clubs)) boosts[id] = legacyBoost(id);
  for (const p of Object.values(s.people)) {
    if (p.squad === 'retired' || p.squad === 'departed') continue;
    const years = age(p, s.day);
    const injured = clamp(p.injuredUntil - roundStart, 0, 24);
    const readiness = 1 - injured / 24;
    const club = p.clubId ? s.clubs[p.clubId] : null;
    const q = club ? opportunity(p.recent.minutes, readiness, years) : 0.3;
    const variation = new Rng(s.seed, 'variation', p.id, s.season).uniform(0.85, 1.15);
    const gain = growth({
      years, role: p.role, curve: p.curve, q, coaching: club?.coaching ?? 40, professionalism: p.traits.professionalism,
      readiness, variation, gap: Math.max(0, p.ceiling - ovr(p)), rounds: 14,
    });
    applyGrowth(p, gain, club && p.squad === 'academy' ? boosts[club.id] : {});
    // Development credit counts documented training through age 21.
    if (club && years <= 21) p.trainingDays[club.id] = (p.trainingDays[club.id] ?? 0) + 26 * readiness;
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
