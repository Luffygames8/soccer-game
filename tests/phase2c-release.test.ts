// Phase 2C release rule (design handoff): a successful voluntary release of an expiring permanent senior who
// would currently refuse renewal counts as a walkout. The return to that club is blocked for the rest of the
// departure season and all of the following season, with the duration in the player-facing message.
// Seed 1 throughout. Each variant runs with contracts delegated and with contracts run by hand.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playSeason } from './helpers';
import type { Command } from '../src/sim/commands';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { renewalRefusal, walkedOut, wishOf } from '../src/sim/personality';
import { COVERAGE, ROLE_LINE, TALK, YEAR } from '../src/sim/rules';
import { age } from '../src/sim/ratings';
import { roundWage, signTrialError, userBid, wageDemand, windowOpen } from '../src/sim/market';
import type { GameState, Person } from '../src/sim/types';

const DEPARTURE = /will not come back this season or next/;
/** Following season: the same refusal without the "or next" that a departure season carries. */
const FOLLOWING = /will not come back this season(?! or next)/;
const SHORT = /would leave the squad short of cover/;

/** Contracts delegated (true) or run by hand (false). */
const MODES: [string, boolean][] = [['contracts delegated', true], ['contracts by hand', false]];

/** A copy of the state on a given day. Only JSON copies: parseSave rejects day-shifted states. */
const copyAt = (s: GameState, day: number): GameState => JSON.parse(serialize({ ...s, day })) as GameState;
/** A copy on a given day, with its window checked explicitly. */
function atDay(s: GameState, day: number, open: boolean): GameState {
  const c = copyAt(s, day);
  expect(windowOpen(c), `window on day ${day}`).toBe(open);
  return c;
}
/** First day of the season's first transfer window, and a day inside the closed period that follows it. */
const openDay = (s: GameState): number => s.season * YEAR;
const closedDay = (s: GameState): number => s.season * YEAR + 40;

/** Three ways to try to get them back: an explicit high wage, an explicit wage of 1, and no wage (the default ask). */
const offers = (id: string): { label: string; cmd: Command }[] => [
  { label: 'wage 70000', cmd: { type: 'signTrial', personId: id, to: 'senior', wage: 70000 } },
  { label: 'wage 1', cmd: { type: 'signTrial', personId: id, to: 'senior', wage: 1 } },
  { label: 'no wage', cmd: { type: 'signTrial', personId: id, to: 'senior' } },
];

/** Every offer is refused with the message, and a refused offer leaves the serialized state byte-identical. */
function refusesAll(s: GameState, id: string, message: RegExp): void {
  for (const { label, cmd } of offers(id)) {
    const out = dispatch(s, cmd);
    expect(out.error, label).toMatch(message);
    expect(serialize(out.state), label).toBe(serialize(s));
    expect((out.state.signings ?? []).length, label).toBe((s.signings ?? []).length);
  }
}

/**
 * After a rollover the restriction must still hold. Once another club has signed him, the manager's club cannot
 * sign him at all, so the offers are checked for failure rather than for the message.
 */
function refusedWhileFree(s: GameState, id: string, message: RegExp): void {
  expect(walkedOut(s, s.userClub, id)).toBe(true);
  if (s.people[id].clubId === null) {
    refusesAll(atDay(s, openDay(s), true), id, message);
    refusesAll(atDay(s, closedDay(s), false), id, message);
  } else {
    expect(s.people[id].clubId).not.toBe(s.userClub);
    for (const { label, cmd } of offers(id)) expect(dispatch(s, cmd).error, label).not.toBeNull();
    // The one voluntary route left is a bid to the club that has him.
    expect(userBid(parseSave(serialize(s)), id, 100)).toMatch(message);
  }
}

/** Seed 1, season complete and before rollover. The same defender as the walkout fixture, expiring and refusing. */
function refuser(delegated: boolean): { s: GameState; id: string } {
  let s = must(playSeason(createCareer(1)), { type: 'delegate', key: 'contracts', value: delegated });
  expect(windowOpen(s), 'the season is complete: the window is closed before rollover').toBe(false);
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF');
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes')!;
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  p.born = s.day - 24 * YEAR; p.skills = p.skills.map(() => 50); p.contract!.until = s.season; p.trust = 0;
  p.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  expect(age(p, s.day)).toBe(24);
  expect(renewalRefusal(s, p)).not.toBeNull();
  s = parseSave(serialize(s));
  return { s, id: p.id };
}

