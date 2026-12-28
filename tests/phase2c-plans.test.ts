// Phase 2C-1 individual development plans: focus, position training, staff plans and saves.
// Fast, deterministic: every career is seed 1 or 2 and every twin differs in one field only.
import { describe, expect, test } from 'vitest';
import { createCareer, dispatch, playMatch } from './helpers';
import { applyGrowth, developRound } from '../src/sim/develop';
import { learn, planned, retrainError, retrainRounds, seasonPlans, staffPlan } from '../src/sim/plans';
import { familiarity, ovr, roleScore, familyMean } from '../src/sim/ratings';
import { members } from '../src/sim/squad';
import { move } from '../src/sim/market';
import { parseSave, serialize, SaveError } from '../src/sim/save';
import { FAMILIES, FAMILY_SKILLS, ROLES, ROLE_WEIGHTS, RETRAIN, SECONDARY_ROLES, YEAR, type Family, type Role } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const clone = <T,>(x: T): T => structuredClone(x);
const NO_BOOST = () => ({});

/** Seed 1 after two rounds: a mid-season career with results, cached and cloned per test. */
let mid: GameState | undefined;
function midSeason(): GameState {
  if (!mid) mid = playMatch(playMatch(createCareer(1)));
  return clone(mid);
}
/** Seed 1 on the first round's day, before any result: developRound sees a fresh interval. */
function firstRound(seed = 1): GameState {
  const s = createCareer(seed);
  s.day = 21;
  return s;
}

/** Outfield senior players of the manager's club, in id order so every run picks the same ones. */
const outfield = (s: GameState): Person[] =>
  members(s, s.userClub, 'senior').filter((p) => p.role !== 'GK').sort((a, b) => (a.id < b.id ? -1 : 1));
const pick = (s: GameState): Person => outfield(s)[0];
/** The first outfield player, made a central midfielder so that AM is a near move and ST a far one. */
const learner = (s: GameState): Person => {
  const p = pick(s);
  p.role = 'CM'; p.secondary = [];
  return p;
};

/** Skills that differ by slot so family means are not all equal. */
const varied = (): number[] => Array.from({ length: 30 }, (_, i) => 45 + ((i * 7) % 19));

/** A controlled player: identical in every test except the fields the test sets. */
function twin(role: Role, extra: Partial<Person> = {}): Person {
  const src = pick(firstRound());
  return { ...src, role, secondary: [], skills: varied(), ceiling: 95, curve: 'standard', focus: null, retrain: undefined, planOwn: undefined, ...extra } as Person;
}

const natural = (p: Person): number => roleScore(p.skills, p.role);
const famMean = (p: Person, f: Family): number => familyMean(p.skills, f);

describe('focus adds no total growth', () => {
  test('natural-role gain is equal for a focused and an unfocused twin, and the distribution differs', () => {
    for (const role of ROLES.filter((r) => r !== 'GK')) {
      for (const f of FAMILIES) {
        const a = twin(role), b = twin(role, { focus: f });
        const natA = natural(a), natB = natural(b);
        const famA = FAMILIES.map((x) => famMean(a, x)), famB = FAMILIES.map((x) => famMean(b, x));
        applyGrowth(a, 3); applyGrowth(b, 3);
        expect(Math.abs((natural(a) - natA) - (natural(b) - natB)), `${role} focus ${f}`).toBeLessThan(1e-3);
        expect(Math.abs((natural(a) - natA) - 3), `${role} gain`).toBeLessThan(1e-3);
        if (ROLE_WEIGHTS[role][f] > 0) {
          // The focused family takes a larger share: its mean rises more than in the unfocused twin, and the others less.
          const i = FAMILIES.indexOf(f);
          const riseA = famMean(a, f) - famA[i], riseB = famMean(b, f) - famB[i];
          expect(riseB, `${role} focus ${f} family rise`).toBeGreaterThan(riseA + 1e-6);
          const other = FAMILIES.find((x) => x !== f && ROLE_WEIGHTS[role][x] > 0)!;
          const j = FAMILIES.indexOf(other);
          expect(famMean(b, other) - famB[j], `${role} other family`).toBeLessThan(famMean(a, other) - famA[j]);
        } else {
          // A family the role does not use is not moved by the focus at all.
          expect(b.skills).toEqual(a.skills);
        }
      }
    }
  });

  test('end to end over a round, a focused and an unfocused twin gain the same natural OVR', () => {
    const s1 = midSeason();
    const target = pick(s1);
    target.skills = varied();
    target.ceiling = 95;
    const s2 = clone(s1);
    members(s2, s2.userClub, 'senior').find((p) => p.id === target.id)!.focus = 'C';
    const before = ovr(target);
    developRound(s1, NO_BOOST, {});
    developRound(s2, NO_BOOST, {});
    const a = s1.people[target.id], b = s2.people[target.id];
    expect(a.skills).not.toEqual(varied());
    expect(Math.abs((ovr(a) - before) - (ovr(b) - before))).toBeLessThan(0.01);
    expect(ovr(a) - before).toBeGreaterThan(0);
    expect(a.skills).not.toEqual(b.skills);
  });
});

