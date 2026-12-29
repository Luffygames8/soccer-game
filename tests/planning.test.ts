import { RULES_VERSION } from '../src/sim/rules';
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { gapPlaces, rebuildSquad, stretched, weeklyWage } from '../src/sim/planning';
import { advanceTo } from '../src/sim/season';
import { releaseError, seniorPlaces } from '../src/sim/market';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import { ovr } from '../src/sim/ratings';
import { coverageGaps } from '../src/sim/generate';
import { parseSave, serialize } from '../src/sim/save';
import { ROLE_LINE, SENIOR_MAX, SENIOR_MIN } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const POOR = 30_000_000;
let played: GameState;
/** Seed 1 after all 14 matches, cloned for each test. */
function season(): GameState {
  if (!played) { played = createCareer(1); while (nextFixture(played)) played = playMatch(played); }
  return structuredClone(played);
}
const ai = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);
const expire = (s: GameState, people: Person[]) => { for (const p of people) p.contract!.until = s.season; };

const rebuild = (s: GameState, club: string, expiring: Person[], bar = 0) => {
  let emergencies = 0;
  rebuildSquad(s, club, expiring, bar, () => { emergencies++; throw new Error('emergency'); });
  return emergencies;
};

let pinned: GameState;
/** The same season played under rules 10, so wages and squads do not move with later recruitment rules. */
function season10(): GameState {
  if (!pinned) { pinned = createCareer(1); pinned.rules = 10; while (nextFixture(pinned)) pinned = playMatch(pinned); }
  return structuredClone(pinned);
}

/** A rolled-over club at the start of a season: who is expiring, and a market holding only the players given. */
function lone(change: (s: GameState, star: Person, club: string) => Person[]) {
  const s = season10(), club = 'ashford';
  s.clubs[club].cash = POOR;
  // Rules 10: these pin what the rebuild does with players it can rate exactly. From rules 11 a computer club
  // judges outsiders from their record (see recruit-rules).
  s.season++; s.day = s.season * 364;
  const squad = members(s, club, 'senior').sort((a, b) => ovr(b) - ovr(a));
  for (const p of squad) p.contract!.until = s.season + 2;
  const star = squad.find((p) => ROLE_LINE[p.role] === 'DEF')!;
  star.contract!.until = s.season - 1;
  const market = change(s, star, club);
  for (const p of Object.values(s.people)) if ((p.squad === 'free' || p.squad === 'pool') && !market.includes(p)) p.squad = 'departed';
  for (const p of members(s, club, 'academy')) p.born = s.day - 16 * 364;
  rebuild(s, club, [star]);
  return { stays: star.clubId === club, signed: market.filter((p) => p.clubId === club).length, s, star };
}
/** A stand-in as good as the star but young, so on half the weekly wage. */
function cheaperTwin(s: GameState, star: Person, fee: number): Person {
  const q = Object.values(s.people).find((p) => p.squad === 'pool')!;
  Object.assign(q, { role: star.role, skills: [...star.skills], born: s.day - 19 * 364, squad: 'free', cost: fee });
  star.born = s.day - 27 * 364;
  return q;
}

test('an affordable player stays unless an equal is signed for less over a year', () => {
  expect(lone(() => [])).toMatchObject({ stays: true, signed: 0 });
  expect(lone((s, star) => [cheaperTwin(s, star, 0)])).toMatchObject({ stays: false, signed: 1 });
  // Cheaper every week, dearer once the fee is counted.
  expect(lone((s, star) => {
    const q = cheaperTwin(s, star, 0);
    q.cost = 52 * weeklyWage(s, star);
    expect(weeklyWage(s, q)).toBeLessThan(weeklyWage(s, star));
    return [q];
  })).toMatchObject({ stays: true, signed: 0 });
});

test('a star the wage bill cannot carry leaves when the squad is legal without them', () => {
  expect(lone((s, star, club) => {
    for (const p of members(s, club, 'senior')) if (p !== star) p.contract!.wage = 600_000;
    return [];
  })).toMatchObject({ stays: false, signed: 0 });
});

