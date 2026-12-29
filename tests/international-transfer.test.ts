// International transfer, two-league test world (TEST FIXTURE). Only the manager may buy a contracted senior from the
// other league, by the ordinary bid command. Every check here reads state. Where a check needs a state that a natural
// career does not reach in time (a fixed goal count, a squad at its maximum, an expiring contract), the state is
// changed first. Those checks are marked CONTROLLED; everything else runs on the natural career.
import { expect, test } from 'vitest';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { createCareer, dispatch, fullSeasonEnd, playMatch } from './helpers';
import { advanceTo, nextFixture } from '../src/sim/season';
import { DOMESTIC, leagueIds, leagueOf, marketOf } from '../src/sim/leagues';
import { parseSave, serialize } from '../src/sim/save';
import { dossier } from '../src/sim/scout';
import { bidWage, retryDay, sellError, sellerFloor, windowOpen } from '../src/sim/market';
import { commitments, spendable } from '../src/sim/money';
import { members } from '../src/sim/squad';
import { COVERAGE, ROLE_LINE, SENIOR_MAX, YEAR } from '../src/sim/rules';
import { emptyLine, lineCounts } from '../src/sim/generate';
import { ovr } from '../src/sim/ratings';
import type { Bid, GameState, Person, SeasonLine, Transfer } from '../src/sim/types';

const SEED = 1;
const ME = (s: GameState): string => s.userClub;
const foreignLeague = (s: GameState) => s.leagues![0];
const abroad = (s: GameState, clubId: string | null | undefined): boolean => !!clubId && leagueOf(s, clubId) === foreignLeague(s).id;
const foreignSeniors = (s: GameState): Person[] =>
  Object.values(s.people).filter((p) => marketOf(p) === foreignLeague(s).id && p.squad === 'senior' && abroad(s, p.clubId) && !p.temporary);
const seasonLineAbroad = (s: GameState, p: Person, season: number): SeasonLine | undefined =>
  p.seasons.find((l) => l.season === season && abroad(s, l.clubId));
const txnsFor = (s: GameState, key: string) => s.txns.filter((t) => t.key === key);
const cashOf = (s: GameState): string => JSON.stringify(s.clubs);

/** Pick the first foreign senior whose manager bid the command accepts into one of the `want` outcomes. Nothing is forced. */
function firstBid(s: GameState, want: Bid['status'][], pick: (p: Person) => boolean = () => true): { s: GameState; bid: Bid; p: Person } {
  // A first crossing: computer clubs now trade more among themselves, and these checks start from a player who has not moved.
  for (const p of foreignSeniors(s).filter((x) => !s.transfers.some((m) => m.personId === x.id)).filter(pick)) {
    const out = dispatch(s, { type: 'bid', personId: p.id, fee: sellerFloor(s, p), wage: bidWage(s, p) });
    if (out.error) continue;
    const bid = out.state.bids.at(-1)!;
    if (bid.personId === p.id && want.includes(bid.status)) return { s: out.state, bid, p };
  }
  throw new Error(`no foreign senior bid came out as ${want.join('/')} in this state`);
}

/** Every crossing that a completed manager purchase does not explain. Empty while the market is closed. */
function crossings(s: GameState): string[] {
  const out: string[] = [];
  const league = (c: string | null | undefined) => (c ? leagueOf(s, c) : undefined);
  const bought = new Set(s.bids.filter((b) => b.status === 'completed' && b.buyer === ME(s) && abroad(s, b.seller)).map((b) => b.personId));
  for (const t of s.transfers) {
    const market = marketOf(s.people[t.personId]);
    const ok = bought.has(t.personId) && t.to === ME(s) && abroad(s, t.from);
    if (ok) continue;
    for (const c of [t.from, t.to]) if (c && league(c) !== market) out.push(`transfer ${t.personId} via ${c}`);
  }
  for (const b of s.bids) {
    const market = marketOf(s.people[b.personId]);
    const bought1 = b.status === 'completed' && b.buyer === ME(s) && abroad(s, b.seller);
    if (bought1) continue;
    if (league(b.buyer) !== market || league(b.seller) !== market) out.push(`bid ${b.id} ${b.buyer} for ${b.personId} (${b.status})`);
  }
  for (const x of s.signings ?? []) if (league(x.clubId) !== marketOf(s.people[x.personId])) out.push(`signing ${x.id}`);
  for (const p of Object.values(s.people)) for (const l of p.seasons) {
    if (league(l.clubId) === marketOf(p)) continue;
    if (bought.has(p.id) && abroad(s, l.clubId)) continue;
    out.push(`season line ${p.id} ${l.season} ${l.clubId}`);
  }
  for (const a of s.awards) for (const c of a.candidates) if (league(c.clubId) !== (a.competition ?? DOMESTIC)) out.push(`award ${a.id} ${c.personId}`);
  return out;
}

