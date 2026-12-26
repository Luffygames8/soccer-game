import { expect, test } from 'vitest';
import { createCareer, fullSeason, must } from './helpers';
import { marketMultiplier, matchStories, outburstRisk, decide } from '../src/sim/media';
import { valuation } from '../src/sim/market';
import { members } from '../src/sim/squad';
import { percentile, rank, shortlist, tally, type Performance } from '../src/sim/awards';
import { ovr } from '../src/sim/ratings';
import type { Candidate, Fixture, GameState, PlayerMatch } from '../src/sim/types';
import type { Electorate } from '../src/sim/rules';

const shares = (s: number[], c: number[], i: number[]): Record<Electorate, Record<string, number>> => {
  const groups: Electorate[] = ['fans', 'press', 'captains', 'coaches', 'players'];
  return Object.fromEntries(groups.map((g, n) => [g, { silva: s[n], costa: c[n], ito: i[n] }])) as unknown as Record<Electorate, Record<string, number>>;
};

test('vote fixture: 37.65 / 36.90 / 25.45, and swapping fans flips the winner', () => {
  const ids = ['silva', 'costa', 'ito'];
  const a = tally(ids, shares([50, 33, 32, 30, 34], [26, 42, 41, 43, 40], [24, 25, 27, 27, 26]));
  expect(a.totals.silva).toBeCloseTo(37.65, 10);
  expect(a.totals.costa).toBeCloseTo(36.9, 10);
  expect(a.totals.ito).toBeCloseTo(25.45, 10);
  const b = tally(ids, shares([26, 33, 32, 30, 34], [50, 42, 41, 43, 40], [24, 25, 27, 27, 26]));
  expect(b.totals.costa).toBeGreaterThan(b.totals.silva);
});

test('empty electorates renormalise; no support is never a division error', () => {
  const t = tally(['a', 'b'], { fans: { a: 5 }, press: {}, captains: {}, coaches: {}, players: {} });
  expect(t.totals).toEqual({ a: 100, b: 0 });
  expect(tally(['a'], { fans: {}, press: {}, captains: {}, coaches: {}, players: {} })).toMatchObject({ valid: false, totals: { a: 0 } });
  expect(percentile(3, [1, 3, 3, 9])).toBe(50);
});

test('exact ties fall to merit, then share the award', () => {
  const c = (personId: string, merit: number) => ({ personId, total: 50, merit, p: 1, d: 1 }) as Candidate;
  expect(rank([c('a', 60), c('b', 70)]).winners).toEqual(['b']);
  expect(rank([c('a', 60), c('b', 60)]).winners).toEqual(['a', 'b']);
});

test('a celebrity below the merit line or short of minutes cannot be listed', () => {
  const x = (personId: string, merit: number, minutes = 900, clubId = 'a'): Performance => ({ personId, merit, minutes, clubId }) as Performance;
  const list = shortlist([x('famous', 54.9), x('benched', 99, 400), x('one', 80), x('two', 79), x('third-same-club', 78), x('other', 56, 900, 'b')]);
  expect(list.map((l) => l.personId)).toEqual(['one', 'two', 'other']);
});

test('buyer example: £10.4m tolerant against £10m harmony club; equal skill, unequal demand', () => {
  expect(10 * marketMultiplier(80, 40, 0.001)).toBeCloseTo(10.4, 10);
  expect(10 * marketMultiplier(80, 40, 0.003)).toBeCloseTo(10, 10);
  const s = createCareer(2);
  const [a, b] = members(s, s.userClub, 'senior').filter((p) => p.role === 'CB');
  b.skills = [...a.skills]; b.born = a.born;
  b.reach = { home: 90, neutral: 90, foreign: 90 };
  expect(ovr(a)).toBe(ovr(b));
  expect(valuation(s, 'ashford', b).market).toBeGreaterThan(valuation(s, 'ashford', a).market);
});

/** A scripted 2-3 defeat in which one forward scores twice. */
function defeat(s: GameState, id: string, n: number): Fixture {
  const f = s.fixtures.filter((x) => x.home === s.userClub)[n];
  f.day = s.day = 100 + n * 30;
  const m = (personId: string): PlayerMatch => ({ personId, clubId: s.userClub, goals: 2, shots: 4, conceded: 0, minutes: 90, role: 'ST' }) as PlayerMatch;
  const team = (goals: number) => ({ goals, shots: 5, onTarget: 4, xg: 1, possession: 50 });
  f.result = { home: team(2), away: team(3), players: [m(id)], goals: [], stints: [], shots: [], duels: [], notes: [] };
  return f;
}

test('outspoken and measured interviews both happen; effects apply once', () => {
  const seen = new Set<string>();
  for (const loud of [true, false]) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = createCareer(seed);
      const p = members(s, s.userClub, 'senior').find((x) => x.role === 'ST')!;
      const v = loud ? 100 : 0;
      p.traits = { ...p.traits, impulsiveness: v, outspokenness: v, media: 100 - v, professionalism: 100 - v };
      p.frustration = v;
      defeat(s, p.id, 0);
      const before = structuredClone(p);
      matchStories(s, defeat(s, p.id, 1));
      const story = s.stories.find((x) => x.personId === p.id);
      if (!story) continue;
      seen.add(story.type);
      expect(p.skills).toEqual(before.skills);
      const after = JSON.stringify(p);
      matchStories(s, s.fixtures.filter((x) => x.home === s.userClub)[1]);
      expect(JSON.stringify(p)).toBe(after);
      if (story.type === 'outburst') {
        expect(p.standing).toBe(before.standing - 5);
        expect(decide(s, story.id, 'apologise')).toBeNull();
        expect(decide(s, story.id, 'apologise')).toBe('Already settled');
      }
    }
  }
  expect(seen).toEqual(new Set(['outburst', 'team']));
  expect(outburstRisk({ impulsiveness: 0, outspokenness: 0, media: 100, professionalism: 100, empathy: 0, resilience: 0 }, 0)).toBe(0.01);
});

test('a real season publishes a frozen, checked award', () => {
  let s = fullSeason(createCareer(13));
  const award = s.awards.find((a) => a.kind === 'player')!;
  expect(award.candidates.length).toBeGreaterThan(0);
  expect(award.candidates.length).toBeLessThanOrEqual(5);
  expect(award.candidates.reduce((t, c) => t + c.total, 0)).toBeCloseTo(100, 6);
  for (const c of award.candidates) {
    expect(c.minutes).toBeGreaterThanOrEqual(504);
    expect(c.merit).toBeGreaterThanOrEqual(55);
  }
  const frozen = JSON.stringify(award);
  s.people[award.winners[0]].reach = { home: 0, neutral: 0, foreign: 0 };
  s = must(s, { type: 'play' });
  expect(JSON.stringify(s.awards.find((a) => a.id === award.id))).toBe(frozen);
});