test('a line nobody can fill does not cost the club everyone else', () => {
  const s = season(), club = 'ashford';
  s.clubs[club].cash = -100_000_000;
  s.season++; s.day = s.season * 364;
  const squad = members(s, club, 'senior');
  // One keeper for two places, nobody else to be had, and too little income to keep anyone by choice.
  const keepers = squad.filter((p) => p.role === 'GK');
  for (const p of keepers.slice(1)) Object.assign(p, { squad: 'departed', clubId: null });
  const expiring = squad.filter((p) => p.clubId === club && p.role !== 'GK');
  for (const p of expiring) p.contract!.until = s.season - 1;
  for (const p of Object.values(s.people)) if (p.squad === 'free' || p.squad === 'pool') p.squad = 'departed';
  for (const p of members(s, club, 'academy')) p.born = s.day - 16 * 364;
  let asked = 0;
  rebuildSquad(s, club, expiring, 99, () => {
    asked++;
    const spare = keepers[1];
    Object.assign(spare, { squad: 'senior', clubId: club, contract: { wage: 40_000, until: s.season + 1 } });
  });
  expect(asked).toBe(1);
  expect(coverageGaps(members(s, club, 'senior'))).toEqual([]);
  expect(members(s, club, 'senior').length).toBeGreaterThanOrEqual(SENIOR_MIN);
});

test('cover counts nobody who is agreed to leave, so the deal can still go through', () => {
  const s = season(), club = 'ashford';
  s.clubs[club].cash = -100_000_000;
  const squad = members(s, club, 'senior').sort((a, b) => ovr(b) - ovr(a));
  for (const p of squad) p.contract!.until = s.season;
  const sold = squad[0];
  s.bids.push({ id: 'b-test', personId: sold.id, buyer: s.userClub, seller: club, fee: 0, wage: 50_000, day: s.day, status: 'agreed', reason: '', deadline: s.day + 400, countered: false, dossier: { estimate: 50, appeal: 50, standing: 50, market: 50 } });
  const next = fullSeasonEnd(s);
  const after = members(next, club, 'senior').filter((p) => p.id !== sold.id);
  expect(after.length).toBeGreaterThanOrEqual(SENIOR_MIN);
  expect(coverageGaps(after)).toEqual([]);
  if (next.people[sold.id].clubId === club) expect(releaseError(next, next.people[sold.id], 'b-test')).toBeNull();
  advanceTo(next, next.day + 1);
  expect(next.bids.find((b) => b.id === 'b-test')!.status).toBe('completed');
  expect(members(next, club, 'senior').length).toBeGreaterThanOrEqual(SENIOR_MIN);
});

test.each([['every contract', 1], ['half the contracts', 2]])('%s expiring still leaves a legal squad, not rebuilt past the minimum', (_, every) => {
  const s = season();
  for (const c of ai(s)) {
    // Low enough that prize money paid at rollover cannot lift any club back above its reserve.
    s.clubs[c].cash = -100_000_000;
    const squad = members(s, c, 'senior');
    for (const p of squad) p.contract!.until = s.season + 2;
    expire(s, squad.filter((_, i) => i % every === 0));
    expect(stretched(s, c)).toBe(true);
  }
  const before = new Map(ai(s).map((c) => [c, new Set(members(s, c, 'senior').map((p) => p.id))]));
  const next = fullSeasonEnd(structuredClone(s));
  // Through the whole of the next window, not only rollover itself.
  const later = structuredClone(next);
  advanceTo(later, later.season * 364 + 36);
  expect(next.milestones.filter((m) => m.day >= s.day).length).toBeGreaterThan(0);
  for (const c of ai(s)) {
    const squad = members(next, c, 'senior');
    expect(squad.length).toBeGreaterThanOrEqual(SENIOR_MIN);
    expect(coverageGaps(squad)).toEqual([]);
    const released = new Set(next.transfers.filter((t) => t.day >= s.day && t.from === c && !t.to).map((t) => t.personId));
    const back = later.transfers.filter((t) => released.has(t.personId) && t.to === c && t.day > s.day);
    expect(back).toEqual([]);
    // Swaps are one for one: a club is never built up past the minimum or past what it had.
    const graduates = members(s, c, 'academy').filter((p) => squad.some((x) => x.id === p.id)).length;
    expect(squad.length).toBeLessThanOrEqual(Math.max(SENIOR_MIN, before.get(c)!.size + graduates));
  }
  expect(serialize(parseSave(serialize(next)))).toBe(serialize(next));
});