/** Appearances in the most crowded round, for one player. At most one is allowed. */
function appearancesPerRound(s: GameState, personId: string): number {
  const seen = new Map<string, number>();
  for (const f of s.fixtures) {
    if (!f.result) continue;
    for (const m of f.result.players) if (m.personId === personId) {
      const k = `${f.season}:${f.round}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  }
  return Math.max(0, ...seen.values());
}

/** Play every round of the current season, then end it. */
const finishSeason = (s0: GameState): GameState => {
  let s = s0;
  while (nextFixture(s)) s = playMatch(s);
  return fullSeasonEnd(s);
};

/** Natural career: one season finished for seed 1, so the window at the start of season 1 is open. */
let seasonOneCache: GameState | undefined;
const seasonOne = (): GameState => (seasonOneCache ??= finishSeason(twoLeagueCareer(SEED)));
/**
 * CONTROLLED: the same season, with a scouting dossier opened on every foreign senior. The scouting module creates a
 * dossier the first time anyone looks; this only does that look up front, so the dossier can be compared after a move.
 */
const withDossiers = (s0: GameState): GameState => {
  const s = structuredClone(s0);
  for (const p of foreignSeniors(s)) dossier(s, p.id);
  return s;
};

/**
 * Natural career to the second window (day 168 on), with a foreign player who has already played this season
 * for his foreign club. The manager's purchase is the ordinary command, at the seller's floor.
 */
let midCache: { s: GameState; bid: Bid; pid: string; oldClub: string } | undefined;
const midSeason = () => (midCache ??= (() => {
  let s = twoLeagueCareer(SEED);
  while (s.day < 168) s = playMatch(s);
  expect(windowOpen(s)).toBe(true);
  const deal = firstBid(s, ['completed'], (p) => !!seasonLineAbroad(s, p, s.season)?.apps);
  return { s: deal.s, bid: deal.bid, pid: deal.p.id, oldClub: deal.p.clubId! };
})());

test('immediate move in the open window: same person, one debit, one equal credit, one transfer row', () => {
  const s0 = withDossiers(seasonOne());
  const { s, bid, p: old } = firstBid(s0, ['completed'], (p) => !!seasonLineAbroad(s0, p, 0)?.apps);
  const id = old.id;
  const after = s.people[id];
  expect(after.id).toBe(id);
  expect(after.nat).toBe(old.nat);
  expect(after.discoveredBy).toBe(old.discoveredBy);
  expect(after.trainingDays).toEqual(old.trainingDays);
  expect(s0.dossiers[id]).toBeDefined();
  expect(s.dossiers[id]).toEqual(s0.dossiers[id]);
  expect(after.seasons.filter((l) => l.season < s.season)).toEqual(old.seasons);
  expect(after.clubId).toBe(ME(s));
  expect(after.squad).toBe('senior');
  expect(after.league).toBeUndefined();
  expect(after.contract).toEqual({ wage: bid.wage, until: s.season + 3 });
  expect(bid.status).toBe('completed');

  // Money: one debit to the buyer and one equal credit to the seller, and nothing else for this bid.
  const debit = txnsFor(s, `fee:${bid.id}`), credit = txnsFor(s, `sale:${bid.id}`);
  expect(debit).toHaveLength(1);
  expect(credit).toHaveLength(1);
  expect(debit[0].clubId).toBe(ME(s));
  expect(debit[0].amount).toBe(-bid.fee);
  expect(credit[0].clubId).toBe(old.clubId);
  expect(credit[0].amount).toBe(bid.fee);
  expect(s.txns.filter((t) => t.key.endsWith(bid.id))).toHaveLength(2);

  // One transfer row, from the foreign club to the manager's club, for the price paid.
  expect(s.transfers.filter((t) => t.personId === id)).toEqual([{ day: s.day, personId: id, from: old.clubId, to: ME(s), fee: bid.fee }]);
  expect(crossings(s)).toEqual([]);
});

test('the same bid cannot be made twice, and the refused command leaves the state untouched', () => {
  const s0 = seasonOne();
  const { s, p } = firstBid(s0, ['completed'], (x) => !!seasonLineAbroad(s0, x, 0)?.apps);
  const before = serialize(s);
  const again = dispatch(s, { type: 'bid', personId: p.id, fee: sellerFloor(s, s.people[p.id]), wage: bidWage(s, s.people[p.id]) });
  expect(again.error).toBeTruthy();
  expect(again.state).toBe(s);
  expect(serialize(s)).toBe(before);
  expect(txnsFor(s, `fee:${s.bids.at(-1)!.id}`)).toHaveLength(1);
});

test('the moved player survives a save round trip unchanged', () => {
  const { s } = firstBid(seasonOne(), ['completed'], (x) => !!seasonLineAbroad(seasonOne(), x, 0)?.apps);
  const text = serialize(s);
  expect(serialize(parseSave(text))).toBe(text);
});

test('agreed outside the window: one hold, and a twin reloaded through settlement stays identical and pays once', { timeout: 60_000 }, () => {
  let live = twoLeagueCareer(SEED);
  while (live.day < 36) live = playMatch(live);
  expect(windowOpen(live)).toBe(false);
  const deal = firstBid(live, ['agreed']);
  live = deal.s;
  const { bid } = deal;
  const p = live.people[bid.personId];
  expect(bid.reason).toMatch(/completes when the window opens/);
  expect(p.clubId).toBe(bid.seller);
  expect(abroad(live, p.clubId)).toBe(true);
  expect(p.league).toBe(foreignLeague(live).id);
  // One hold: the fee and the place are reserved once, by this deal alone.
  expect(commitments(live, ME(live))).toMatchObject({ fees: bid.fee, places: 1 });
  expect(txnsFor(live, `fee:${bid.id}`)).toHaveLength(0);
  expect(live.transfers.some((t) => t.personId === p.id)).toBe(false);

  let twin = parseSave(serialize(live));
  expect(serialize(twin)).toBe(serialize(live));
  for (let guard = 0; guard < 40 && live.bids.find((x) => x.id === bid.id)!.status === 'agreed'; guard++) {
    live = playMatch(live);
    twin = playMatch(twin);
    expect(serialize(twin), `day ${live.day}`).toBe(serialize(live));
  }
  expect(live.bids.find((x) => x.id === bid.id)!.status).toBe('completed');
  expect(txnsFor(live, `fee:${bid.id}`)).toHaveLength(1);
  expect(txnsFor(live, `sale:${bid.id}`)).toHaveLength(1);
  expect(live.transfers.filter((t) => t.personId === p.id)).toHaveLength(1);
  expect(live.people[p.id].clubId).toBe(ME(live));
  expect(commitments(live, ME(live))).toEqual({ fees: 0, wages: 0, places: 0 });
  expect(serialize(parseSave(serialize(live)))).toBe(serialize(live));
});

test('agreed late in a season and settled after the rollover: still one payment, and the twin stays identical', { timeout: 60_000 }, () => {
  let live = twoLeagueCareer(SEED);
  while (live.day < 240) live = playMatch(live);
  const deal = firstBid(live, ['agreed']);
  live = deal.s;
  const bidId = deal.bid.id;
  const pid = deal.p.id;
  let twin = parseSave(serialize(live));
  while (nextFixture(live)) {
    live = playMatch(live);
    twin = playMatch(twin);
    expect(serialize(twin)).toBe(serialize(live));
  }
  live = fullSeasonEnd(live);
  twin = fullSeasonEnd(twin);
  expect(live.season).toBe(1);
  expect(serialize(twin)).toBe(serialize(live));
  // Settlement is due when the window opens in season 1. Each step is checked for a second payment.
  for (let guard = 0; guard < 40 && live.bids.find((x) => x.id === bidId)!.status === 'agreed'; guard++) {
    live = playMatch(live);
    twin = playMatch(twin);
    expect(serialize(twin)).toBe(serialize(live));
    expect(txnsFor(live, `fee:${bidId}`).length).toBeLessThanOrEqual(1);
  }
  expect(live.bids.find((x) => x.id === bidId)!.status).toBe('completed');
  expect(txnsFor(live, `fee:${bidId}`)).toHaveLength(1);
  expect(txnsFor(live, `sale:${bidId}`)).toHaveLength(1);
  expect(live.transfers.filter((t) => t.personId === pid)).toHaveLength(1);
  expect(serialize(parseSave(serialize(live)))).toBe(serialize(live));
});

test('refusals move no money: a low fee, and a low wage that pauses talks for seven days', () => {
  const s0 = seasonOne();
  const sellable = foreignSeniors(s0).filter((x) => !sellError(s0, x));
  const p = sellable[0];
  const cash = cashOf(s0);
  const txns = s0.txns.length;

  // Fee under the seller's floor: recorded as rejected, nothing paid, nothing held.
  const low = dispatch(s0, { type: 'bid', personId: p.id, fee: sellerFloor(s0, p) - 1, wage: bidWage(s0, p) });
  expect(low.error).toBeNull();
  expect(low.state.bids.at(-1)!.status).toBe('rejected');
  expect(cashOf(low.state)).toBe(cash);
  expect(low.state.txns).toHaveLength(txns);
  expect(low.state.people[p.id].clubId).toBe(p.clubId);
  expect(commitments(low.state, ME(low.state))).toEqual(commitments(s0, ME(s0)));

  // Wage under the player's own figure, with a rival of the same role who is not much better, so the wage is what is tested.
  const rival = (x: Person) => members(s0, ME(s0), 'senior').some((m) => m.role === x.role && ovr(m) >= ovr(x) + 6);
  const target = sellable.find((x) => x.id !== p.id && !rival(x))!;
  const cheap = dispatch(s0, { type: 'bid', personId: target.id, fee: sellerFloor(s0, target), wage: bidWage(s0, target) - 5000 });
  expect(cheap.error).toBeNull();
  expect(cheap.state.bids.at(-1)!.status).toBe('rejected');
  expect(cashOf(cheap.state)).toBe(cash);
  expect(cheap.state.people[target.id].clubId).toBe(target.clubId);
  expect(retryDay(cheap.state, target.id)).not.toBeNull();
  const paused = dispatch(cheap.state, { type: 'bid', personId: target.id, fee: sellerFloor(s0, target), wage: bidWage(s0, target) });
  expect(paused.error).toMatch(/not ready to talk terms/);
  expect(paused.state).toBe(cheap.state);
  // The pause is seven days: on the day it ends the rule no longer holds. A read of the same rule, not a bid.
  const refusedOn = cheap.state.cooldowns[`wage:${target.id}`];
  expect(retryDay({ ...cheap.state, day: refusedOn + 6 }, target.id)).not.toBeNull();
  expect(retryDay({ ...cheap.state, day: refusedOn + 7 }, target.id)).toBeNull();
});

test('failed settlement: the seller loses cover, the squad is full, or the fee is no longer funded: no money moves and the hold is released', { timeout: 60_000 }, () => {
  let base = twoLeagueCareer(SEED);
  while (base.day < 36) base = playMatch(base);
  const closed = firstBid(base, ['agreed']);
  const { bid } = closed;
  const pid = bid.personId;

  // Each failure is a CONTROLLED fixture: one thing the settlement checks is changed after the deal is agreed.
  const failure = (label: string, damage: (s: GameState) => void, reason: RegExp) => {
    const live = structuredClone(closed.s);
    damage(live);
    const txns = live.txns.length;
    // Ticks only, to the day the window opens: the settlement sees the damage before any round can repair it.
    advanceTo(live, 168);
    const done = live.bids.find((x) => x.id === bid.id)!;
    expect(done.status, label).toBe('withdrawn');
    expect(done.reason, label).toMatch(reason);
    expect(live.people[pid].clubId, label).toBe(bid.seller);
    expect(live.transfers.some((t) => t.personId === pid), label).toBe(false);
    expect(txnsFor(live, `fee:${bid.id}`), label).toHaveLength(0);
    expect(txnsFor(live, `sale:${bid.id}`), label).toHaveLength(0);
    expect(live.txns.slice(txns).filter((t) => t.kind === 'transfer'), label).toHaveLength(0);
    expect(commitments(live, ME(live)).fees, label).toBe(0);
    expect(commitments(live, ME(live)).places, label).toBe(0);
  };

  failure('seller cover', (s) => {
    // The seller keeps only the cover its line needs with this player counted, so releasing him leaves the line short.
    const line = ROLE_LINE[s.people[pid].role];
    const others = members(s, bid.seller, 'senior').filter((x) => x.id !== pid && ROLE_LINE[x.role] === line);
    for (const x of others.slice(COVERAGE[line] - 1)) x.squad = 'academy';
    expect(lineCounts(members(s, bid.seller, 'senior'))[line]).toBeLessThanOrEqual(COVERAGE[line]);
  }, /short of cover|need the cover|Temporary cover/);

  failure('squad full', (s) => {
    // The manager's senior squad is brought to its maximum by moving academy members up, after the place was agreed.
    for (const x of members(s, ME(s), 'academy')) {
      if (members(s, ME(s), 'senior').length >= SENIOR_MAX) break;
      x.squad = 'senior';
    }
    expect(members(s, ME(s), 'senior').length).toBe(SENIOR_MAX);
  }, /no squad place/);

  failure('fee no longer funded', (s) => {
    // The manager's board money falls below the fee after agreeing.
    s.clubs[ME(s)].board = 0;
    expect(spendable(s, ME(s), 0, bid.id).fee).toBe(0);
  }, /fund the fee/);
});

test('midseason move in the second window: both clubs keep their season lines, one appearance per round, 52 wage payments per club', { timeout: 60_000 }, () => {
  const { s, pid, oldClub } = midSeason();
  const season = s.season;
  const before = seasonLineAbroad(s, s.people[pid], season)!;
  expect(before.apps).toBeGreaterThan(0);
  expect(s.people[pid].clubId).toBe(ME(s));

  const live = finishSeason(s);
  const person = live.people[pid];
  const atOld = person.seasons.find((l) => l.season === season && l.clubId === oldClub);
  const atNew = person.seasons.find((l) => l.season === season && l.clubId === ME(live));
  expect(atOld).toBeDefined();
  expect(atOld).toMatchObject({ apps: before.apps, minutes: before.minutes, goals: before.goals, clubId: oldClub });
  expect(atNew).toBeDefined();
  expect(appearancesPerRound(live, pid)).toBeLessThanOrEqual(1);

  // A weekly wage payment for every club in the season that has just finished, the moved player's clubs included.
  for (const c of Object.keys(live.clubs)) {
    const wages = live.txns.filter((t) => t.kind === 'wages' && t.clubId === c && t.day >= season * YEAR && t.day < (season + 1) * YEAR);
    expect(wages.length, c).toBe(52);
    expect(new Set(wages.map((t) => t.key)).size, c).toBe(52);
  }
  expect(crossings(live)).toEqual([]);
  expect(serialize(parseSave(serialize(live)))).toBe(serialize(live));
});

test('development is credited at most one day per day; the title follows 25% of minutes at the champion', { timeout: 60_000 }, () => {
  const { s, pid, oldClub } = midSeason();
  const credited = (x: Person) => Object.values(x.trainingDays).reduce((t, n) => t + n, 0);
  const start = credited(s.people[pid]);
  const live = finishSeason(s);
  // One credit per day at most, and the credits cannot outrun the calendar that has passed.
  const gained = credited(live.people[pid]) - start;
  expect(gained).toBeGreaterThanOrEqual(0);
  expect(gained).toBeLessThanOrEqual(live.day - s.day);

  // A champion's line carries the title exactly when it has 25% of 14 x 90 minutes, for every league.
  const champions = [live.history.at(-1)!.champion, foreignLeague(live).history.at(-1)!.champion];
  for (const champ of champions) for (const x of Object.values(live.people)) for (const l of x.seasons) {
    if (l.season !== live.season - 1 || l.clubId !== champ) continue;
    expect(!!l.title, `${x.id} at ${champ}`).toBe(l.minutes >= 0.25 * 14 * 90);
  }
  const oldLine = live.people[pid].seasons.find((l) => l.season === live.season - 1 && l.clubId === oldClub);
  expect(oldLine).toBeDefined();
  expect(!!oldLine!.title).toBe(oldLine!.minutes >= 0.25 * 14 * 90 && foreignLeague(live).history.at(-1)!.champion === oldClub);
});

test('awards in this career name him in one league (not a guarantee: each league judges its own matches); the Iberian top scorer is the scorer with the most goals at Iberian clubs', { timeout: 60_000 }, () => {
  const { s, pid } = midSeason();
  const live = finishSeason(s);
  const season = live.season - 1;
  for (const kind of ['player', 'youth'] as const) {
    const hits = live.awards.filter((a) => a.season === season && a.kind === kind && a.candidates.some((c) => c.personId === pid));
    expect(hits.length, kind).toBeLessThanOrEqual(1);
  }
  const league = foreignLeague(live);
  const clubs = new Set(league.clubIds);
  const ranked = Object.values(live.people)
    .map((x) => ({ id: x.id, goals: x.seasons.filter((l) => l.season === season && clubs.has(l.clubId)).reduce((t, l) => t + l.goals, 0) }))
    .sort((a, b) => b.goals - a.goals || a.id.localeCompare(b.id));
  const top = league.history.at(-1)!.topScorer;
  if (ranked[0].goals > 0) expect(top?.personId).toBe(ranked[0].id);
});

test('CONTROLLED: a player who scored most at Iberian clubs is that league\'s top scorer, though he now plays for the manager', { timeout: 60_000 }, () => {
  const { s, pid } = midSeason();
  const c = structuredClone(s);
  // Controlled: his Iberian goals this season are raised so that he leads the league. Nothing else is touched.
  seasonLineAbroad(c, c.people[pid], c.season)!.goals += 40;
  const live = finishSeason(c);
  const season = live.season - 1;
  const league = foreignLeague(live);
  const abroadGoals = live.people[pid].seasons.filter((l) => l.season === season && abroad(live, l.clubId)).reduce((t, l) => t + l.goals, 0);
  expect(league.history.at(-1)!.topScorer?.personId).toBe(pid);
  expect(league.history.at(-1)!.topScorer!.goals).toBe(abroadGoals);
});

test('debut milestone once at the new club, and the old club debut kept', { timeout: 60_000 }, () => {
  const { s, pid, oldClub } = midSeason();
  const live = finishSeason(s);
  const me = ME(live);
  const debuts = live.milestones.filter((m) => m.type === 'debut' && m.personId === pid);
  const atNew = debuts.filter((m) => m.clubId === me);
  const atOld = debuts.filter((m) => m.clubId === oldClub);
  // A debut recorded before the seed's career started (-1) makes no milestone; the old entry must be as it was.
  const oldDebut = s.people[pid].debut[oldClub];
  expect(live.people[pid].debut[oldClub]).toBe(oldDebut);
  expect(atOld).toHaveLength(oldDebut === -1 ? 0 : 1);
  expect(atNew.length).toBeLessThanOrEqual(1);
  expect(new Set(debuts.map((m) => m.id)).size).toBe(debuts.length);
  // A debut at the new club is recorded exactly when he has played a match for it.
  const playedForMe = live.people[pid].seasons.some((l) => l.clubId === me && l.apps > 0);
  expect(atNew).toHaveLength(playedForMe ? 1 : 0);
  expect(live.people[pid].debut[me] !== undefined).toBe(playedForMe);
});

test('renew: an expiring contract at the new club is renewed through the command, and the save reloads', { timeout: 60_000 }, () => {
  const { s, pid } = midSeason();
  // CONTROLLED: the contract is set to expire this season, the state a renewal is made from.
  const c = structuredClone(s);
  c.people[pid].contract = { wage: c.people[pid].contract!.wage, until: c.season };
  const out = dispatch(c, { type: 'renew', personId: pid });
  expect(out.error).toBeNull();
  expect(out.state.people[pid].contract!.until).toBe(c.season + 2);
  expect(serialize(parseSave(serialize(out.state)))).toBe(serialize(out.state));
});

test('release frees him in the domestic market, and Iberian clubs never sign him over several seasons', { timeout: 120_000 }, () => {
  const { s, pid } = midSeason();
  const rel = dispatch(s, { type: 'release', personId: pid });
  expect(rel.error).toBeNull();
  let live = rel.state;
  expect(live.people[pid].clubId).toBeNull();
  expect(marketOf(live.people[pid])).toBe(DOMESTIC);
  for (let season = 0; season < 3; season++) {
    live = finishSeason(live);
    live = parseSave(serialize(live));
    expect(crossings(live), `season ${season}`).toEqual([]);
    const abroadSigning = live.transfers.filter((t) => t.personId === pid && abroad(live, t.to));
    expect(abroadSigning, `season ${season}`).toEqual([]);
    if (live.people[pid].clubId) expect(abroad(live, live.people[pid].clubId)).toBe(false);
  }
});

test('CONTROLLED: resale to a domestic club, then retirement, with a save reload between', { timeout: 60_000 }, () => {
  const { s, pid } = midSeason();
  // CONTROLLED: an open offer from a domestic club is put in place, and the manager accepts it through the command.
  const c = structuredClone(s);
  const buyer = c.fixtureClubs.find((x) => x !== ME(c))!;
  const offer: Bid = {
    id: `b${++c.serial}`, day: c.day, deadline: c.day + 10, personId: pid, buyer, seller: ME(c), fee: 1_000_00, wage: bidWage(c, c.people[pid]),
    countered: false, status: 'open', reason: 'Controlled offer', dossier: { estimate: 0, appeal: 0, standing: 0, market: 0 },
  };
  c.bids.push(offer);
  const sold = dispatch(c, { type: 'answerBid', bidId: offer.id, answer: 'accept' });
  expect(sold.error).toBeNull();
  let live = parseSave(serialize(sold.state));
  expect(live.bids.find((x) => x.id === offer.id)!.status).toBe('completed');
  expect(live.people[pid].clubId).toBe(buyer);
  expect(marketOf(live.people[pid])).toBe(DOMESTIC);
  expect(live.transfers.filter((t) => t.personId === pid).at(-1)).toMatchObject({ from: ME(s), to: buyer, fee: 1_000_00 });

  // CONTROLLED: aged past the top retirement band, so the next season end retires him.
  live.people[pid].born = live.day - 40 * YEAR;
  live = finishSeason(live);
  const retired = live.milestones.find((m) => m.type === 'retired' && m.personId === pid);
  expect(retired).toBeDefined();
  expect(live.people[pid].squad).toBe('retired');
  expect(crossings(parseSave(serialize(live)))).toEqual([]);
});

test('tampered saves are refused: a missing bid, a missing ledger side, a foreign season line with no move, an AI crossing, an open cross bid, a double appearance', { timeout: 60_000 }, () => {
  const { s } = midSeason();
  const clean = JSON.parse(serialize(s)) as GameState;
  expect(parseSave(JSON.stringify(clean)).season).toBe(s.season);
  const moved = clean.transfers.find((t) => t.to === clean.userClub && abroad(clean, t.from))!;
  const bid = clean.bids.find((b) => b.personId === moved.personId && b.status === 'completed')!;
  const refused = (label: string, edit: (x: GameState) => void, text: RegExp) => {
    const x = JSON.parse(JSON.stringify(clean)) as GameState;
    edit(x);
    expect(() => parseSave(JSON.stringify(x)), label).toThrow(text);
  };
  const untouched = (x: GameState) => Object.values(x.people).find((q) => q.league === undefined && q.clubId && q.id !== moved.personId && !q.temporary)!;
  const foreignNotMoved = (x: GameState) => Object.values(x.people).find((q) => q.league && q.squad === 'senior' && abroad(x, q.clubId) && q.id !== moved.personId)!;

  refused('the transfer row without its bid', (x) => { x.bids = x.bids.filter((b) => b.id !== bid.id); }, /move between leagues without a transfer/);
  refused('the buyer ledger side removed', (x) => { delete x.done[`txn:fee:${bid.id}`]; }, /unpaid transfer/);
  refused('the seller ledger side removed', (x) => { delete x.done[`txn:sale:${bid.id}`]; }, /unpaid transfer/);
  refused('a foreign season line with no move', (x) => {
    untouched(x).seasons.push({ ...emptyLine(0, foreignLeague(x).clubIds[0]) });
  }, /history from a league never played in/);
  refused('an AI club crossing: a foreign player sent to a domestic club with no bid', (x) => {
    const p = foreignNotMoved(x);
    const t: Transfer = { day: x.day, personId: p.id, from: p.clubId, to: x.fixtureClubs.find((c) => c !== x.userClub)!, fee: 0 };
    x.transfers.push(t);
  }, /move between leagues without a transfer/);
  refused('an open bid across leagues', (x) => {
    const p = foreignNotMoved(x);
    x.bids.push({ ...bid, id: `b${++x.serial}`, personId: p.id, buyer: x.userClub, seller: p.clubId!, status: 'open' });
  }, /deal across leagues/);
  refused('a double appearance in one round', (x) => {
    const fixtures = x.fixtures.filter((f) => f.result && f.season === x.season);
    const f = fixtures.find((q) => abroad(x, q.home) || abroad(x, q.away))!;
    const other = fixtures.find((q) => q !== f && q.round === f.round && !abroad(x, q.home) && !abroad(x, q.away))!;
    other.result!.players.push({ ...f.result!.players[0], clubId: other.home });
  }, /two appearances in one round/);
});

test('over several seasons with no purchase, nothing crosses the border and each save reloads', { timeout: 60_000 }, () => {
  let s = twoLeagueCareer(3);
  for (let season = 0; season < 3; season++) {
    s = finishSeason(s);
    expect(crossings(s), `season ${season}`).toEqual([]);
    expect(serialize(parseSave(serialize(s))), `season ${season}`).toBe(serialize(s));
  }
  expect(s.season).toBe(3);
  expect(s.transfers.filter((t) => t.from && t.to && abroad(s, t.from) !== abroad(s, t.to))).toEqual([]);
});

test('ordinary career: no foreign concepts at all, before or after a season', { timeout: 60_000 }, () => {
  let s = createCareer(SEED);
  expect(s.leagues).toBeUndefined();
  expect(s.fixtureMode).toBeUndefined();
  expect(leagueIds(s)).toEqual([DOMESTIC]);
  expect(Object.values(s.people).some((p) => p.league !== undefined)).toBe(false);
  expect(s.fixtures.some((f) => f.competition !== undefined)).toBe(false);
  expect(s.awards.some((a) => a.competition !== undefined)).toBe(false);
  s = finishSeason(s);
  const text = serialize(s);
  expect(text).not.toMatch(/"leagues":/);
  expect(text).not.toMatch(/"competition":/);
  expect(text).not.toMatch(/"league":/);
  expect(serialize(parseSave(text))).toBe(text);
  expect(s.bids.every((b) => s.fixtureClubs.includes(b.buyer) && s.fixtureClubs.includes(b.seller))).toBe(true);
});

test('each side of this season\'s payment must be in the ledger once, for the right amount, club and day', { timeout: 60_000 }, () => {
  const sides = (s: GameState, label: string) => {
    const moved = s.transfers.find((t) => t.to === s.userClub && abroad(s, t.from))!;
    const bid = s.bids.find((b) => b.personId === moved.personId && b.status === 'completed')!;
    expect(parseSave(serialize(s)).season, label).toBe(s.season);
    for (const key of [`fee:${bid.id}`, `sale:${bid.id}`]) {
      const at = s.txns.findIndex((t) => t.key === key);
      const edits: [string, (x: GameState) => void][] = [
        ['removed', (x) => { x.txns.splice(at, 1); }],
        ['one penny', (x) => { x.txns[at].amount = Math.sign(x.txns[at].amount); }],
        ['reversed', (x) => { x.txns[at].amount = -x.txns[at].amount; }],
        ['duplicated', (x) => { x.txns.push({ ...x.txns[at] }); }],
        ['another club', (x) => { x.txns[at].clubId = x.fixtureClubs.find((c) => c !== x.txns[at].clubId)!; }],
        ['another day', (x) => { x.txns[at].day -= 1; }],
      ];
      for (const [what, edit] of edits) {
        const x = JSON.parse(serialize(s)) as GameState;
        edit(x);
        expect(() => parseSave(JSON.stringify(x)), `${label}: ${key} ${what}`).toThrow(/unpaid transfer/);
      }
    }
  };
  sides(midSeason().s, 'immediate');

  // Agreed late in one season, paid in the next, then folded away by the rollover after that.
  let s = twoLeagueCareer(SEED);
  while (s.day < 240) s = playMatch(s);
  s = firstBid(s, ['agreed']).s;
  s = finishSeason(s);
  while (!s.transfers.some((t) => t.to === s.userClub && abroad(s, t.from))) s = playMatch(s);
  sides(s, 'queued across the changeover');
  const bought = s.bids.find((b) => b.buyer === s.userClub && abroad(s, b.seller) && b.status === 'completed')!;
  // The ledger keeps the last finished season, so two changeovers fold these rows away.
  const later = finishSeason(finishSeason(s));
  expect(later.txns.some((t) => t.key === `fee:${bought.id}` || t.key === `sale:${bought.id}`)).toBe(false);
  expect(parseSave(serialize(later)).season).toBe(later.season);
});
