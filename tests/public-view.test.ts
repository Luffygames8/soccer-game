// The public side of "Your view and theirs": built only from what the manager can see for themselves.
import { expect, test } from 'vitest';
import { createCareer, fullSeason, must, playMatch, settle } from './helpers';
import { judge } from '../src/sim/evidence';
import { ovr } from '../src/sim/ratings';
import { advanceTo } from '../src/sim/season';
import { marketView } from '../src/ui/view';
import type { GameState, Person } from '../src/sim/types';

const base = playMatch(playMatch(fullSeason(createCareer(2))));
const minutes = (p: Person) => p.seasons.reduce((t, l) => t + l.minutes, 0);
const rivals = Object.values(base.people).filter((p) => p.squad === 'senior' && p.clubId !== base.userClub && minutes(p) > 900);
/** The report is then held where the reviewer held it. */
const visited = (p: Person): GameState => {
  const s = structuredClone(must(settle(base), { type: 'scout', scoutId: base.scouts[0].id, personId: p.id, region: null }));
  advanceTo(s, s.assignments[0].due);
  s.dossiers[p.id].estimate = { ...s.dossiers[p.id].estimate!, current: 67, low: 62, high: 72 };
  return s;
};
const mark = (p: Person, m: number) => { for (const l of p.seasons) l.ratingSum = l.apps * m; };

test('no match mark moves the range, the price or the verdict', () => {
  for (const p of [rivals[0], rivals[20], rivals[45]]) {
    const s = visited(p), q = s.people[p.id], club = s.fixtureClubs.find((c) => c !== s.userClub && c !== q.clubId)!;
    const views = [], clubs = [];
    for (const m of [6, 7, 9.5]) {
      mark(q, m);
      views.push(marketView(s, q)); clubs.push(judge(s, club, q).level);
    }
    expect(views[0]).not.toBeNull();
    expect(views[0]!.price).not.toBeNull();
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
    // Computer clubs keep their own judgement, which does weigh them.
    expect(clubs[1]).toBeGreaterThan(clubs[0]);
    // Nor do anyone else's marks, which would set the scale his were read against.
    for (const x of Object.values(s.people)) if (x.id !== q.id) mark(x, 5);
    for (const f of s.fixtures) for (const x of f.result?.players ?? []) x.rating = 5;
    expect(marketView(s, q)).toEqual(views[0]);
  }
});

test('no hidden figure moves it, and visible football does', () => {
  const s = visited(rivals[5]), q = s.people[rivals[5].id], before = marketView(s, q)!;
  for (const x of Object.values(s.people)) {
    x.skills = x.skills.map(() => 40); x.ceiling = 99; x.trust = 1; x.frustration = 99;
    for (const k of Object.keys(x.traits) as (keyof typeof x.traits)[]) x.traits[k] = 3;
  }
  expect(ovr(q)).toBeCloseTo(40, 0);
  expect(marketView(s, q)).toEqual(before);
  expect(before.seen).toEqual({ apps: q.seasons.reduce((t, l) => t + l.apps, 0), minutes: minutes(q), club: expect.any(String) });
  // Less football seen: a lower and a wider range.
  for (const l of q.seasons) { l.minutes = Math.round(l.minutes / 8); l.apps = Math.ceil(l.apps / 8); }
  const thin = marketView(s, q)!;
  expect(thin.low).toBeLessThan(before.low);
  expect(thin.high - thin.low).toBeGreaterThan(before.high - before.low);
});
