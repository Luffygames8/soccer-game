// Phase 2C-2 dynamic development (rules 6): spell draws and odds, age limits, the ceiling under fast growth,
// growth rate, injury setbacks, breakthrough notices, the quiet-season note and save checks.
// Fast and deterministic: every career is seed 1 and every case starts from one template player.
import { describe, expect, test } from 'vitest';
import { createCareer, playMatch } from './helpers';
import { applyGrowth, developRound } from '../src/sim/develop';
import { ambitionOf, quietSeasons, setback, spellOdds, startSpell } from '../src/sim/spells';
import { fullName, ovr, roleScore } from '../src/sim/ratings';
import { parseSave, serialize, SaveError } from '../src/sim/save';
import { FAMILY_SKILLS, ROUND_DAYS, SPELL, YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const NO_BOOST = () => ({});
const clone = <T,>(x: T): T => structuredClone(x);
/** Day 21 of a season is round 0; day 189 is round 7. */
const DAY0 = ROUND_DAYS[0];
const DAY7 = ROUND_DAYS[7];
const SPELL_ROUNDS = [0, 7];
/** The pace and strength families, the only skills a setback touches. */
const PACE_STRENGTH = [...FAMILY_SKILLS.M, ...FAMILY_SKILLS.P];

function career(): GameState {
  const s = createCareer(1);
  s.rules = 6;
  return s;
}

/** The first outfield senior player of the manager's club, in insertion order so every run picks the same one. */
function userOutfield(s: GameState): Person {
  return Object.values(s.people).find((p) => p.clubId === s.userClub && p.squad === 'senior' && p.role !== 'GK')!;
}

/** A copy of `t` under its own id, `years` old on season day 21. A keeper's years are taken off this age. */
function copy(t: Person, i: number, years: number, patch: Partial<Person> = {}): Person {
  return { ...clone(t), id: `t${i}`, born: DAY0 - years * YEAR - 100, ...patch };
}

/** Draw (or not) at `day` of the current season for `p`, and return the kind drawn: 1, -1 or 0 for none. */
function drawAt(s: GameState, p: Person, day: number, q = 0.5): number {
  s.day = day;
  startSpell(s, p, q);
  return p.spell?.k ?? 0;
}

const nondecreasing = (xs: number[]): boolean => xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-12);
const nonincreasing = (xs: number[]): boolean => xs.every((x, i) => i === 0 || x <= xs[i - 1] + 1e-12);

describe('spell draws', () => {
  test('a spell is drawn only on day 21 and day 189 of a season', () => {
    const s = career();
    const t = userOutfield(s);
    s.season = 0;
    const drawn = new Map<number, number>();
    for (const day of ROUND_DAYS) {
      let n = 0;
      for (let i = 0; i < 300; i++) if (drawAt(s, copy(t, i, 22), day) !== 0) n++;
      drawn.set(day, n);
    }
    ROUND_DAYS.forEach((day, r) => {
      if (!SPELL_ROUNDS.includes(r)) expect(drawn.get(day), `round ${r} (day ${day})`).toBe(0);
    });
    expect(drawn.get(DAY0)!).toBeGreaterThan(0);
    expect(drawn.get(DAY7)!).toBeGreaterThan(0);
  });

  test('off-round days draw nothing in any season, and the round days do in season 2', () => {
    const s = career();
    const t = userOutfield(s);
    for (const season of [0, 2]) {
      s.season = season;
      for (const offset of [0, 1, 20, 22, 45, 188, 190, 363]) {
        for (let i = 0; i < 200; i++) {
          expect(drawAt(s, copy(t, i, 22), season * YEAR + offset), `season ${season} offset ${offset}`).toBe(0);
        }
      }
    }
    s.season = 2;
    let round7 = 0;
    for (let i = 0; i < 300; i++) if (drawAt(s, copy(t, i, 22), 2 * YEAR + DAY7) !== 0) round7++;
    expect(round7).toBeGreaterThan(0);
  });

  test('later minutes, form and frustration cannot reroll a drawn spell', () => {
    const s = career();
    const t = userOutfield(s);
    s.season = 0;
    let drawnCount = 0;
    for (let i = 0; i < 400; i++) {
      const p = copy(t, i, 22);
      if (!drawAt(s, p, DAY0, 0.5)) continue;
      drawnCount++;
      const first = JSON.stringify(p.spell);
      // Later changes that would raise or lower the odds: more minutes, opposite frustration and professionalism.
      p.frustration = 100 - p.frustration;
      p.traits = { ...p.traits, professionalism: 100 - p.traits.professionalism };
      p.recent.minutes = [90, 90, 90, 90];
      for (const r of [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]) drawAt(s, p, ROUND_DAYS[r], r % 2 ? 1 : 0);
      expect(JSON.stringify(p.spell), `player ${i}`).toBe(first);
    }
    expect(drawnCount).toBeGreaterThan(20);
  });

  test('across a season of league rounds, spells move only at rounds 0 and 7', () => {
    let s = career();
    const snap = (st: GameState) => Object.fromEntries(Object.values(st.people).map((p) => [p.id, JSON.stringify(p.spell ?? null)]));
    let moved = 0;
    for (let r = 0; r < 14; r++) {
      const before = snap(s);
      s = playMatch(s);
      const round = ROUND_DAYS.indexOf(s.day - s.season * YEAR);
      const after = snap(s);
      const changed = Object.keys(after).filter((id) => after[id] !== before[id]);
      if (SPELL_ROUNDS.includes(round)) moved += changed.length;
      else expect(changed, `after the match on day ${s.day} (round ${round})`).toEqual([]);
    }
    expect(moved).toBeGreaterThan(0);
  });

  test('under rules 5 a league round draws no spell at all', () => {
    const s = career();
    s.rules = 5;
    s.season = 0;
    developRound(s, NO_BOOST, {});
    expect(Object.values(s.people).filter((p) => p.spell)).toEqual([]);
  });
});

