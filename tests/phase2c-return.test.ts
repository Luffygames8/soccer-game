// Regressions from the independent review of issue #1: a walkout must not be signed back by the same club
// through the explicit-wage route (signTrial with wage), in or out of the transfer window.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, must, playSeason } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { renewalRefusal, walkedOut, wishOf } from '../src/sim/personality';
import { COVERAGE, ROLE_LINE, TALK } from '../src/sim/rules';
import { ovr } from '../src/sim/ratings';
import { move, roundWage, signTrialError, wageDemand, windowOpen } from '../src/sim/market';
import { dayOfSeason } from '../src/sim/money';
import type { GameState } from '../src/sim/types';

/** A player of the manager's club who will not sign again, with contracts run by the staff (seed 1 delegated walkout). */
function walkout(seed: number, skill: number) {
  const s = playSeason(createCareer(seed));
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF');
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes')!;
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  p.born = s.day - 24 * 364; p.skills = p.skills.map(() => skill); p.contract!.until = s.season; p.trust = 0;
  p.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  expect(renewalRefusal(s, p)).not.toBeNull();
  const next = fullSeasonEnd(s);
  // CONTROLLED: a computer club may take him at the rollover. These checks are about an unattached player.
  if (next.people[p.id].clubId) move(next, next.people[p.id], null, 'free', 0);
  return { s: parseSave(serialize(next)), id: p.id };
}

/** A copy of the state at the given day, so one test cannot disturb another. */
const copyAt = (s: GameState, day: number): GameState => JSON.parse(serialize({ ...s, day })) as GameState;

/** Everything a signing could change for the manager's club and this player. */
function snapshot(s: GameState, id: string) {
  const club = s.clubs[s.userClub];
  return {
    clubId: s.people[id].clubId,
    squad: s.people[id].squad,
    senior: members(s, s.userClub, 'senior').map((p) => p.id).sort(),
    signings: (s.signings ?? []).length,
    cash: club.cash,
    board: club.board,
    txns: s.txns.length,
    wageCooldown: s.cooldowns[`wage:${id}`],
    cooldownKeys: Object.keys(s.cooldowns).sort(),
  };
}

test('the walkout fixture is an unattached free agent who walked out', () => {
  const { s, id } = walkout(1, 50);
  expect(s.people[id].clubId).toBeNull();
  expect(walkedOut(s, s.userClub, id)).toBe(true);
});

test('window open: an explicit-wage senior offer to a walkout is refused and changes nothing', () => {
  const { s: base, id } = walkout(1, 50);
  const s = copyAt(base, base.season * 364);
  expect(dayOfSeason(s)).toBe(0);
  expect(windowOpen(s)).toBe(true);
  const before = snapshot(s, id);
  expect(before.clubId).toBeNull();
  const out = dispatch(s, { type: 'signTrial', personId: id, to: 'senior', wage: 70000 });
  expect(out.error ?? 'no error: the command was accepted').toMatch(/will not come back/);
  const after = snapshot(out.state, id);
  expect(after).toEqual(before);
  expect(after.clubId).toBeNull();
  expect(after.wageCooldown).toBeUndefined();
});

test('window closed: an explicit-wage senior offer to a walkout is refused and nothing is queued', () => {
  const { s: base, id } = walkout(1, 50);
  const s = copyAt(base, base.season * 364 + 40);
  expect(dayOfSeason(s)).toBe(40);
  expect(windowOpen(s)).toBe(false);
  const before = snapshot(s, id);
  expect(before.clubId).toBeNull();
  const out = dispatch(s, { type: 'signTrial', personId: id, to: 'senior', wage: 70000 });
  expect(out.error ?? 'no error: the command was accepted').toMatch(/will not come back/);
  const after = snapshot(out.state, id);
  expect(after).toEqual(before);
  expect(after.signings).toBe(0);
  expect(after.wageCooldown).toBeUndefined();
});

test('a very low explicit wage is refused for the return restriction, and no wage cooldown is recorded', () => {
  const { s: base, id } = walkout(1, 50);
  for (const day of [base.season * 364, base.season * 364 + 40]) {
    const s = copyAt(base, day);
    const before = snapshot(s, id);
    const out = dispatch(s, { type: 'signTrial', personId: id, to: 'senior', wage: 1 });
    expect(out.error ?? 'no error: the command was accepted').toMatch(/will not come back/);
    const after = snapshot(out.state, id);
    expect(after).toEqual(before);
    expect(after.wageCooldown).toBeUndefined();
    expect(after.cooldownKeys.some((k) => k.startsWith('wage:'))).toBe(false);
  }
});