test("the manager's own renewals are never planned away", () => {
  const s = season();
  expire(s, members(s, s.userClub, 'senior'));
  const rich = structuredClone(s), poor = structuredClone(s);
  rich.clubs[rich.userClub].cash = 2_000_000_000;
  poor.clubs[poor.userClub].cash = POOR;
  expect(stretched(poor, poor.userClub)).toBe(false);
  const mine = (x: GameState) => members(x, x.userClub, 'senior').filter((p) => s.people[p.id]?.clubId === s.userClub).map((p) => p.id).sort();
  expect(mine(fullSeasonEnd(poor))).toEqual(mine(fullSeasonEnd(rich)));
});


test('a star let go in the rebuild is not taken back that window, even once the club is solvent', () => {
  const s = season10(), club = 'ashford';
  s.clubs[club].cash = POOR;
  const squad = members(s, club, 'senior').sort((a, b) => ovr(b) - ovr(a));
  for (const p of squad) p.contract!.until = s.season + 2;
  const star = squad[0];
  star.contract!.until = s.season;
  for (const p of squad.slice(1)) p.contract!.wage = 600_000;
  const next = fullSeasonEnd(s);
  expect(next.people[star.id].clubId).toBeNull();
  next.clubs[club].cash = 2_000_000_000;
  for (const p of members(next, club, 'senior')) p.contract!.wage = 40_000;
  advanceTo(next, next.season * 364 + 36);
  expect(next.transfers.filter((t) => t.personId === star.id && t.to === club && t.day >= next.season * 364)).toEqual([]);
});

test('an old-rules career rebuilds only from its next rollover', () => {
  const s = season();
  s.rules = 3;
  for (const c of ai(s)) s.clubs[c].cash = POOR;
  const next = fullSeasonEnd(s);
  expect(next.rules).toBe(RULES_VERSION);
  expect(next.transfers.filter((t) => t.day === next.season * 364 && !t.to)).toEqual([]);
});

/** A poor club with good academy players about to turn professional and some contracts ending. */
function crowded(graduates: number, expiring: number) {
  const s = season(), club = 'ashford';
  s.clubs[club].cash = 0;
  const squad = members(s, club, 'senior').sort((a, b) => ovr(b) - ovr(a));
  squad.forEach((p, i) => (p.contract!.until = i < expiring ? s.season : s.season + 2));
  members(s, club, 'academy').forEach((p, i) => {
    if (i < graduates) Object.assign(p, { born: -18 * 364, role: squad[15].role, skills: [...squad[15].skills], ceiling: 90 });
    else p.born = s.day - 16 * 364;
  });
  return { s, club, squad };
}
function legal(s: GameState, club: string) {
  expect(seniorPlaces(s, club)).toBeLessThanOrEqual(SENIOR_MAX);
  const squad = members(s, club, 'senior');
  expect(squad.length).toBeGreaterThanOrEqual(SENIOR_MIN);
  expect(coverageGaps(squad)).toEqual([]);
}

test.each([5, 6, 7])('%i graduates and expiring incumbents stay within the maximum, through reload', (graduates) => {
  const { s, club, squad } = crowded(graduates, 5);
  const best = squad[0].id;
  const next = fullSeasonEnd(s);
  legal(next, club);
  expect(next.people[best].clubId).toBe(club);
  legal(parseSave(serialize(next)), club);
  expect(serialize(parseSave(serialize(next)))).toBe(serialize(next));
});

test('a player agreed to arrive keeps a reserved place, and the deal settles', () => {
  const { s, club } = crowded(7, 5);
  const coming = members(s, s.userClub, 'senior').sort((a, b) => ovr(a) - ovr(b))[0];
  coming.contract!.until = s.season + 2;
  s.bids.push({ id: 'b-in', personId: coming.id, buyer: club, seller: s.userClub, fee: 0, wage: 40_000, day: s.day, deadline: s.day + 400, countered: false, status: 'agreed', reason: '', dossier: { estimate: 50, appeal: 50, standing: 50, market: 50 } });
  s.clubs[club].board = 100_000_000;
  const next = fullSeasonEnd(s);
  legal(next, club);
  advanceTo(next, next.day + 1);
  expect(next.bids.find((b) => b.id === 'b-in')!.status).toBe('completed');
  expect(next.people[coming.id].clubId).toBe(club);
  expect(members(next, club, 'senior').length).toBeLessThanOrEqual(SENIOR_MAX);
});

