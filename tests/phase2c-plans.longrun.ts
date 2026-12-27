// Measured, not balanced: does any fixed development plan beat the staff's plans on the manager's young players?
// Run with: npx vitest run --config vitest.longrun.config.ts phase2c-plans
// Seeds 1-4, five seasons each. Each strategy changes only the manager's plans; AI clubs always use staff plans.
// The threshold below is an assumption made by the implementer and must be confirmed by the lead.
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { retrainError, staffPlan } from '../src/sim/plans';
import { ovr, age } from '../src/sim/ratings';
import { members } from '../src/sim/squad';
import { FAMILIES, SECONDARY_ROLES, type Family } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const SEEDS = [1, 2, 3, 4];
const SEASONS = 5;
const ROUNDS = 14;
/** Assumed "trivial" margin in OVR points, for the comparison only. Confirm or change it, do not rely on it. */
const TRIVIAL = 0.25;

type Strategy = 'staff' | 'balanced' | 'retrain' | `focus:${Family}`;
const STRATEGIES: Strategy[] = ['staff', 'balanced', ...FAMILIES.map((f) => `focus:${f}` as Strategy), 'retrain'];

interface Seen { first: number; last: number }
interface Result {
  tracked: number; gains: number[]; best: number; retrainedMilestones: number;
  recs: { focus: Record<string, number>; retrain: { none: number; yes: number } };
}

/** The manager's academy players, and senior players aged 23 or under who are not temporary cover. */
function youth(s: GameState): Person[] {
  const academy = members(s, s.userClub, 'academy');
  const young = members(s, s.userClub, 'senior').filter((p) => age(p, s.day) <= 23 && !p.temporary);
  return [...academy, ...young];
}

/**
 * Set the manager's plans for one round. Each line does what the focus and retrain commands do: a chosen
 * plan is recorded as the manager's (planOwn), so the staff leave it alone. Direct writes keep the
 * longer runs fast: every command clones the whole career.
 */
function applyStrategy(s: GameState, strategy: Strategy): void {
  if (strategy === 'staff') return;
  for (const p of youth(s)) {
    if (strategy === 'balanced') {
      p.focus = null; p.planOwn = true; delete p.retrain;
    } else if (strategy.startsWith('focus:')) {
      p.focus = strategy.slice(6) as Family; p.planOwn = true;
    } else {
      // Retrain everyone: whenever they have no move under way and a second position is open, start one.
      if (p.retrain || p.secondary.length >= 2) continue;
      const role = SECONDARY_ROLES[p.role].find((r) => !p.secondary.includes(r));
      if (role && !retrainError(s, p, role)) { p.retrain = { role, done: 0, from: s.day }; p.planOwn = true; }
    }
  }
}