describe('position training', () => {
  test('a learned position takes 14 fit rounds when near and 28 when far, and 45 minutes there halves that', () => {
    const near = SECONDARY_ROLES.CM[0]; // AM
    const far = 'ST' as Role; // not a neighbour of CM
    expect(retrainRounds('CM', near)).toBe(RETRAIN.near);
    expect(retrainRounds('CM', far)).toBe(RETRAIN.far);
    const rounds = (role: Role, minutes: number) => {
      const s = firstRound();
      const p = learner(s);
      p.retrain = { role, done: 0, from: 0 };
      let n = 0;
      while (p.retrain && n < 100) { learn(s, p, 1, minutes); n++; }
      return n;
    };
    expect(rounds(near, 0)).toBe(14);
    expect(rounds(far, 0)).toBe(28);
    expect(rounds(near, 45)).toBe(7);
    expect(rounds(far, 90)).toBe(14);
    expect(rounds(near, 44)).toBe(14);
  });

  test('a half-fit round counts half a round; an injured round does not progress', () => {
    const s = firstRound();
    const p = learner(s);
    p.retrain = { role: 'AM', done: 0, from: 0 };
    learn(s, p, 0, 0);
    expect(p.retrain!.done).toBe(0);
    learn(s, p, 0.5, 0);
    expect(p.retrain!.done).toBeCloseTo(0.5 / RETRAIN.near, 12);
  });

  test('a fully injured interval leaves skills and position training untouched', () => {
    const s = firstRound();
    const p = learner(s);
    p.injuredUntil = 10 ** 6;
    p.retrain = { role: 'AM', done: 0.2, from: s.day };
    p.planOwn = true;
    const skills = [...p.skills];
    developRound(s, NO_BOOST, {});
    expect(s.people[p.id].skills).toEqual(skills);
    expect(s.people[p.id].retrain).toEqual({ role: 'AM', done: 0.2, from: s.day });
    expect(s.people[p.id].secondary).toEqual([]);
  });

  test('a part-injured interval counts the fit part only', () => {
    const s = firstRound();
    const p = learner(s);
    p.retrain = { role: 'AM', done: 0, from: 0 };
    p.planOwn = true;
    developRound(s, NO_BOOST, { [p.id]: 10 }); // injured for 10 of the 21 days in the interval
    expect(s.people[p.id].retrain!.done).toBeCloseTo((11 / 21) / RETRAIN.near, 9);
  });

  test('the manager starts a move, 14 rounds later it is learned once, with a milestone and an inbox note', () => {
    let s = firstRound();
    const p = learner(s);
    s = dispatch(s, { type: 'retrain', personId: p.id, role: 'AM' }).state;
    s.people[p.id].retrain!.from = 0; // in place for the whole interval these rounds repeat
    expect(s.people[p.id].retrain?.role).toBe('AM');
    for (let round = 1; round <= 14; round++) {
      developRound(s, NO_BOOST, {});
      if (round < 14) expect(s.people[p.id].secondary, `round ${round}`).toEqual([]);
    }
    const q = s.people[p.id];
    expect(q.secondary).toEqual(['AM']);
    expect(q.retrain).toBeUndefined();
    expect(s.milestones.filter((m) => m.personId === p.id && m.type === 'retrained')).toHaveLength(1);
    expect(s.inbox.some((m) => m.id === `in-role-${p.id}-AM`)).toBe(true);
    // Running the round again adds nothing.
    developRound(s, NO_BOOST, {});
    expect(s.people[p.id].secondary).toEqual(['AM']);
    expect(s.milestones.filter((m) => m.personId === p.id && m.type === 'retrained')).toHaveLength(1);
  });

  test('own-position familiarity is 1 while retraining and 0 after; the new one is 3 once learned', () => {
    let s = firstRound();
    const p = learner(s);
    s = dispatch(s, { type: 'retrain', personId: p.id, role: 'AM' }).state;
    s.people[p.id].retrain!.from = 0; // in place for the whole interval these rounds repeat
    expect(familiarity(s.people[p.id], s.people[p.id].role)).toBe(1);
    for (let round = 0; round < 14; round++) developRound(s, NO_BOOST, {});
    expect(familiarity(s.people[p.id], s.people[p.id].role)).toBe(0);
    expect(familiarity(s.people[p.id], 'AM')).toBe(3);
  });

  test('cancelling a move before it is learned restores full familiarity', () => {
    let s = firstRound();
    const p = learner(s);
    s = dispatch(s, { type: 'retrain', personId: p.id, role: 'AM' }).state;
    s = dispatch(s, { type: 'retrain', personId: p.id, role: null }).state;
    expect(s.people[p.id].retrain).toBeUndefined();
    expect(familiarity(s.people[p.id], s.people[p.id].role)).toBe(0);
  });

  test('a second position is added only once, even when the move is asked for again', () => {
    const s = firstRound();
    const p = learner(s);
    p.retrain = { role: 'AM', done: 0.99, from: s.day };
    learn(s, p, 1, 0);
    expect(p.secondary).toEqual(['AM']);
    // The old move is gone; asking for the same role again is refused as already known.
    expect(retrainError(s, p, 'AM')).toBe('They already play there');
  });

  test('a player with two secondary positions cannot learn a third', () => {
    const s = firstRound();
    const p = learner(s);
    p.secondary = ['AM', 'DM'];
    const other = (['W', 'ST', 'CB', 'FB'] as Role[]).find((r) => r !== p.role && !p.secondary.includes(r))!;
    expect(retrainError(s, p, other)).toBe('They already cover two other positions');
    expect(dispatch(s, { type: 'retrain', personId: p.id, role: other }).error).toBe('They already cover two other positions');
  });
});

