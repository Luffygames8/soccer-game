// Individual academy coaching (rules 3): two places, earned growth only, capped, never a higher ceiling.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason } from './helpers';
import { aiCoachingError, candidates, coached, headroom, placesOf } from '../src/sim/coaching';
import { youthCoaching } from '../src/sim/projects';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { ovr } from '../src/sim/ratings';
import { COACHING, RULES_VERSION } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const built = (seed = 1): GameState => must(createCareer(seed), { type: 'project', kind: 'coaching' });
const mine = (s: GameState) => placesOf(s, s.userClub);

test('staff fill two visible places, and the manager can change them before training', () => {
  const s = built();
  expect(mine(s).map((x) => x.personId)).toEqual(candidates(s, s.userClub).slice(0, 2).map((p) => p.id));
  const other = candidates(s, s.userClub).slice(2, 3).map((p) => p.id);
  const chosen = must(s, { type: 'coach', personIds: other });
  expect(mine(chosen).map((x) => x.personId)).toEqual(other);
  expect(chosen.delegation.coaching).toBe(false);
  expect(mine(must(chosen, { type: 'delegate', key: 'coaching', value: true }))).toEqual(mine(s));
});

test('places are only for two of your own academy players', () => {
  const s = built();
  const ids = candidates(s, s.userClub).map((p) => p.id);
  expect(dispatch(s, { type: 'coach', personIds: ids.slice(0, 3) }).error).toBeTruthy();
  expect(dispatch(s, { type: 'coach', personIds: [members(s, s.userClub, 'senior')[0].id] }).error).toBeTruthy();
  expect(dispatch(createCareer(1), { type: 'coach', personIds: ids.slice(0, 1) }).error).toBe('No individual coaching places yet');
});

test('training locks a place for the season, adds a little earned growth and no ceiling', () => {
  const plain = createCareer(1);
  const s = built(), [first] = mine(s);
  const [a, b] = [playMatch(plain), playMatch(s)];
  const trained = b.people[first.personId];
  expect(mine(b).every((x) => x.started)).toBe(true);
  expect(trained.ceiling).toBe(a.people[first.personId].ceiling);
  const earned = ovr(a.people[first.personId]) - ovr(plain.people[first.personId]);
  expect(coached(b, first.personId)).toBeCloseTo(earned * COACHING.bonus, 3);
  expect(ovr(trained) - ovr(a.people[first.personId])).toBeCloseTo(coached(b, first.personId), 3);
  expect(dispatch(b, { type: 'coach', personIds: candidates(b, b.userClub).slice(2, 4).map((p) => p.id) }).error).toBe('A place is fixed once training begins');
  for (const p of members(b, b.userClub, 'senior')) expect(p.skills).toEqual(a.people[p.id].skills);
});

test('a player with no room to grow still takes the place, so the lock gives nothing away', () => {
  const s = built(), [first] = mine(s);
  s.people[first.personId].ceiling = Math.floor(ovr(s.people[first.personId]));
  const b = playMatch(s);
  expect(mine(b).find((x) => x.personId === first.personId)).toMatchObject({ started: true, bonus: 0 });
  expect(() => parseSave(serialize(b))).not.toThrow();
});

test('no more than half a point a season, wherever the player trains', () => {
  let s = built();
  const [first] = mine(s);
  // Half a point already had this season at another club.
  s.projects!.push({ clubId: 'kingsport', kind: 'coaching', season: 0, day: 0 });
  s.coaching!.push({ clubId: 'kingsport', season: 0, personId: first.personId, bonus: COACHING.cap, started: true });
  s = playMatch(s);
  expect(mine(s).find((x) => x.personId === first.personId)!.bonus).toBe(0);
  s = built();
  for (let i = 0; i < 14; i++) s = playMatch(s);
  for (const x of mine(s)) expect(coached(s, x.personId)).toBeLessThanOrEqual(COACHING.cap);
});