describe('odds and ambition', () => {
  test('ambitionOf is fixed for each player, lies in 10 to 90, and varies across players', () => {
    const values: number[] = [];
    for (const seed of [1, 2, 3]) {
      for (let i = 0; i < 200; i++) {
        const v = ambitionOf(seed, `p${i}`);
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(10);
        expect(v).toBeLessThanOrEqual(90);
        values.push(v);
      }
    }
    for (const seed of [1, 2, 3]) {
      for (let i = 199; i >= 0; i--) expect(ambitionOf(seed, `p${i}`)).toBe(values[(seed - 1) * 200 + i]);
    }
    expect(new Set(values).size).toBeGreaterThan(40);
  });

  test('spellOdds stays inside its clamps for every combination on a grid', () => {
    for (let qi = 0; qi <= 10; qi++) {
      for (let prof = 0; prof <= 100; prof += 20) {
        for (let amb = 10; amb <= 90; amb += 20) {
          for (let frus = 0; frus <= 100; frus += 20) {
            const o = spellOdds(qi / 10, prof, amb, frus);
            expect(o.up).toBeGreaterThanOrEqual(0.02);
            expect(o.up).toBeLessThanOrEqual(0.16);
            expect(o.down).toBeGreaterThanOrEqual(0.03);
            expect(o.down).toBeLessThanOrEqual(0.22);
          }
        }
      }
    }
  });

  test('spellOdds reaches both clamps at the extremes', () => {
    expect(spellOdds(0, 0, 10, 100)).toEqual({ up: 0.02, down: 0.22 });
    expect(spellOdds(1, 100, 90, 0)).toEqual({ up: 0.16, down: 0.03 });
  });

  test('spellOdds moves the right way in q, professionalism, ambition and frustration', () => {
    const steps = (f: (x: number) => { up: number; down: number }, xs: number[]) => xs.map((x) => f(x));
    const qs = Array.from({ length: 11 }, (_, i) => i / 10);
    const prof = Array.from({ length: 11 }, (_, i) => i * 10);
    const amb = Array.from({ length: 9 }, (_, i) => 10 + i * 10);
    const frus = Array.from({ length: 11 }, (_, i) => i * 10);
    for (const [pr, am, fr] of [[0, 10, 0], [50, 50, 50], [100, 90, 100], [30, 70, 20]]) {
      const byQ = steps((q) => spellOdds(q, pr, am, fr), qs);
      expect(nondecreasing(byQ.map((o) => o.up))).toBe(true);
      expect(nonincreasing(byQ.map((o) => o.down))).toBe(true);
    }
    for (const [q, am, fr] of [[0, 10, 0], [0.5, 50, 50], [1, 90, 100]]) {
      const byProf = steps((pr) => spellOdds(q, pr, am, fr), prof);
      expect(nondecreasing(byProf.map((o) => o.up))).toBe(true);
      expect(nonincreasing(byProf.map((o) => o.down))).toBe(true);
    }
    for (const [q, pr, fr] of [[0, 0, 0], [0.5, 50, 50], [1, 100, 100]]) {
      const byAmb = steps((am) => spellOdds(q, pr, am, fr), amb);
      expect(nondecreasing(byAmb.map((o) => o.up))).toBe(true);
    }
    for (const [q, pr, am] of [[0, 0, 10], [0.5, 50, 50], [1, 100, 90]]) {
      const byFrus = steps((fr) => spellOdds(q, pr, am, fr), frus);
      expect(nondecreasing(byFrus.map((o) => o.down))).toBe(true);
    }
    // Sensitivity is real, not only flat clamps.
    expect(spellOdds(0.2, 50, 50, 50).up).toBeLessThan(spellOdds(0.8, 50, 50, 50).up);
    expect(spellOdds(0.5, 50, 50, 10).down).toBeLessThan(spellOdds(0.5, 50, 50, 90).down);
  });
});