function run(seed: number, strategy: Strategy): Result {
  let s = createCareer(seed);
  const seen = new Map<string, Seen>();
  const recs: Result['recs'] = { focus: {}, retrain: { none: 0, yes: 0 } };
  const observe = (state: GameState) => {
    for (const p of youth(state)) {
      const v = ovr(p);
      const got = seen.get(p.id);
      if (got) got.last = v; else seen.set(p.id, { first: v, last: v });
    }
  };
  for (let season = 0; season < SEASONS; season++) {
    // What the staff would recommend at the start of the season, for the staff strategy only.
    if (strategy === 'staff') {
      for (const p of youth(s)) {
        const plan = staffPlan(s, p);
        const key = plan.focus ?? 'none';
        recs.focus[key] = (recs.focus[key] ?? 0) + 1;
        recs.retrain[plan.retrain ? 'yes' : 'none']++;
      }
    }
    for (let round = 0; round < ROUNDS; round++) {
      applyStrategy(s, strategy);
      observe(s);
      s = playMatch(s);
    }
    observe(s);
    s = fullSeasonEnd(s);
  }
  // Players who joined and left in between still count from first to last sighting.
  const gains = [...seen.values()].map((x) => x.last - x.first);
  const best = Math.max(...[...seen.values()].map((x) => x.last));
  const retrainedMilestones = s.milestones.filter((m) => m.type === 'retrained' && m.clubId === s.userClub).length;
  return { tracked: seen.size, gains, best, retrainedMilestones, recs };
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

test('plans compared across seeds 1-4 and five seasons: mean ability gain, best natural OVR, staff recommendations', () => {
  const table: Record<string, { tracked: number; meanGain: number; bestOfSeeds: number; bestOverall: number; retrained: number; recs?: Result['recs'] }> = {};
  for (const strategy of STRATEGIES) {
    const perSeed = SEEDS.map((seed) => run(seed, strategy));
    const gains = perSeed.flatMap((r) => r.gains);
    const recs = strategy === 'staff' ? perSeed.reduce<Result['recs']>((acc, r) => {
      for (const [k, v] of Object.entries(r.recs.focus)) acc.focus[k] = (acc.focus[k] ?? 0) + v;
      acc.retrain.none += r.recs.retrain.none; acc.retrain.yes += r.recs.retrain.yes;
      return acc;
    }, { focus: {}, retrain: { none: 0, yes: 0 } }) : undefined;
    table[strategy] = {
      tracked: perSeed.reduce((n, r) => n + r.tracked, 0),
      meanGain: mean(gains),
      bestOfSeeds: mean(perSeed.map((r) => r.best)),
      bestOverall: Math.max(...perSeed.map((r) => r.best)),
      retrained: perSeed.reduce((n, r) => n + r.retrainedMilestones, 0),
      recs,
    };
    expect(Number.isFinite(table[strategy].meanGain)).toBe(true);
    expect(table[strategy].tracked).toBeGreaterThan(0);
  }

  const lines = [
    `phase2c-plans longrun: seeds ${SEEDS.join(',')}, ${SEASONS} seasons, ${ROUNDS} rounds each; TRIVIAL assumed ${TRIVIAL} OVR`,
    'strategy        tracked  meanGain  bestOVR(seed mean)  bestOVR(max)  retrained',
    ...STRATEGIES.map((st) => {
      const t = table[st];
      return `${st.padEnd(16)}${String(t.tracked).padStart(7)}${t.meanGain.toFixed(2).padStart(10)}${t.bestOfSeeds.toFixed(2).padStart(20)}${t.bestOverall.toFixed(2).padStart(14)}${String(t.retrained).padStart(11)}`;
    }),
    `staff recommendations (season starts, all manager youth): focus ${JSON.stringify(table.staff.recs!.focus)}; retrain ${JSON.stringify(table.staff.recs!.retrain)}`,
  ];
  process.stdout.write(`${lines.join('\n')}\n`);

  // Fixed plans and the all-retrain plan against the better of balanced and staff.
  const reference = Math.max(table.staff.meanGain, table.balanced.meanGain);
  const referenceBest = Math.max(table.staff.bestOverall, table.balanced.bestOverall);
  for (const st of STRATEGIES.filter((x) => x.startsWith('focus:') || x === 'retrain')) {
    const beatsMean = table[st].meanGain - reference;
    const beatsBest = table[st].bestOverall - referenceBest;
    process.stdout.write(`${st}: mean gain vs best of staff/balanced ${beatsMean >= 0 ? '+' : ''}${beatsMean.toFixed(2)}; best OVR vs best of staff/balanced ${beatsBest >= 0 ? '+' : ''}${beatsBest.toFixed(2)}\n`);
    expect(beatsMean, `${st} mean gain`).toBeLessThanOrEqual(TRIVIAL);
  }
}, 1_200_000);

test('the same seed and strategy replay identically', () => {
  const a = run(1, 'staff');
  const b = run(1, 'staff');
  expect(JSON.stringify(a)).toBe(JSON.stringify(b));
}, 600_000);