/**
 * How much of a round's natural-role growth a learning player keeps. The brief says position training takes
 * about a quarter of it. Measured through developRound, same player, same round, with and without a move.
 */
function naturalGainRatio(role: Role, second: Role): number {
  const withMove = firstRound(), without = clone(withMove);
  const p = pick(withMove);
  for (const s of [withMove, without]) {
    const q = s.people[p.id];
    q.role = role; q.secondary = []; q.skills = varied(); q.ceiling = 95; q.focus = null; q.planOwn = true; delete q.retrain;
  }
  withMove.people[p.id].retrain = { role: second, done: 0, from: 0 };
  const before = roleScore(withMove.people[p.id].skills, role);
  developRound(withMove, NO_BOOST, {});
  developRound(without, NO_BOOST, {});
  const gainMove = roleScore(withMove.people[p.id].skills, role) - before;
  const gainNone = roleScore(without.people[p.id].skills, role) - before;
  return gainMove / gainNone;
}

describe('position training share of growth (brief: about 25 per cent)', () => {
  test('outfield pairs: natural-role growth with a move, against without', () => {
    const rows: string[] = [];
    for (const role of ROLES.filter((r) => r !== 'GK')) for (const second of SECONDARY_ROLES[role]) {
      rows.push(`${role}->${second} ${naturalGainRatio(role, second).toFixed(3)}`);
    }
    // A quarter of the round is forgone, so the learner keeps about three quarters.
    expect(rows.length).toBeGreaterThan(0);
    const ratios = rows.map((r) => Number(r.split(' ')[1]));
    expect(Math.min(...ratios)).toBeGreaterThan(0.5);
    expect(Math.max(...ratios)).toBeLessThanOrEqual(1 + 1e-6);
    // The brief's claim: about a quarter of each round's growth is lost to the natural role.
    const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    console.log(`position training natural-growth ratio: ${rows.join('; ')}; mean ${mean.toFixed(3)}`);
    expect(mean).toBeLessThan(0.85);
  });
});