/** Release them, optionally after a renew tap that is refused. The renew tap itself must change nothing. */
function releaseWith(s: GameState, id: string, tap: boolean): GameState {
  let cur = s;
  if (tap) {
    const r = dispatch(cur, { type: 'renew', personId: id });
    expect(r.error).toBe(renewalRefusal(cur, cur.people[id]));
    expect(serialize(r.state)).toBe(serialize(cur));
    cur = r.state;
  }
  const out = dispatch(cur, { type: 'release', personId: id });
  expect(out.error).toBeNull();
  return out.state;
}

test('seed 1 fixture: the window is closed before rollover and open on the first day of the season', () => {
  const { s } = refuser(true);
  expect(windowOpen(s)).toBe(false);
  expect(windowOpen(atDay(s, openDay(s), true))).toBe(true);
  expect(windowOpen(atDay(s, closedDay(s), false))).toBe(false);
});

test.each([
  [true, false], [true, true], [false, false], [false, true],
])('contracts delegated=%s, renew tapped=%s: a release counts as a walkout, refused in both windows of the departure season', (delegated, tap) => {
  const { s, id } = refuser(delegated);
  const left = releaseWith(s, id, tap);
  expect(left.people[id].clubId).toBeNull();
  expect(left.people[id].squad).toBe('free');
  expect(walkedOut(left, left.userClub, id)).toBe(true);
  // Immediate signing in the open window, and queued signing in the closed one.
  refusesAll(atDay(left, openDay(left), true), id, DEPARTURE);
  refusesAll(atDay(left, closedDay(left), false), id, DEPARTURE);
  // The same offers after save and reload, still before rollover.
  const kept = parseSave(serialize(left));
  expect(walkedOut(kept, kept.userClub, id)).toBe(true);
  refusesAll(atDay(kept, openDay(kept), true), id, DEPARTURE);
  refusesAll(atDay(kept, closedDay(kept), false), id, DEPARTURE);
});

test.each([
  [true, false], [true, true], [false, false], [false, true],
])('contracts delegated=%s, renew tapped=%s: the restriction holds through the following season and lifts after the second rollover', (delegated, tap) => {
  const { s, id } = refuser(delegated);
  const departed = s.season;
  const kept = parseSave(serialize(releaseWith(s, id, tap)));
  // First rollover, with a save and reload either side of it.
  const next = parseSave(serialize(fullSeasonEnd(kept)));
  expect(next.season).toBe(departed + 1);
  refusedWhileFree(next, id, FOLLOWING);
  // Through the whole following season, to its end, before the second rollover.
  const mid = playSeason(parseSave(serialize(next)));
  expect(mid.season).toBe(departed + 1);
  refusedWhileFree(mid, id, FOLLOWING);
  // Second rollover: the restriction is over.
  const later = parseSave(serialize(fullSeasonEnd(parseSave(serialize(mid)))));
  expect(later.season).toBe(departed + 2);
  expect(walkedOut(later, later.userClub, id)).toBe(false);
  const open = atDay(later, openDay(later), true);
  if (later.people[id].clubId === null) {
    // Still unattached: a real signing at the ask goes through.
    const out = dispatch(open, { type: 'signTrial', personId: id, to: 'senior', wage: roundWage(wageDemand(open, open.people[id])) });
    expect(out.error).toBeNull();
    expect(out.state.people[id].clubId).toBe(later.userClub);
  } else {
    // Another club has taken him: the restriction is still off.
    expect(later.people[id].clubId).not.toBe(later.userClub);
  }
});

test.each(MODES)('%s: other clubs are not restricted by the release', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  const left = releaseWith(s, id, false);
  const other = Object.keys(left.clubs).find((c) => c !== left.userClub)!;
  expect(other).toBeDefined();
  const open = atDay(left, openDay(left), true);
  expect(signTrialError(open, other, open.people[id], 'senior') ?? '').not.toMatch(/will not come back/);
  expect(walkedOut(open, other, id)).toBe(false);
  // The manager's own club, by contrast, is refused with the message.
  expect(signTrialError(open, left.userClub, open.people[id], 'senior')).toMatch(DEPARTURE);
});

test.each(MODES)('%s: last-resort cover is not stopped by the return restriction', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  const left = releaseWith(s, id, false);
  const open = atDay(left, openDay(left), true);
  const lastResort = signTrialError(open, left.userClub, open.people[id], 'senior', true) ?? '';
  expect(lastResort).not.toMatch(/will not come back/);
  // The same club without the exception is refused, so the exception is what let it through.
  expect(signTrialError(open, left.userClub, open.people[id], 'senior')).toMatch(DEPARTURE);
});