describe('age limits', () => {
  test('no breakthrough above 24, and no spell at all above 27, for outfield players', () => {
    const s = career();
    const t = userOutfield(s);
    const counts = (years: number) => {
      const c = { up: 0, down: 0 };
      for (let i = 0; i < 400; i++) {
        const k = drawAt(s, copy(t, i, years), DAY0);
        if (k === 1) c.up++;
        if (k === -1) c.down++;
      }
      return c;
    };
    for (const years of [22, 23, 24]) expect(counts(years).up, `age ${years}`).toBeGreaterThan(0);
    for (const years of [25, 26, 27]) {
      expect(counts(years).up, `age ${years}`).toBe(0);
      expect(counts(years).down, `age ${years} stalls`).toBeGreaterThan(0);
    }
    for (const years of [28, 29, 30]) expect(counts(years), `age ${years}`).toEqual({ up: 0, down: 0 });
  });

  test('a goalkeeper is read two years younger than his age', () => {
    const s = career();
    s.season = 0;
    const t = userOutfield(s);
    for (let years = 20; years <= 30; years++) {
      for (let i = 0; i < 300; i++) {
        const keeper = copy(t, i, years, { role: 'GK' });
        const outfield = copy(t, i, years - 2);
        expect(drawAt(s, keeper, DAY0), `keeper ${years}, player ${i}`).toBe(drawAt(s, outfield, DAY0));
      }
    }
    // A keeper of 26 can break through; one of 27 cannot; one of 30 has no spell.
    let keeper26Up = 0, keeper27Up = 0, keeper30Any = 0;
    for (let i = 0; i < 400; i++) {
      if (drawAt(s, copy(t, i, 26, { role: 'GK' }), DAY0) === 1) keeper26Up++;
      if (drawAt(s, copy(t, i, 27, { role: 'GK' }), DAY0) === 1) keeper27Up++;
      if (drawAt(s, copy(t, i, 30, { role: 'GK' }), DAY0) !== 0) keeper30Any++;
    }
    expect(keeper26Up).toBeGreaterThan(0);
    expect(keeper27Up).toBe(0);
    expect(keeper30Any).toBe(0);
  });
});

describe('ceiling under fast growth', () => {
  test('a player never passes the ceiling under 2.2x growth for 20 seasons of rounds', () => {
    const p = clone(userOutfield(career()));
    p.ceiling = Math.ceil(roleScore(p.skills, p.role)) + 3;
    for (let i = 0; i < 14 * 20; i++) {
      applyGrowth(p, 2 * SPELL.fast);
      expect(roleScore(p.skills, p.role)).toBeLessThanOrEqual(p.ceiling + 1e-3);
    }
    // The ceiling is actually reached, so the check is not passing on slow growth.
    expect(roleScore(p.skills, p.role)).toBeGreaterThan(p.ceiling - 0.05);
  });

  test('the ceiling holds for every player across a league season of forced fast growth', () => {
    let s = career();
    for (const p of Object.values(s.people)) p.ceiling = Math.min(100,Math.ceil(roleScore(p.skills, p.role)) + 3);
    for (const p of Object.values(s.people)) {
      if (p.clubId === s.userClub && p.squad === 'senior' && p.role !== 'GK') p.spell = { k: 1, season: 0, half: 0, start: Math.round(ovr(p) * 10) };
    }
    const mine = userOutfield(s);
    const before = ovr(mine);
    for (let r = 0; r < 14; r++) {
      s = playMatch(s);
      for (const p of Object.values(s.people)) {
        if (p.squad === 'retired' || p.squad === 'departed') continue;
        expect(roleScore(p.skills, p.role), `${p.id} after round ${r}`).toBeLessThanOrEqual(p.ceiling + 1e-3);
      }
    }
    expect(ovr(s.people[mine.id])).toBeGreaterThan(before);
  });
});