describe('position training errors', () => {
  test('goalkeepers cannot retrain, and nobody retrains into goal', () => {
    const s = firstRound();
    const p = pick(s);
    expect(retrainError(s, p, 'GK')).toBe('Goalkeepers stay in goal');
    const gk = s.people[members(s, s.userClub, 'senior').find((x) => x.role === 'GK')?.id ?? ''] ?? null;
    if (gk) expect(retrainError(s, gk, 'CB')).toBe('Goalkeepers stay in goal');
    const keeper = Object.values(s.people).find((x) => x.role === 'GK' && x.clubId === s.userClub);
    if (keeper) expect(dispatch(s, { type: 'retrain', personId: keeper.id, role: 'CB' }).error).toBe('Goalkeepers stay in goal');
  });

  test('a player who already plays a position cannot be sent to learn it', () => {
    const s = firstRound();
    const p = pick(s);
    expect(dispatch(s, { type: 'retrain', personId: p.id, role: p.role }).error).toBe('They already play there');
    p.secondary = ['AM'];
    expect(dispatch(s, { type: 'retrain', personId: p.id, role: 'AM' }).error).toBe('They already play there');
  });

  test('someone else\'s player cannot be retrained', () => {
    const s = firstRound();
    const other = Object.values(s.people).find((x) => x.squad === 'senior' && x.clubId !== s.userClub && x.role !== 'GK')!;
    expect(dispatch(s, { type: 'retrain', personId: other.id, role: 'AM' }).error).toBe('Not your player');
    expect(dispatch(s, { type: 'focus', personId: other.id, focus: 'A' }).error).toBe('Not your player');
  });

  test('on the old rules (rules 4) retraining is refused and developRound ignores a move that was already set', () => {
    const base = firstRound();
    base.rules = 4;
    const p = pick(base);
    expect(dispatch(base, { type: 'retrain', personId: p.id, role: 'AM' }).error).toBe('Position training starts next season');
    expect(planned(base)).toBe(false);

    const withMove = clone(base), without = clone(base);
    withMove.people[p.id].retrain = { role: 'AM', done: 0.3, from: 0 };
    developRound(withMove, NO_BOOST, {});
    developRound(without, NO_BOOST, {});
    expect(withMove.people[p.id].skills).toEqual(without.people[p.id].skills);
    expect(withMove.people[p.id].retrain).toEqual({ role: 'AM', done: 0.3, from: 0 });
    expect(withMove.people[p.id].secondary).toEqual([]);
  });

  test('a player outside a squad cannot start a move', () => {
    const s = firstRound();
    const p = pick(s);
    p.squad = 'free'; p.clubId = null;
    expect(retrainError(s, p, 'AM')).toBe('Not in a squad');
  });
});

describe('moving club clears the plan', () => {
  test('focus, manager choice and position training are removed when a player changes club', () => {
    let s = firstRound();
    const p = pick(s);
    s = dispatch(s, { type: 'focus', personId: p.id, focus: 'A' }).state;
    s = dispatch(s, { type: 'retrain', personId: p.id, role: 'AM' }).state;
    expect(s.people[p.id]).toMatchObject({ focus: 'A', planOwn: true, retrain: { role: 'AM' } });
    const dest = Object.keys(s.clubs).find((c) => c !== s.userClub)!;
    move(s, s.people[p.id], dest, 'senior', 0);
    expect(s.people[p.id].clubId).toBe(dest);
    expect(s.people[p.id].focus).toBeNull();
    expect(s.people[p.id].planOwn).toBeUndefined();
    expect(s.people[p.id].retrain).toBeUndefined();
  });
});

