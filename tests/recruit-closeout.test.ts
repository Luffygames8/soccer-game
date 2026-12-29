// Close-out checks for rules 11 recruitment and release. A: a computer club that signs a free agent with a
// development cost pays it once, or not at all. B: the trial-day path charges each signing once, on its day.
// C: releasing a player bars his return by the walkout rule, and only where that rule applies.
// Seed 1 unless a test lists several. Computer clubs are every club except the manager's.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playSeason } from './helpers';
import { needs, recruit, rivalSignings, shortlist } from '../src/sim/recruit';
import { move, signTrialError } from '../src/sim/market';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { emptyLine } from '../src/sim/generate';
import { renewalRefusal, walkedOut, wishOf } from '../src/sim/personality';
import { pleaKey } from '../src/sim/media';
import { allClubs, sameMarket } from '../src/sim/leagues';
import { age } from '../src/sim/ratings';
import { COVERAGE, MONEY, RECRUIT, ROLE_LINE, TALK, YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const computers = (s: GameState): string[] => allClubs(s).filter((c) => c !== s.userClub).sort();
const byId = (a: Person, b: Person) => a.id.localeCompare(b.id);
const isTrialKey = (key: string) => key.startsWith('trial:');
const trialFor = (s: GameState, id: string) => s.txns.filter((t) => t.key.startsWith(`trial:${id}:`));
const refusedKeys = (s: GameState) => Object.keys(s.done).filter((k) => k.startsWith('refused:')).sort();
/** A copy on another day. JSON only: parseSave rejects day-shifted states. */
const onDay = (s: GameState, day: number): GameState => JSON.parse(serialize({ ...s, day })) as GameState;

// ---- A. Development cost of a free agent signed by a computer club ----

const COST = MONEY.trialFees[1];

/** A computer club's free agent with a development cost, and the club's money. `board` is the transfer budget. */
function freeAgentFixture(base: GameState, club: string, p: Person, board: number): GameState {
  const s = structuredClone(base);
  const x = s.people[p.id];
  move(s, x, null, 'free', 0);
  x.cost = COST;
  const c = s.clubs[club];
  c.cash = Math.max(c.cash, COST * 100);
  c.board = board;
  return s;
}

/**
 * The first computer club, youngster and ability (fixed order) whose fixture the club really shortlists and really
 * signs when it can pay. Controlled: the club, the player, his ability and the money are chosen here, and the
 * result is checked. Ability only sets how he is rated and what he asks; nothing else is changed.
 */
function shortlistedFreeAgent(seed: number): { s: GameState; club: string; id: string } {
  const base = createCareer(seed);
  for (const club of computers(base)) {
    const cands = Object.values(base.people)
      .filter((p) => p.squad === 'pool' && !p.temporary && age(p, base.day) >= 18 && sameMarket(base, club, p))
      .sort(byId);
    for (const p of cands) {
      for (const skill of [50, 65, 80]) {
        const s = freeAgentFixture(base, club, p, COST * 4);
        // Controlled fixture: a senior-age free agent with one season of public evidence (judges read minutes and
        // ratings, not hidden skills), so that he is on the shortlist at all. Skills are not used by the judge.
        const x = s.people[p.id];
        x.born = s.day - 25 * YEAR;
        x.skills = x.skills.map(() => skill);
        const line = emptyLine(s.season - 1, club);
        line.apps = 30; line.starts = 30; line.minutes = 30 * 90; line.ratingSum = 30 * 7.2;
        x.seasons = [line];
        const shortlisted = needs(s, club).some((need) =>
          shortlist(s, club, need, new Set()).slice(0, RECRUIT.tries).some((t) => t.person.id === p.id));
        if (!shortlisted) continue;
        const probe = structuredClone(s);
        recruit(probe, club, 0);
        if (probe.people[p.id].clubId === club) return { s, club, id: p.id };
      }
    }
  }
  throw new Error(`seed ${seed}: no computer club shortlisted and signed a free agent with a development cost`);
}

test('A. a computer club that signs a free agent with a development cost pays it exactly once, and it survives save and load', () => {
  for (const seed of [1, 2]) {
    const { s, club, id } = shortlistedFreeAgent(seed);
    expect(s.people[id].cost, `seed ${seed} fixture cost`).toBe(COST);
    const cash0 = s.clubs[club].cash;
    const board0 = s.clubs[club].board;
    const txns0 = s.txns.length;
    const out = structuredClone(s);
    recruit(out, club, 0);
    // Control: the target is signed by this club, so the only thing that differs below is the money.
    expect(out.people[id].clubId, `seed ${seed} signed`).toBe(club);
    expect(out.people[id].squad, `seed ${seed} squad`).toBe('senior');
    expect(out.people[id].cost, `seed ${seed} cost deleted`).toBeUndefined();
    const debits = out.txns.slice(txns0).filter((t) => t.key.startsWith(`trial:${id}:`));
    expect(debits, `seed ${seed} debits for ${id}`).toHaveLength(1);
    expect(debits[0].key).toBe(`trial:${id}:${out.day}`);
    expect(debits[0].clubId).toBe(club);
    expect(debits[0].amount).toBe(-COST);
    expect(out.clubs[club].cash, `seed ${seed} cash`).toBe(cash0 - COST);
    expect(out.clubs[club].board, `seed ${seed} board`).toBe(board0 - COST);
    expect(out.done[`txn:trial:${id}:${out.day}`]).toBe(true);
    // Save and load keep the single debit, the cost removal and both balances.
    const kept = parseSave(serialize(out));
    expect(trialFor(kept, id), `seed ${seed} after reload`).toEqual(trialFor(out, id));
    expect(kept.people[id].cost, `seed ${seed} cost after reload`).toBeUndefined();
    expect(kept.clubs[club].cash).toBe(cash0 - COST);
    expect(kept.clubs[club].board).toBe(board0 - COST);
  }
});

test('A. with less transfer money than the development cost (wages otherwise affordable) a free agent is not signed and nothing is debited for him', () => {
  for (const seed of [1, 2]) {
    const { s, club, id } = shortlistedFreeAgent(seed);
    // Same fixture as the signing above, with the transfer budget one penny short of his cost.
    const short = structuredClone(s);
    short.clubs[club].board = COST - 1;
    const cash0 = short.clubs[club].cash;
    const board0 = short.clubs[club].board;
    const txns0 = short.txns.length;
    recruit(short, club, 0);
    expect(short.people[id].clubId, `seed ${seed} signed on short money`).toBeNull();
    expect(short.people[id].squad, `seed ${seed} squad`).toBe('free');
    expect(short.people[id].cost, `seed ${seed} cost kept`).toBe(COST);
    expect(trialFor(short, id), `seed ${seed} debits for ${id}`).toEqual([]);
    expect(short.done[`txn:trial:${id}:${short.day}`]).toBeUndefined();
    // Any other signing this day is charged for its own cost only, and the club's money moves by exactly those charges.
    const added = short.txns.slice(txns0);
    for (const t of added) expect(t.key.startsWith(`trial:${id}:`), `seed ${seed} ${t.key}`).toBe(false);
    const owed = added.filter((t) => t.clubId === club).reduce((n, t) => n + t.amount, 0);
    expect(short.clubs[club].cash, `seed ${seed} cash`).toBe(cash0 + owed);
    expect(short.clubs[club].board, `seed ${seed} board`).toBe(board0 + owed);
  }
});

// ---- B. The trial-day path: rivals sign pool youngsters on their trial day, charged once ----

test('B. over days 1-50 on seed 1, every pool player a computer club signs has exactly one trial debit equal to his former cost, and reload preserves it', () => {
  let s = createCareer(1);
  const uc = s.userClub;
  const signed: { id: string; club: string; day: number; cost: number }[] = [];
  for (let d = 1; d <= 50; d++) {
    s.day = d;
    const pre = new Map(Object.values(s.people).filter((p) => p.squad === 'pool').map((p) => [p.id, p.cost ?? 0]));
    const money0 = Object.fromEntries(Object.entries(s.clubs).map(([id, c]) => [id, { cash: c.cash, board: c.board }]));
    const txn0 = s.txns.length;
    rivalSignings(s);
    const added = s.txns.slice(txn0);
    for (const [id, cost] of pre) {
      const q = s.people[id];
      if (q.squad === 'pool' || q.clubId === null || q.clubId === uc) continue;
      signed.push({ id, club: q.clubId, day: d, cost });
      expect(cost, `${id} former cost on day ${d}`).toBeGreaterThan(0);
      const debits = added.filter((t) => t.key.startsWith(`trial:${id}:`));
      expect(debits, `${id} debits on day ${d}`).toHaveLength(1);
      expect(debits[0].key).toBe(`trial:${id}:${d}`);
      expect(debits[0].clubId).toBe(q.clubId);
      expect(debits[0].amount, `${id} debit`).toBe(-cost);
      expect(q.cost, `${id} cost deleted`).toBeUndefined();
    }
    // Each club's cash and board move by exactly what it was charged today for trialists.
    for (const [cid, before] of Object.entries(money0)) {
      const owed = added.filter((t) => t.clubId === cid && isTrialKey(t.key)).reduce((n, t) => n + t.amount, 0);
      expect(s.clubs[cid].cash - before.cash, `${cid} cash on day ${d}`).toBe(owed);
      expect(s.clubs[cid].board - before.board, `${cid} board on day ${d}`).toBe(owed);
    }
  }
  // Non-vacuous: rivals signed at least one trialist in the fifty days.
  expect(signed.length, 'pool youngsters signed by computer clubs, days 1-50').toBeGreaterThan(0);
  const keys = s.txns.filter((t) => isTrialKey(t.key)).map((t) => t.key);
  expect(new Set(keys).size, 'trial keys are unique').toBe(keys.length);
  // parseSave refuses a career whose day was moved by hand (no results behind it), so the reload here is a JSON
  // round trip of the same state. The validated save path is not exercised for this day-50 state.
  const kept = JSON.parse(serialize(s)) as GameState;
  expect(kept.txns.filter((t) => isTrialKey(t.key))).toEqual(s.txns.filter((t) => isTrialKey(t.key)));
  for (const [cid, c] of Object.entries(s.clubs)) {
    expect(kept.clubs[cid].cash, `${cid} cash after reload`).toBe(c.cash);
    expect(kept.clubs[cid].board, `${cid} board after reload`).toBe(c.board);
  }
  for (const x of signed) {
    expect(kept.people[x.id].clubId, `${x.id} club after reload`).toBe(x.club);
    expect(kept.people[x.id].cost, `${x.id} cost after reload`).toBeUndefined();
  }
}, 120_000);

// ---- C. Releases under rules 11 ----

/** Seed 1, season played, contracts delegated. A defender who wanted to leave and would not renew. */
function wanting(until: 'expiring' | 'later'): { s: GameState; id: string } {
  const s = must(playSeason(createCareer(1)), { type: 'delegate', key: 'contracts', value: true });
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF').sort(byId);
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes');
  expect(p, 'a defender who wants to leave').toBeDefined();
  p!.born = s.day - 24 * YEAR;
  p!.skills = p!.skills.map(() => 50);
  p!.contract!.until = until === 'expiring' ? s.season : s.season + 2;
  p!.trust = 0;
  p!.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  expect(renewalRefusal(s, p!), 'he would refuse to renew').not.toBeNull();
  return { s: parseSave(serialize(s)), id: p!.id };
}

const DEPARTURE = /will not come back this season or next/;
const FOLLOWING = /will not come back this season(?! or next)/;

test('C. releasing a non-expiring senior who wanted to leave bars return this season and next, and lifts after', () => {
  const { s, id } = wanting('later');
  const season = s.season;
  const out = dispatch(s, { type: 'release', personId: id });
  expect(out.error).toBeNull();
  const left = out.state;
  expect(left.people[id].squad).toBe('free');
  expect(walkedOut(left, left.userClub, id), 'this season').toBe(true);
  expect(signTrialError(onDay(left, season * YEAR), left.userClub, left.people[id], 'senior')).toMatch(DEPARTURE);
  // Next season, after the first rollover.
  const next = parseSave(serialize(fullSeasonEnd(parseSave(serialize(left)))));
  expect(next.season).toBe(season + 1);
  expect(walkedOut(next, next.userClub, id), 'next season').toBe(true);
  if (next.people[id].clubId === null) {
    expect(signTrialError(onDay(next, next.season * YEAR), next.userClub, next.people[id], 'senior')).toMatch(FOLLOWING);
  } else {
    expect(next.people[id].clubId).not.toBe(next.userClub);
  }
  // Through the following season, then the second rollover: lifted.
  const mid = playSeason(parseSave(serialize(next)));
  expect(walkedOut(mid, mid.userClub, id), 'following season, to its end').toBe(true);
  const later = parseSave(serialize(fullSeasonEnd(parseSave(serialize(mid)))));
  expect(later.season).toBe(season + 2);
  expect(walkedOut(later, later.userClub, id), 'after the second rollover').toBe(false);
  if (later.people[id].clubId === null) {
    expect(signTrialError(onDay(later, later.season * YEAR), later.userClub, later.people[id], 'senior') ?? '').not.toMatch(/will not come back/);
  }
}, 120_000);

test('C. releasing a contented non-expiring senior does not bar his return', () => {
  const { s, id } = wanting('later');
  const season = s.season;
  const p = s.people[id];
  p.trust = 100;
  expect(renewalRefusal(s, p), 'contented: no renewal refusal').toBeNull();
  expect(s.done[pleaKey(s, id)], 'no public plea on record').toBeFalsy();
  const before = refusedKeys(s);
  const out = dispatch(s, { type: 'release', personId: id });
  expect(out.error).toBeNull();
  expect(refusedKeys(out.state)).toEqual(before);
  expect(walkedOut(out.state, out.state.userClub, id), 'this season').toBe(false);
  expect(signTrialError(onDay(out.state, season * YEAR), out.state.userClub, out.state.people[id], 'senior') ?? '').not.toMatch(/will not come back/);
  const next = parseSave(serialize(fullSeasonEnd(parseSave(serialize(out.state)))));
  expect(walkedOut(next, next.userClub, id), 'next season').toBe(false);
}, 120_000);

test('C. a release rejected by releaseError changes nothing and bars nothing', () => {
  const { s, id } = wanting('later');
  // Two other defenders move to midfield, so letting this one go would leave the back line short of cover.
  const others = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF' && p.id !== id).sort(byId).slice(0, 2);
  expect(others.length).toBe(2);
  for (const x of others) x.role = 'DM';
  const cur = parseSave(serialize(s));
  const out = dispatch(cur, { type: 'release', personId: id });
  expect(out.error, 'release refused').toMatch(/short of cover/);
  expect(serialize(out.state)).toBe(serialize(cur));
  expect(out.state.people[id].clubId).toBe(out.state.userClub);
  expect(walkedOut(out.state, out.state.userClub, id)).toBe(false);
  expect(refusedKeys(out.state)).toEqual(refusedKeys(cur));
});

test('C. releasing temporary cover records nothing', () => {
  const { s, id } = wanting('later');
  const p = s.people[id];
  p.temporary = true;
  expect(renewalRefusal(s, p), 'he would still refuse to renew').not.toBeNull();
  const before = refusedKeys(s);
  const out = dispatch(s, { type: 'release', personId: id });
  expect(out.error).toBeNull();
  // Temporary cover ends its service (endCover), so he leaves as departed, not free.
  expect(out.state.people[id].clubId).toBeNull();
  expect(out.state.people[id].squad).toBe('departed');
  expect(refusedKeys(out.state)).toEqual(before);
  expect(walkedOut(out.state, out.state.userClub, id)).toBe(false);
});

test('C. releasing an academy player records nothing', () => {
  const { s: base } = wanting('later');
  const s = structuredClone(base);
  const uc = s.userClub;
  // A youngster from the pool, put into the academy as a controlled fixture, who would otherwise want to leave.
  const x = Object.values(s.people).filter((p) => p.squad === 'pool' && sameMarket(s, uc, p)).sort(byId)
    .find((p) => wishOf(s.seed, p) === 'stage' || wishOf(s.seed, p) === 'minutes');
  expect(x, 'a pool youngster who wants to leave').toBeDefined();
  move(s, x!, uc, 'academy', 0);
  x!.trust = 0;
  x!.chances = { club: uc, minutes: Array(TALK.sustained).fill(0) };
  expect(s.people[x!.id].squad).toBe('academy');
  expect(renewalRefusal(s, s.people[x!.id]), 'he would refuse to renew').not.toBeNull();
  const before = refusedKeys(s);
  const out = dispatch(s, { type: 'release', personId: x!.id });
  expect(out.error).toBeNull();
  expect(out.state.people[x!.id].clubId).toBeNull();
  expect(refusedKeys(out.state)).toEqual(before);
  expect(walkedOut(out.state, uc, x!.id)).toBe(false);
});