describe('growth rate', () => {
  test('a breakthrough speeds a twin up and a stall slows it, with everything else equal', () => {
    const base = career();
    const t = userOutfield(base);
    base.day = ROUND_DAYS[3];
    base.season = 0;
    const growth = (spell: Person['spell'] | undefined) => {
      const s = clone(base);
      const p = s.people[t.id];
      p.ceiling = Math.ceil(ovr(p)) + 20;
      if (spell) p.spell = spell;
      else delete p.spell;
      const before = ovr(p);
      developRound(s, NO_BOOST, {});
      return ovr(p) - before;
    };
    const none = growth(undefined);
    const fast = growth({ k: 1, season: 0, half: 0, start: 0 });
    const slow = growth({ k: -1, season: 0, half: 0, start: 0 });
    expect(none).toBeGreaterThan(0.01);
    expect(fast / none).toBeCloseTo(SPELL.fast, 2);
    expect(slow / none).toBeCloseTo(SPELL.slow, 2);
  });

  test('under rules 5 a spell has no effect on growth', () => {
    const base = career();
    base.rules = 5;
    const t = userOutfield(base);
    base.day = ROUND_DAYS[3];
    const growth = (spell: Person['spell'] | undefined) => {
      const s = clone(base);
      const p = s.people[t.id];
      p.ceiling = Math.ceil(ovr(p)) + 20;
      if (spell) p.spell = spell;
      const before = ovr(p);
      developRound(s, NO_BOOST, {});
      return ovr(p) - before;
    };
    expect(growth({ k: 1, season: 0, half: 0, start: 0 })).toBe(growth(undefined));
  });
});

describe('injury setbacks', () => {
  /** A young player of the club with flat skills, so each change is exact. */
  function flat(s: GameState, resilience = 50, extra: Partial<Person> = {}): Person {
    return copy(userOutfield(s), 1, 24, { skills: Array(30).fill(50), traits: { ...userOutfield(s).traits, resilience }, clubId: s.userClub, ...extra });
  }

  test('only an injury of 45 days or more costs pace and strength', () => {
    const s = career();
    const p = flat(s);
    setback(s, p, 44, PACE_STRENGTH);
    expect(p.skills).toEqual(Array(30).fill(50));
    expect(s.inbox.some((m) => m.id.startsWith('in-setback'))).toBe(false);
    setback(s, p, 45, PACE_STRENGTH);
    p.skills.forEach((v, i) => expect(v, `skill ${i}`).toBeCloseTo(PACE_STRENGTH.includes(i) ? 49 : 50, 6));
  });

  test('a resilient player loses less than a fragile one', () => {
    const tough = career();
    const fragile = career();
    const a = flat(tough, 100);
    const b = flat(fragile, 0);
    setback(tough, a, 60, PACE_STRENGTH);
    setback(fragile, b, 60, PACE_STRENGTH);
    expect(a.skills[PACE_STRENGTH[0]]).toBeCloseTo(49.5, 6);
    expect(b.skills[PACE_STRENGTH[0]]).toBeCloseTo(48.5, 6);
  });

  test('pace and strength never fall below 1, and nothing else is touched', () => {
    const s = career();
    const p = flat(s, 0, { skills: Array.from({ length: 30 }, (_, i) => (i === 16 ? 1.2 : i === 20 ? 1 : 50)) });
    setback(s, p, 60, PACE_STRENGTH);
    expect(p.skills[16]).toBe(1);
    expect(p.skills[20]).toBe(1);
    expect(p.skills[0]).toBe(50);
    expect(p.skills[12]).toBe(50);
  });

  test('the ceiling is unchanged and the player can train the loss back', () => {
    const s = career();
    const p = flat(s, 30);
    p.skills = Array.from({ length: 30 }, (_, i) => 60 + (i % 5));
    p.ceiling = Math.ceil(roleScore(p.skills, p.role)) + 10;
    const ceiling = p.ceiling;
    const before = ovr(p);
    setback(s, p, 60, PACE_STRENGTH);
    const after = ovr(p);
    expect(p.ceiling).toBe(ceiling);
    expect(after).toBeLessThan(before);
    applyGrowth(p, 3);
    expect(ovr(p)).toBeGreaterThan(after);
    expect(roleScore(p.skills, p.role)).toBeLessThanOrEqual(ceiling + 1e-3);
  });

  test('under rules 5 a setback changes nothing and says nothing', () => {
    const s = career();
    s.rules = 5;
    const p = flat(s);
    setback(s, p, 90, PACE_STRENGTH);
    expect(p.skills).toEqual(Array(30).fill(50));
    expect(s.inbox.some((m) => m.id.startsWith('in-setback'))).toBe(false);
  });

  test('a setback is reported to your own club only', () => {
    const s = career();
    const other = Object.keys(s.clubs).find((id) => id !== s.userClub)!;
    setback(s, flat(s), 60, PACE_STRENGTH);
    const mine = s.inbox.filter((m) => m.id.startsWith('in-setback'));
    expect(mine).toHaveLength(1);
    setback(s, flat(s, 50, { clubId: other, id: 't9' }), 60, PACE_STRENGTH);
    expect(s.inbox.filter((m) => m.id.startsWith('in-setback'))).toHaveLength(1);
  });
});