describe('staff recommendations', () => {
  test('two players who differ only in ceiling, curve and traits get the same plan', () => {
    const s = firstRound();
    const squad = [...members(s, s.userClub, 'senior'), ...members(s, s.userClub, 'academy')].slice(0, 12);
    for (const p of squad) {
      const variant: Person = {
        ...p, ceiling: Math.max(20, p.ceiling - 15), curve: p.curve === 'early' ? 'late' : 'early',
        traits: { professionalism: 100 - p.traits.professionalism, impulsiveness: 0, outspokenness: 100, media: 0, empathy: 100, resilience: 0 },
      };
      expect(staffPlan(s, variant), p.id).toEqual(staffPlan(s, p));
    }
  });

  test('older and goalkeeping players are not recommended a second position', () => {
    const s = firstRound();
    const p = pick(s);
    const old: Person = { ...p, born: s.day - 26 * YEAR, secondary: [], retrain: undefined };
    expect(staffPlan(s, old).retrain).toBeNull();
    const keeper = Object.values(s.people).find((x) => x.role === 'GK' && x.clubId === s.userClub);
    if (keeper) expect(staffPlan(s, keeper).retrain).toBeNull();
  });

  test('a staff plan shows its reason and never assigns a focus outside the families', () => {
    const s = firstRound();
    for (const p of outfield(s)) {
      const plan = staffPlan(s, p);
      expect(plan.focus === null || FAMILIES.includes(plan.focus)).toBe(true);
      expect(plan.why.length).toBeGreaterThan(0);
    }
  });
});

describe('progress does not depend on personality or reputation', () => {
  test('position training progress is identical across professionalism, while skills are not', () => {
    const s1 = firstRound(), s2 = clone(s1);
    const p = pick(s1);
    for (const s of [s1, s2]) {
      const q = s.people[p.id];
      q.retrain = { role: 'AM', done: 0, from: 0 };
      q.planOwn = true;
    }
    s1.people[p.id].traits.professionalism = 0;
    s2.people[p.id].traits.professionalism = 100;
    developRound(s1, NO_BOOST, {});
    developRound(s2, NO_BOOST, {});
    expect(s1.people[p.id].retrain!.done).toBe(s2.people[p.id].retrain!.done);
    expect(s1.people[p.id].skills).not.toEqual(s2.people[p.id].skills);
  });

  test('reputation, reach, approval and standing leave growth unchanged', () => {
    const s1 = firstRound(), s2 = clone(s1);
    const p = pick(s1);
    const q = s2.people[p.id];
    q.reputation = 99; q.standing = 99; q.attention = 99;
    q.reach = { home: 99, neutral: 99, foreign: 99 };
    q.approval = { home: 99, neutral: 99, foreign: 99 };
    developRound(s1, NO_BOOST, {});
    developRound(s2, NO_BOOST, {});
    expect(s2.people[p.id].skills).toEqual(s1.people[p.id].skills);
  });
});

describe('season start plans', () => {
  test('a manager choice survives the season start; the staff plan applies when the manager has not chosen', () => {
    const s = firstRound();
    const [chosen, staffed] = outfield(s);
    s.people[chosen.id].focus = 'C';
    s.people[chosen.id].planOwn = true;
    s.people[staffed.id].focus = 'K';
    delete s.people[staffed.id].planOwn;
    s.season++; s.day = s.season * YEAR;
    seasonPlans(s, s.day);
    expect(s.people[chosen.id].focus).toBe('C');
    expect(s.people[chosen.id].planOwn).toBe(true);
    expect(s.people[staffed.id].focus).toBe(staffPlan(s, s.people[staffed.id]).focus);
  });

  test('with delegation of training switched off, the staff leave the manager\'s players alone', () => {
    const s = firstRound();
    const p = pick(s);
    s.delegation.training = false;
    s.people[p.id].focus = 'K';
    delete s.people[p.id].planOwn;
    seasonPlans(s, s.day);
    expect(s.people[p.id].focus).toBe('K');
    expect(s.people[p.id].retrain).toBeUndefined();
  });

  test('a manager choice made in one season survives a full season rollover', () => {
    let s = createCareer(2);
    const p = s.people[members(s, s.userClub, 'senior').find((x) => x.role !== 'GK')!.id];
    s = dispatch(s, { type: 'focus', personId: p.id, focus: 'A' }).state;
    for (let i = 0; i < 14; i++) s = playMatch(s);
    const q = s.people[p.id];
    expect(q.clubId).toBe(s.userClub);
    s = dispatch(s, { type: 'endSeason', letContractsLapse: true }).state;
    expect(s.season).toBe(1);
    expect(s.people[p.id].focus).toBe('A');
    expect(s.people[p.id].planOwn).toBe(true);
  });
});