test.each(MODES)('%s: a willing player with high trust released the same way can be signed back', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  s.people[id].trust = 100;
  expect(renewalRefusal(s, s.people[id])).toBeNull();
  const left = releaseWith(s, id, false);
  expect(walkedOut(left, left.userClub, id)).toBe(false);
  const open = atDay(left, openDay(left), true);
  const out = dispatch(open, { type: 'signTrial', personId: id, to: 'senior', wage: roundWage(wageDemand(open, open.people[id])) });
  expect(out.error).toBeNull();
  expect(out.state.people[id].clubId).toBe(left.userClub);
});

test.each(MODES)('%s: a willing player with plenty of minutes released the same way can be signed back', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  s.people[id].chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(90) };
  expect(renewalRefusal(s, s.people[id])).toBeNull();
  const left = releaseWith(s, id, false);
  expect(walkedOut(left, left.userClub, id)).toBe(false);
  const open = atDay(left, openDay(left), true);
  const out = dispatch(open, { type: 'signTrial', personId: id, to: 'senior', wage: roundWage(wageDemand(open, open.people[id])) });
  expect(out.error).toBeNull();
  expect(out.state.people[id].clubId).toBe(left.userClub);
});

test.each(MODES)('%s: a non-expiring player with low trust released is not restricted before rules 11', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  s.rules = 10;
  const p: Person = s.people[id];
  p.contract!.until = s.season + 2;
  // Still refusing to renew, but there is no renewal to refuse: nothing expires.
  expect(renewalRefusal(s, p)).not.toBeNull();
  const left = releaseWith(s, id, false);
  expect(walkedOut(left, left.userClub, id)).toBe(false);
  const open = atDay(left, openDay(left), true);
  expect(signTrialError(open, left.userClub, open.people[id], 'senior') ?? '').not.toMatch(/will not come back/);
  const out = dispatch(open, { type: 'signTrial', personId: id, to: 'senior', wage: roundWage(wageDemand(open, open.people[id])) });
  expect(out.error).toBeNull();
  expect(out.state.people[id].clubId).toBe(left.userClub);
});

// Rules 11: a player who had made it known he wanted to leave is treated the same whether sold or released.
test.each(MODES)('%s: from rules 11 releasing a non-expiring player who wanted to leave bars a return', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  const p: Person = s.people[id];
  p.contract!.until = s.season + 2;
  expect(renewalRefusal(s, p)).not.toBeNull();
  const left = releaseWith(s, id, false);
  expect(walkedOut(left, left.userClub, id)).toBe(true);
  const open = atDay(left, openDay(left), true);
  expect(signTrialError(open, left.userClub, open.people[id], 'senior')).toMatch(/will not come back/);
});

// No renew tap here: with the back line short, renewal is allowed by the cover exception, so the tap would succeed.
test.each(MODES)('%s: a failed release changes nothing and restricts nothing', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  // Two other defenders move to midfield, so letting this one go would leave the back line short of cover.
  const others = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF' && p.id !== id).slice(0, 2);
  expect(others.length).toBe(2);
  for (const x of others) x.role = 'DM';
  const cur = parseSave(serialize(s));
  const out = dispatch(cur, { type: 'release', personId: id });
  expect(out.error).toMatch(SHORT);
  expect(serialize(out.state)).toBe(serialize(cur));
  expect(out.state.people[id].clubId).toBe(out.state.userClub);
  expect(walkedOut(out.state, out.state.userClub, id)).toBe(false);
});

// Signed elsewhere within the departure season, a bid is the only way back and is refused too.
test.each(MODES)('%s: a bid to the new club in the departure season is refused', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  const left = releaseWith(s, id, false);
  const other = Object.values(left.clubs).find((c) => c.id !== left.userClub)!.id;
  left.people[id].clubId = other;
  left.people[id].squad = 'senior';
  left.people[id].contract = { wage: 70000, until: left.season + 2 };
  expect(userBid(left, id, 100)).toMatch(DEPARTURE);
});

// A real refuser with cover to spare, whose release fails for another reason, is not recorded.
test.each(MODES)('%s: releasing a refuser with an agreed sale fails and records nothing', (_label, delegated) => {
  const { s, id } = refuser(delegated);
  const buyer = Object.keys(s.clubs).find((c) => c !== s.userClub)!;
  s.bids.push({ id: 'b-x', seq: 999, day: s.day, personId: id, buyer, seller: s.userClub, fee: 100, wage: 70000, status: 'agreed', reason: '' } as GameState['bids'][number]);
  const out = dispatch(s, { type: 'release', personId: id });
  expect(out.error).toMatch(/already agreed/);
  expect(out.state).toEqual(s);
  expect(walkedOut(out.state, out.state.userClub, id)).toBe(false);
});