test('the return restriction lasts one season: it lifts at the following rollover, and does not bind other clubs', () => {
  const { s, id } = walkout(1, 50);
  const other = Object.keys(s.clubs).find((c) => c !== s.userClub)!;
  // Another club is not restricted by this player's walkout.
  expect(signTrialError(s, other, s.people[id], 'senior') ?? '').not.toMatch(/will not come back/);
  // The manager's club is restricted during the season that follows the walkout.
  expect(walkedOut(s, s.userClub, id)).toBe(true);
  // At the following rollover the restriction is gone.
  const next = parseSave(serialize(fullSeason(s)));
  expect(walkedOut(next, next.userClub, id)).toBe(false);
  // CONTROLLED: a computer club may have taken him by now.
  if (next.people[id].clubId) move(next, next.people[id], null, 'free', 0);
  expect(next.people[id].clubId).toBeNull();
  const later = copyAt(next, next.season * 364);
  expect(windowOpen(later)).toBe(true);
  // Offer what they now ask, so the signing itself goes through.
  const out = dispatch(later, { type: 'signTrial', personId: id, to: 'senior', wage: roundWage(wageDemand(later, later.people[id])) });
  expect(out.error).toBeNull();
  expect(out.state.people[id].clubId).toBe(s.userClub);
});

// Found by the specialist audit: by hand, a refuser processed after others in the line had lapsed was
// counted as needed, left as an ordinary expiry and could be signed straight back.
test.each([1, 2, 3])('by hand, seed %i: a refuser is remembered though other expiries empty the line first', (seed) => {
  let s = must(playSeason(createCareer(seed)), { type: 'delegate', key: 'contracts', value: false });
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF').sort((a, b) => ovr(b) - ovr(a));
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes')!;
  const others = defenders.filter((x) => x !== p);
  // Cover to spare when the renew button is shown, but not once two better defenders have gone.
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  expect(defenders.length - 2).toBeLessThanOrEqual(COVERAGE.DEF);
  p.born = s.day - 24 * 364; p.skills = p.skills.map(() => 50); p.contract!.until = s.season; p.trust = 0;
  p.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  for (const x of others.slice(0, 2)) { x.skills = x.skills.map(() => 90); x.contract!.until = s.season; }
  expect(dispatch(s, { type: 'renew', personId: p.id }).error).toBe(renewalRefusal(s, p));
  s = parseSave(serialize(fullSeasonEnd(s)));
  // He never stays with the manager. CONTROLLED: a computer club may take him, so free him again for the check.
  expect(s.people[p.id].clubId).not.toBe(s.userClub);
  if (s.people[p.id].clubId) move(s, s.people[p.id], null, 'free', 0);
  expect(walkedOut(s, s.userClub, p.id)).toBe(true);
  expect(dispatch(s, { type: 'signTrial', personId: p.id, to: 'senior', wage: 70000 }).error).toMatch(/will not come back/);
});

// Found by the specialist audit: a team-mate's retirement at rollover left the line at its minimum, so the
// refuser was counted as needed and left as an ordinary expiry.
test.each([1, 2, 3])('by hand, seed %i: a team-mate retiring first does not erase the refusal', (seed) => {
  let s = must(playSeason(createCareer(seed)), { type: 'delegate', key: 'contracts', value: false });
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF').sort((a, b) => ovr(b) - ovr(a));
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes')!;
  const others = defenders.filter((x) => x !== p);
  // Exactly one more defender than cover needs: the rest move to midfield.
  for (const x of others.slice(COVERAGE.DEF)) x.role = 'DM';
  p.born = s.day - 24 * 364; p.skills = p.skills.map(() => 50); p.contract!.until = s.season; p.trust = 0;
  p.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  const old = others[0];
  old.born = s.day - 41 * 364;
  expect(dispatch(s, { type: 'renew', personId: p.id }).error).toBe(renewalRefusal(s, p));
  s = parseSave(serialize(fullSeasonEnd(s)));
  expect(s.people[old.id].squad).toBe('retired');
  expect(s.people[p.id].clubId).not.toBe(s.userClub);
  expect(walkedOut(s, s.userClub, p.id)).toBe(true);
});