describe('saves', () => {
  function planEdited(): GameState {
    const s = firstRound();
    const [a, b, c] = outfield(s);
    s.people[a.id].focus = 'D'; s.people[a.id].planOwn = true;
    s.people[b.id].retrain = { role: 'AM', done: 0.4, from: 21 }; s.people[b.id].planOwn = true;
    s.people[c.id].growthLog = [[0, 500, 520]];
    return s;
  }
  const plansOf = (s: GameState) => Object.values(s.people).map((p) => ({ id: p.id, focus: p.focus, planOwn: p.planOwn, retrain: p.retrain, growthLog: p.growthLog }));

  test('plans survive a save and load round-trip unchanged', () => {
    const s = planEdited();
    const text = serialize(s);
    const back = parseSave(text);
    expect(plansOf(back)).toEqual(plansOf(s));
    expect(serialize(back)).toBe(text);
  });

  test('a damaged plan is refused rather than loaded', () => {
    const base = JSON.parse(serialize(planEdited())) as { people: Record<string, Record<string, unknown>> };
    const ids = Object.keys(base.people);
    const withField = (fn: (p: Record<string, unknown>) => void): string => {
      const copy = clone(base);
      const id = ids.find((k) => copy.people[k].planOwn === true)!;
      fn(copy.people[id]);
      return JSON.stringify(copy);
    };
    const cases: [string, (p: Record<string, unknown>) => void][] = [
      ['unknown focus', (p) => { p.focus = 'Z'; }],
      ['missing focus', (p) => { delete p.focus; }],
      ['progress above one', (p) => { p.focus = null; p.retrain = { role: 'AM', done: 1.5, from: 0 }; }],
      ['negative progress', (p) => { p.focus = null; p.retrain = { role: 'AM', done: -0.1, from: 0 }; }],
      ['goalkeeper move', (p) => { p.focus = null; p.retrain = { role: 'GK', done: 0, from: 0 }; }],
      ['unknown move role', (p) => { p.focus = null; p.retrain = { role: 'XX', done: 0, from: 0 }; }],
      ['false manager flag', (p) => { p.planOwn = false; }],
      ['short progress log row', (p) => { p.focus = null; p.growthLog = [[0, 500]]; }],
      ['non-numeric progress log', (p) => { p.focus = null; p.growthLog = [[0, 'x', 500]]; }],
    ];
    for (const [why, fn] of cases) {
      expect(() => parseSave(withField(fn)), why).toThrow(SaveError);
    }
  });

  test('a schema-8 career with a chosen focus loads and keeps it as the manager\'s choice', () => {
    const s = firstRound();
    const p = pick(s);
    const old = JSON.parse(serialize(s)) as Record<string, unknown> & { people: Record<string, Record<string, unknown>> };
    old.schema = 8; old.rules = 4;
    old.people[p.id].focus = 'A';
    delete old.people[p.id].planOwn;
    const back = parseSave(JSON.stringify(old));
    expect(back.people[p.id].focus).toBe('A');
    expect(back.people[p.id].planOwn).toBe(true);
  });
});

describe('constants used here', () => {
  test('retraining constants are the documented ones', () => {
    expect(RETRAIN).toEqual({ share: 0.25, penalty: 1, near: 14, far: 28, maxSecondary: 2 });
    expect(FAMILY_SKILLS.K).toHaveLength(6);
  });
});