describe('breakthrough notices', () => {
  /** Your own outfield player in the middle of a spell that began today, with his skills raised by `gain`. */
  function spelling(k: 1 | -1, gain: number, clubId?: string): { s: GameState; p: Person } {
    const s = career();
    s.season = 0;
    s.day = DAY0;
    const p = userOutfield(s);
    p.born = DAY0 - 22 * YEAR - 100;
    p.spell = { k, season: 0, half: 0, start: Math.round(ovr(p) * 10) };
    p.skills = p.skills.map((v) => Math.min(99, v + gain));
    if (clubId) p.clubId = clubId;
    return { s, p };
  }
  const breaks = (s: GameState) => s.milestones.filter((m) => m.type === 'breakthrough');

  test('a breakthrough is announced once, only after its spell ends', () => {
    const { s, p } = spelling(1, 3);
    expect(ovr(p) - p.spell!.start / 10).toBeGreaterThanOrEqual(1);
    const spell = clone(p.spell);
    // Mid-spell: nothing is announced, and the spell is untouched.
    drawAt(s, p, ROUND_DAYS[1]);
    expect(breaks(s)).toHaveLength(0);
    expect(p.spell).toEqual(spell);
    // The next half-season begins: the spell ends and the notice goes out.
    drawAt(s, p, DAY7);
    expect(breaks(s)).toHaveLength(1);
    expect(breaks(s)[0]).toMatchObject({ personId: p.id, clubId: s.userClub, type: 'breakthrough' });
    expect(s.inbox.filter((m) => m.id === `in-break-${p.id}-0-0`)).toHaveLength(1);
    // The same spell again, drawn again on the same day: still one notice.
    p.spell = spell;
    drawAt(s, p, DAY7);
    expect(breaks(s)).toHaveLength(1);
    expect(s.inbox.filter((m) => m.id === `in-break-${p.id}-0-0`)).toHaveLength(1);
  });

  test('a spell that shows less than one point of ability is not announced', () => {
    const { s, p } = spelling(1, 0.5);
    expect(ovr(p) - p.spell!.start / 10).toBeLessThan(1);
    drawAt(s, p, DAY7);
    expect(breaks(s)).toHaveLength(0);
  });

  test('a stall is never announced as a breakthrough', () => {
    const { s, p } = spelling(-1, 3);
    drawAt(s, p, DAY7);
    expect(breaks(s)).toHaveLength(0);
  });

  test('a player of another club is never announced', () => {
    const s0 = career();
    const other = Object.keys(s0.clubs).find((id) => id !== s0.userClub)!;
    const { s, p } = spelling(1, 3, other);
    drawAt(s, p, DAY7);
    expect(breaks(s)).toHaveLength(0);
    expect(s.inbox.some((m) => m.id.startsWith('in-break'))).toBe(false);
  });
});