test('places are kept for a line that is short, whoever else is waiting', () => {
  const s = season(), club = 'ashford';
  s.season++; s.day = s.season * 364;
  s.clubs[club].cash = POOR;
  const squad = members(s, club, 'senior');
  const keepers = squad.filter((p) => p.role === 'GK');
  const extra = Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== club && p.role !== 'GK').slice(0, 30);
  const outfield = [...squad.filter((p) => p.role !== 'GK'), ...extra].slice(0, SENIOR_MAX);
  for (const p of outfield) Object.assign(p, { clubId: club, contract: { wage: 1000, until: s.season - 1 } });
  for (const p of keepers) p.contract!.until = s.season - 1;
  rebuildSquad(s, club, [...keepers, ...outfield], 0, () => { throw new Error('emergency'); });
  legal(s, club);
  expect(gapPlaces(members(s, club, 'senior'))).toBe(0);
});

/** 26 places at a poor club, with one keeper signed on and `graduates` about to turn professional. */
function oneKeeper(signedOn: number, ending: number, graduates: { keeper: boolean; ability: number }[]) {
  const s = season(), club = 'ashford';
  s.clubs[club].cash = -100_000_000;
  const keepers = members(s, club, 'senior').filter((p) => p.role === 'GK');
  for (const p of keepers.slice(1)) Object.assign(p, { squad: 'departed', clubId: null, contract: null });
  const spare = Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== club && p.role !== 'GK');
  const outfield = [...members(s, club, 'senior').filter((p) => p.role !== 'GK'), ...spare].slice(0, signedOn - 1 + ending);
  outfield.forEach((p, i) => Object.assign(p, { clubId: club, born: s.day - 25 * 364, skills: p.skills.map(() => 75), contract: { wage: 40_000, until: i < signedOn - 1 ? s.season + 2 : s.season } }));
  keepers[0].contract!.until = s.season + 2;
  const academy = members(s, club, 'academy');
  academy.forEach((p, i) => {
    const g = graduates[i];
    if (!g) p.born = s.day - 16 * 364;
    else Object.assign(p, { born: -18 * 364, role: g.keeper ? 'GK' : 'CM', skills: p.skills.map(() => g.ability), ceiling: 90 });
  });
  return { s, club, outfield, academy };
}

test('the only graduate who can fill a gap is promoted, however many better players are waiting', () => {
  const { s, club, academy } = oneKeeper(19, 4, [{ keeper: false, ability: 73 }, { keeper: false, ability: 73 }, { keeper: false, ability: 73 }, { keeper: true, ability: 72 }]);
  const next = fullSeasonEnd(s);
  expect(next.people[academy[3].id]).toMatchObject({ clubId: club, squad: 'senior' });
  legal(next, club);
});

test('a weaker graduate does not take the place of a better player when a gap needs one too', () => {
  const { s, club, outfield } = oneKeeper(22, 3, [{ keeper: false, ability: 72 }]);
  const next = fullSeasonEnd(s);
  for (const p of outfield.slice(-3)) expect(next.people[p.id].clubId).toBe(club);
  legal(next, club);
});

test('an emergency extra is not renewed into a squad above the maximum', () => {
  const s = season(), club = 'ashford';
  s.clubs[club].cash = 2_000_000_000;
  const spare = Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== club && p.role !== 'GK');
  const squad = [...members(s, club, 'senior'), ...spare].slice(0, SENIOR_MAX + 1);
  for (const p of squad) Object.assign(p, { clubId: club, contract: { wage: 1000, until: s.season + 2 } });
  const extra = squad[SENIOR_MAX];
  // Good enough to be kept on merit, and cheap enough for the wage cap to allow it.
  for (const p of squad) Object.assign(p, { skills: p.skills.map(() => 60), born: s.day - 24 * 364 });
  extra.contract!.until = s.season;
  s.emergencies.push({ day: 0, clubId: club, personId: extra.id });
  legal(fullSeasonEnd(s), club);
});