test('promoting or releasing a chosen player before training frees the place', () => {
  const s = built(), [first] = mine(s);
  const after = must(s, { type: 'release', personId: first.personId });
  expect(mine(after)).toHaveLength(2);
  expect(mine(after).map((x) => x.personId)).not.toContain(first.personId);
  const promoted = must(s, { type: 'promote', personId: first.personId });
  expect(mine(promoted).map((x) => x.personId)).not.toContain(first.personId);
});

test('a birthday before the first match neither swaps a shown pick nor drops your own', () => {
  for (const manual of [false, true]) {
    let s = built();
    if (manual) s = must(s, { type: 'coach', personIds: mine(s).map((x) => x.personId) });
    const shown = mine(s).map((x) => x.personId);
    // Turns 19 between today and the first round.
    s.people[shown[0]].born = 10 - 19 * 364;
    s = playMatch(s);
    expect(mine(s).map((x) => [x.personId, x.started])).toEqual(shown.map((id) => [id, true]));
  }
});

test('a manager who chooses is reminded at the start of each season', () => {
  let s = built();
  s = must(s, { type: 'coach', personIds: mine(s).map((x) => x.personId) });
  s = fullSeasonEnd(playSeason(s));
  expect(mine(s)).toEqual([]);
  expect(s.inbox.some((x) => x.id === 'in-coach-1')).toBe(true);
});

test('a rules 2 career with the project keeps the old benefit until rollover, then gets places', () => {
  let s = must({ ...createCareer(1), rules: 2, schema: 3 }, { type: 'project', kind: 'coaching' });
  expect(mine(s)).toEqual([]);
  expect(youthCoaching(s, s.userClub, s.day)).toBe(s.clubs[s.userClub].coaching + 5);
  const twin = playMatch({ ...structuredClone(s), rules: 2 });
  s = playMatch(parseSave(serialize(s)));
  expect(serialize({ ...s, schema: 0 })).toBe(serialize({ ...twin, schema: 0 }));
  for (let i = 0; i < 13; i++) s = playMatch(s);
  s = fullSeasonEnd(s);
  expect(s.rules).toBe(RULES_VERSION);
  expect(mine(s)).toHaveLength(2);
  expect(youthCoaching(s, s.userClub, s.day)).toBe(s.clubs[s.userClub].coaching);
});

test('computer clubs build only with prospects, a working academy and money to spare', () => {
  let s = createCareer(1);
  for (let i = 0; i < 6; i++) s = fullSeasonEnd(playSeason(s));
  const theirs = s.projects!.filter((x) => x.clubId !== s.userClub);
  expect(theirs.length).toBeGreaterThan(0);
  expect(theirs.every((x) => x.kind === 'coaching')).toBe(true);
  for (const x of s.coaching!) expect(placesOf(s, x.clubId, x.season).length).toBeLessThanOrEqual(COACHING.places);
  const fresh = createCareer(1);
  const poor = fresh.fixtureClubs[1];
  for (const p of members(fresh, poor, 'academy')) p.ceiling = Math.round(ovr(p));
  expect(candidates(fresh, poor).filter((p) => headroom(fresh, p) >= COACHING.worthwhile).length).toBeLessThan(2);
  expect(aiCoachingError(fresh, poor)).toBe('Too few prospects worth it');
  // Six full seasons: longer than the default limit on a busy machine.
}, 30_000);

test('damaged coaching records are refused', () => {
  const good = built();
  const [a] = mine(good);
  for (const coaching of [
    [{ ...a, bonus: -1 }], [{ ...a, bonus: 0.6 }], [a, a], [{ ...a, season: 3 }], [{ ...a, clubId: 'kingsport' }],
    [a, { ...a, personId: 'p21' }, { ...a, personId: 'p22' }], [{ ...a, started: 1 }],
  ]) expect(() => parseSave(JSON.stringify({ ...good, coaching })), JSON.stringify(coaching)).toThrow(SaveError);
});