describe('quiet-season note', () => {
  /** Your youngest outfield player, aged 19, with a season's growth of `gain` points (ability x10 in the log). */
  function youth(gain: number, patch: Partial<Person> = {}): GameState {
    const s = career();
    s.season = 0;
    s.day = 363;
    const p = userOutfield(s);
    p.born = s.day - 19 * YEAR - 100;
    p.growthLog = [[0, 500, 500 + gain * 10]];
    Object.assign(p, patch);
    return s;
  }
  const notes = (s: GameState) => s.inbox.filter((m) => m.id === 'in-quiet-0');

  test('two players who differ only in ceiling, curve and traits get the same note', () => {
    const a = youth(0.5);
    const b = youth(0.5, {
      ceiling: 40,
      curve: 'early',
      traits: { professionalism: 0, impulsiveness: 0, outspokenness: 0, media: 0, empathy: 0, resilience: 0 },
    });
    quietSeasons(a);
    quietSeasons(b);
    expect(notes(a)).toHaveLength(1);
    expect(notes(b)).toEqual(notes(a));
    expect(notes(a)[0].body).toContain('not much to show this season.');
    expect(notes(a)[0].body).toContain(fullName(userOutfield(a)));
  });

  test('the note depends on visible gain alone: under one point it appears, at one point it does not', () => {
    const under = youth(0.9);
    const atOne = youth(1);
    quietSeasons(under);
    quietSeasons(atOne);
    expect(notes(under)).toHaveLength(1);
    expect(notes(atOne)).toHaveLength(0);
  });

  test('under rules 5 there is no quiet-season note', () => {
    const s = youth(0.5);
    s.rules = 5;
    quietSeasons(s);
    expect(notes(s)).toHaveLength(0);
  });
});

describe('saves and replay', () => {
  test('a save taken before the round-7 draw reloads to identical later results', () => {
    let a = career();
    for (let r = 0; r < 7; r++) a = playMatch(a);
    let b = parseSave(serialize(a));
    a = playMatch(a);
    b = playMatch(b);
    expect(Object.values(a.people).some((p) => p.spell?.half === 1), 'a round-7 spell was drawn').toBe(true);
    expect(serialize(b)).toBe(serialize(a));
  });

  test('a save taken after the round-7 draw keeps each spell and replays the same', () => {
    let a = career();
    for (let r = 0; r < 8; r++) a = playMatch(a);
    const spells = (s: GameState) => Object.fromEntries(Object.values(s.people).map((p) => [p.id, JSON.stringify(p.spell ?? null)]));
    let b = parseSave(serialize(a));
    expect(spells(b)).toEqual(spells(a));
    a = playMatch(a);
    b = playMatch(b);
    expect(serialize(b)).toBe(serialize(a));
  });

  test('the same seed replays to the same career, spells and growth', () => {
    let a = career();
    let b = career();
    for (let r = 0; r < 8; r++) {
      a = playMatch(a);
      b = playMatch(b);
    }
    expect(serialize(b)).toBe(serialize(a));
  });

  test('a save with a damaged spell is refused', () => {
    const s = career();
    const p = userOutfield(s);
    p.spell = { k: 1, season: 0, half: 0, start: 500 };
    expect(parseSave(serialize(s)).people[p.id].spell).toEqual({ k: 1, season: 0, half: 0, start: 500 });
    const refusal = (x: unknown): unknown => {
      s.people[p.id].spell = x as Person['spell'];
      try {
        parseSave(serialize(s));
        return null;
      } catch (e) {
        return e;
      }
    };
    const damaged: unknown[] = [
      { k: 2, season: 0, half: 0, start: 500 },
      { k: 0, season: 0, half: 0, start: 500 },
      { k: '1', season: 0, half: 0, start: 500 },
      { k: 1, season: 0, half: 2, start: 500 },
      { k: 1, season: '0', half: 0, start: 500 },
      { k: 1, season: 0, half: 0, start: NaN },
      { k: -1, season: 0, half: 1, start: Infinity },
      { k: 1, season: 0, half: 0 },
      'breakthrough',
      [1],
      null,
    ];
    for (const x of damaged) {
      const e = refusal(x);
      expect(e, JSON.stringify(x)).toBeInstanceOf(SaveError);
      expect((e as Error).message, JSON.stringify(x)).toMatch(/development/);
    }
  });
});
