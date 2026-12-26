// Individual academy coaching (rules 3): two places, earned growth only, capped, never a higher ceiling.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { aiCoachingError, candidates, coached, firstTraining, headroom, placesOf } from '../src/sim/coaching';
import { youthCoaching } from '../src/sim/projects';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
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
  s.coaching!.push({ clubId: 'kingsport', season: 0, personId: first.personId, bonus: COACHING.cap, started: true, from: 0 });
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

/** Seed 1: a scout out repeatedly, waiting for each report, until the calendar stands on the first match day. */
function waitForFirstMatch(s: GameState): GameState {
  while (s.day < 21) {
    const out = dispatch(s, { type: 'scout', scoutId: s.scouts[0].id, personId: null, region: 'Iberia' });
    s = must(settle(out.error ? s : out.state), { type: 'advance' });
  }
  return s;
}
const unnamed = () => must(built(), { type: 'coach', personIds: [] });
const place = (s: GameState, id: string) => mine(s).find((x) => x.personId === id)!;

test('a player named on match day earns nothing for the weeks before', () => {
  const early = playMatch(must(unnamed(), { type: 'coach', personIds: ['p28'] }));
  expect(coached(early, 'p28')).toBeGreaterThan(0);
  const waiting = waitForFirstMatch(unnamed());
  expect(waiting.day).toBe(21);
  const late = playMatch(must(waiting, { type: 'coach', personIds: ['p28'] }));
  expect(place(late, 'p28')).toMatchObject({ bonus: 0, started: false, from: 21 });
  expect(firstTraining(waiting, { ...place(late, 'p28'), started: false })).toBe(45);
  const next = playMatch(parseSave(serialize(late)));
  expect(place(next, 'p28').started).toBe(true);
  expect(coached(next, 'p28')).toBeGreaterThan(0);
});

test('changing one pick leaves the other as it was', () => {
  const s = waitForFirstMatch(built());
  const [keep, drop] = mine(s).map((x) => x.personId);
  const other = candidates(s, s.userClub).map((p) => p.id).find((id) => id !== keep && id !== drop)!;
  const changed = must(s, { type: 'coach', personIds: [keep, other] });
  expect([place(changed, keep).from, place(changed, other).from]).toEqual([0, 21]);
  expect(mine(must(s, { type: 'coach', personIds: [other, keep] })).map((x) => x.personId)).toEqual([other, keep]);
  const played = playMatch(changed);
  expect([place(played, keep).started, place(played, other).started]).toEqual([true, false]);
  // Handing it back to the staff keeps the start of anyone they would have picked anyway.
  const back = must(changed, { type: 'delegate', key: 'coaching', value: true });
  expect(place(back, keep).from).toBe(0);
  expect(place(back, drop).from).toBe(21);
});

test('an injured pick does not lock, and a late arrival counts from the next period', () => {
  const s = built(), [first] = mine(s);
  s.people[first.personId].injuredUntil = 60;
  expect(firstTraining(s, first)).toBe(69);
  const hurt = structuredClone(s);
  hurt.people[first.personId].injuredUntil = 400;
  expect(firstTraining(hurt, first)).toBeNull();
  const b = playMatch(s);
  expect(place(b, first.personId)).toMatchObject({ started: false, bonus: 0 });
  // Fit again in the third period.
  const later = playMatch(playMatch(b));
  expect(place(later, first.personId).started).toBe(true);
  const joined = playMatch(built());
  const late = structuredClone(Object.values(joined.people).find((p) => p.squad === 'pool' && age(p, 0) <= 17)!);
  const signed = must(joined, { type: 'coach', personIds: mine(joined).map((x) => x.personId) });
  Object.assign(signed.people[late.id], { squad: 'academy', clubId: signed.userClub });
  signed.coaching!.push({ clubId: signed.userClub, season: 0, personId: late.id, bonus: 0, started: false, from: signed.day + 3 });
  signed.coaching = signed.coaching!.filter((x) => x.clubId !== signed.userClub || x.personId === late.id);
  signed.day += 3;
  expect(place(playMatch(signed), late.id)).toMatchObject({ started: false });
});

test('a schema 4 career keeps locked places and gets no retroactive credit', () => {
  const played = playMatch(built());
  const [locked, open] = mine(played).map((x) => x.personId);
  const old = JSON.parse(serialize(waitForFirstMatch(built())));
  old.schema = 4;
  old.coaching.forEach((x: any) => delete x.from);
  const migrated = parseSave(JSON.stringify(old));
  expect(mine(migrated).map((x) => x.from)).toEqual([21, 21]);
  expect(mine(playMatch(migrated)).every((x) => !x.started)).toBe(true);
  const running = JSON.parse(serialize(played));
  running.schema = 4;
  running.coaching.forEach((x: any) => delete x.from);
  const kept = parseSave(JSON.stringify(running));
  expect([place(kept, locked), place(kept, open)].map((x) => [x.started, x.from])).toEqual([[true, 0], [true, 0]]);
  expect(coached(playMatch(kept), locked)).toBeGreaterThan(coached(kept, locked));
});
