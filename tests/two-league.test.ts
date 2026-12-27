// Two-league test world (TEST FIXTURE): the manager's league beside one invented league abroad that shares the calendar
// but never trades, signs, bids or scouts across the border. Every check here reads state; none rolls dice.
import { expect, test } from 'vitest';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, playMatch } from './helpers';
import { nextFixture, rollover, seasonComplete } from '../src/sim/season';
import { DOMESTIC, leagueOf, marketOf } from '../src/sim/leagues';
import { NewerSaveError, parseSave, SaveError, serialize } from '../src/sim/save';
import { FIXTURE_SCHEMA, SCHEMA } from '../src/sim/generate';
import { dossier } from '../src/sim/scout';
import { YEAR } from '../src/sim/rules';
import type { Fixture, GameState, Person } from '../src/sim/types';

const SEED = 1;
const ABROAD = /another league/;

const same = (a: GameState, b: GameState): boolean => serialize(a) === serialize(b);
const pick = <T>(record: Record<string, T>, keys: string[]): Record<string, T> => Object.fromEntries(keys.map((k) => [k, record[k]]));

/** One season of the seed-1 world, played once and shared by the read-only checks. */
let seasonOne: GameState | undefined;
const oneSeason = (): GameState => (seasonOne ??= fullSeason(twoLeagueCareer(SEED)));

/** Every club that has a place in either league. */
const everyClub = (s: GameState): string[] => [...s.fixtureClubs, ...s.leagues!.flatMap((l) => l.clubIds)];

/** Anything that would prove a league has leaked into another. Empty while the market is closed. */
function leaks(s: GameState): string[] {
  const out: string[] = [];
  const league = (clubId: string | null | undefined): string | undefined => (clubId ? leagueOf(s, clubId) : undefined);
  for (const t of s.transfers) {
    const p = s.people[t.personId];
    for (const c of [t.from, t.to]) if (c && league(c) !== marketOf(p)) out.push(`transfer ${t.personId} via ${c}`);
  }
  for (const b of s.bids) {
    const p = s.people[b.personId];
    for (const c of [b.buyer, b.seller]) if (league(c) !== marketOf(p)) out.push(`bid ${b.id} ${c} for ${b.personId}`);
  }
  for (const x of s.signings ?? []) if (league(x.clubId) !== marketOf(s.people[x.personId])) out.push(`signing ${x.id}`);
  for (const p of Object.values(s.people)) {
    for (const l of p.seasons) if (league(l.clubId) !== marketOf(p)) out.push(`season line ${p.id} ${l.season} ${l.clubId}`);
  }
  for (const m of s.milestones) if (m.clubId && league(m.clubId) !== marketOf(s.people[m.personId])) out.push(`milestone ${m.id} ${m.clubId}`);
  for (const e of s.emergencies) if (league(e.clubId) !== marketOf(s.people[e.personId])) out.push(`emergency ${e.personId} ${e.clubId}`);
  for (const a of s.awards) for (const c of a.candidates) if (league(c.clubId) !== (a.competition ?? DOMESTIC)) out.push(`award ${a.id} ${c.personId}`);
  return out;
}

test('opening: the domestic world is the ordinary career, and a second league is added beside it', () => {
  const ordinary = createCareer(SEED);
  const s = twoLeagueCareer(SEED);
  expect(s.fixtureMode).toBe('two-league');
  expect(s.schema).toBe(FIXTURE_SCHEMA);
  expect(s.leagues).toHaveLength(1);
  const [league] = s.leagues!;
  expect(league.id).toBe('iberia');
  expect(league.clubIds).toHaveLength(8);
  expect(s.fixtureClubs).toEqual(ordinary.fixtureClubs);
  expect(s.userClub).toBe(ordinary.userClub);
  expect(s.season).toBe(ordinary.season);
  expect(s.day).toBe(ordinary.day);

  // Same clubs, same people and same schedule as createCareer(seed), once the foreign additions are set aside.
  const domestic = Object.values(s.people).filter((p) => p.league === undefined);
  expect(Object.fromEntries(domestic.map((p) => [p.id, p]))).toEqual(ordinary.people);
  expect(pick(s.clubs, s.fixtureClubs)).toEqual(pick(ordinary.clubs, ordinary.fixtureClubs));
  expect(pick(s.lots, s.fixtureClubs)).toEqual(pick(ordinary.lots, ordinary.fixtureClubs));
  expect(s.fixtures.filter((f) => f.competition === undefined)).toEqual(ordinary.fixtures);
  expect(s.dossiers).toEqual(ordinary.dossiers);

  // Two leagues of 56 matches each, on the same 14 match days.
  const abroad = s.fixtures.filter((f) => f.competition === league.id);
  const home = s.fixtures.filter((f) => f.competition === undefined);
  expect(abroad).toHaveLength(56);
  expect(home).toHaveLength(56);
  expect(s.fixtures).toHaveLength(112);
  const days = (fx: Fixture[]) => [...new Set(fx.map((f) => f.day))].sort((a, b) => a - b);
  expect(days(home)).toHaveLength(14);
  expect(days(abroad)).toEqual(days(home));
  expect(new Set(s.fixtures.map((f) => f.round)).size).toBe(14);
  for (const f of s.fixtures) expect(f.result).toBeNull();

  // Seven home and seven away for every club, in its own league and nowhere else.
  const mine = (fx: Fixture[], clubs: string[]) => {
    for (const c of clubs) {
      expect(fx.filter((f) => f.home === c), c).toHaveLength(7);
      expect(fx.filter((f) => f.away === c), c).toHaveLength(7);
    }
  };
  mine(home, s.fixtureClubs);
  mine(abroad, league.clubIds);
  const domesticSet = new Set(s.fixtureClubs), abroadSet = new Set(league.clubIds);
  for (const f of home) expect(domesticSet.has(f.home) && domesticSet.has(f.away), f.id).toBe(true);
  for (const f of abroad) expect(abroadSet.has(f.home) && abroadSet.has(f.away), f.id).toBe(true);

  // The two leagues do not share a pairing pattern: the same positions meet in a different order.
  const index = (fx: Fixture[], clubs: string[]) => fx.map((f) => [clubs.indexOf(f.home), clubs.indexOf(f.away)]);
  expect(index(abroad, league.clubIds)).not.toEqual(index(home, s.fixtureClubs));
  const firstRound = (fx: Fixture[], clubs: string[]) => index(fx.filter((f) => f.round === 0), clubs).map((p) => p.join('-')).sort();
  expect(firstRound(abroad, league.clubIds)).not.toEqual(firstRound(home, s.fixtureClubs));
});

test('one season: a champion, awards, prizes and history for each league, with nothing shared', () => {
  const s = oneSeason();
  expect(s.season).toBe(1);
  const [league] = s.leagues!;
  const abroad = new Set(league.clubIds), home = new Set(s.fixtureClubs);

  // Two champions, one per league.
  expect(s.history).toHaveLength(1);
  expect(league.history).toHaveLength(1);
  expect(home.has(s.history[0].champion)).toBe(true);
  expect(abroad.has(league.history[0].champion)).toBe(true);
  expect(league.history[0].season).toBe(0);
  expect(s.history[0].season).toBe(0);
  expect(league.history[0].table).toHaveLength(8);

  // Awards: a distinct id and candidate set per league, drawn only from that league.
  const ids = s.awards.map((a) => a.id);
  expect(new Set(ids).size).toBe(ids.length);
  const domesticAwards = s.awards.filter((a) => a.competition === undefined);
  const abroadAwards = s.awards.filter((a) => a.competition === league.id);
  expect(domesticAwards).toHaveLength(2);
  expect(abroadAwards).toHaveLength(2);
  expect(s.awards).toHaveLength(4);
  for (const a of domesticAwards) for (const c of a.candidates) expect(home.has(c.clubId)).toBe(true);
  for (const a of abroadAwards) for (const c of a.candidates) expect(abroad.has(c.clubId)).toBe(true);
  for (const a of s.awards) for (const w of a.winners) expect(marketOf(s.people[w])).toBe(a.competition ?? DOMESTIC);
  const sets = (list: typeof s.awards) => new Set(list.flatMap((a) => a.candidates.map((c) => c.personId)));
  for (const p of sets(abroadAwards)) expect(sets(domesticAwards).has(p)).toBe(false);

  // One prize posting for every club, and nothing paid twice.
  const prizes = s.txns.filter((t) => t.kind === 'prize' && t.key.startsWith('prize:0:'));
  expect(prizes).toHaveLength(16);
  expect(prizes.map((t) => t.clubId).sort()).toEqual(everyClub(s).sort());
  expect(new Set(prizes.map((t) => t.key)).size).toBe(16);

  // Nobody has season lines in both leagues, and no line is doubled.
  for (const p of Object.values(s.people)) {
    const inHome = p.seasons.some((l) => home.has(l.clubId)), inAbroad = p.seasons.some((l) => abroad.has(l.clubId));
    expect(inHome && inAbroad, p.id).toBe(false);
    const lines = p.seasons.map((l) => `${l.season}:${l.clubId}`);
    expect(new Set(lines).size, p.id).toBe(lines.length);
  }
  expect(leaks(s)).toEqual([]);

  // Nothing doubled elsewhere either.
  expect(new Set(s.milestones.map((m) => m.id)).size).toBe(s.milestones.length);
  expect(new Set(s.milestones.map((m) => [m.type, m.personId, m.clubId, m.day, m.text].join('|'))).size).toBe(s.milestones.length);
  expect(new Set(s.txns.map((t) => t.key)).size).toBe(s.txns.length);
  expect(new Set(s.fixtures.map((f) => f.id)).size).toBe(s.fixtures.length);
});

test('wages: 52 weekly payments per club per season, and a second rollover changes nothing', () => {
  const s = oneSeason();
  for (const c of everyClub(s)) {
    const wages = s.txns.filter((t) => t.kind === 'wages' && t.clubId === c && t.day < YEAR);
    expect(wages, c).toHaveLength(52);
    expect(new Set(wages.map((t) => t.key)).size, c).toBe(52);
  }
  const before = serialize(s);
  const again = structuredClone(s);
  rollover(again);
  expect(serialize(again) === before).toBe(true);
  // Ending the season again, through the command, is refused and returns the same state.
  const refused = dispatch(s, { type: 'endSeason', letContractsLapse: true });
  expect(refused.error).toBeTruthy();
  expect(refused.state).toBe(s);
});

test('reload: a twin through parseSave(serialize()) mid-season and after rollover stays byte-identical for three seasons', () => {
  let live = twoLeagueCareer(SEED);
  for (let i = 0; i < 3; i++) live = playMatch(live);
  let twin = parseSave(serialize(live));
  expect(same(twin, live)).toBe(true);
  const matched = (where: string) => expect(same(twin, live), where).toBe(true);
  for (let i = 0; i < 11; i++) {
    live = playMatch(live);
    twin = playMatch(twin);
    matched(`season 0 round ${i + 4}`);
  }
  live = fullSeasonEnd(live);
  twin = fullSeasonEnd(twin);
  matched('after rollover of season 0');
  // A second reload, this time after the rollover.
  twin = parseSave(serialize(twin));
  matched('reloaded after rollover');
  for (let season = 1; season < 3; season++) {
    for (let i = 0; i < 14; i++) {
      live = playMatch(live);
      twin = playMatch(twin);
      matched(`season ${season} round ${i + 1}`);
    }
    live = fullSeasonEnd(live);
    twin = fullSeasonEnd(twin);
    matched(`after rollover of season ${season}`);
  }
  expect(live.season).toBe(3);
  expect(twin.season).toBe(3);
}, 60_000);

test('closed market: over ten seasons nothing crosses the border, and foreign players cannot be signed or queued (a senior bid is not refused as abroad)', () => {
  let s = twoLeagueCareer(2);
  const [league] = s.leagues!;
  for (let year = 0; year < 10; year++) {
    s = fullSeason(s);
    expect(leaks(s), `after season ${year}`).toEqual([]);
  }
  expect(s.season).toBe(10);
  expect(s.day).toBe(10 * YEAR);
  // The foreign league kept playing its own calendar: ten champions and ten history rows.
  expect(league.history).toBeDefined();
  expect(s.leagues![0].history).toHaveLength(10);
  expect(s.history).toHaveLength(10);

  const foreignPool = Object.values(s.people).find((p) => p.squad === 'pool' && marketOf(p) === league.id)!;
  const foreignSenior = Object.values(s.people).find((p) => p.squad === 'senior' && marketOf(p) === league.id)!;
  expect(foreignPool).toBeDefined();
  expect(foreignSenior).toBeDefined();

  // Window open (first day of the season): bids, trial signings and academy signings are all refused.
  const refuse = (state: GameState, command: Parameters<typeof dispatch>[1], text: RegExp) => {
    const before = serialize(state);
    const out = dispatch(state, command);
    expect(out.error, JSON.stringify(command)).toMatch(text);
    expect(out.state).toBe(state);
    expect(serialize(state) === before).toBe(true);
  };
  // A contracted senior may now be bid for by the manager (see international-transfer.test.ts): not refused for being abroad.
  expect(dispatch(s, { type: 'bid', personId: foreignSenior.id, fee: 1 }).error ?? '').not.toMatch(ABROAD);
  refuse(s, { type: 'signTrial', personId: foreignPool.id, to: 'senior' }, ABROAD);
  refuse(s, { type: 'signTrial', personId: foreignPool.id, to: 'academy' }, ABROAD);

  // Window closed (after two rounds): queueing a foreign player is refused as well.
  const later = playMatch(playMatch(s));
  expect(later.day).toBeGreaterThan(36);
  const laterPool = Object.values(later.people).find((p) => p.squad === 'pool' && marketOf(p) === league.id)!;
  const laterSenior = Object.values(later.people).find((p) => p.squad === 'senior' && marketOf(p) === league.id)!;
  expect(dispatch(later, { type: 'bid', personId: laterSenior.id, fee: 1 }).error ?? '').not.toMatch(ABROAD);
  refuse(later, { type: 'signTrial', personId: laterPool.id, to: 'senior' }, ABROAD);
  expect(leaks(later)).toEqual([]);
}, 60_000);

test('scouting a foreign player: the report cites a real match and opponent, and no exact rating is shown', () => {
  let s = playMatch(twoLeagueCareer(SEED));
  const [league] = s.leagues!;
  const lastAbroad = s.fixtures.filter((f) => f.competition === league.id && f.result).at(-1)!;
  const m = lastAbroad.result!.players[0];
  const target = s.people[m.personId];
  expect(marketOf(target)).toBe(league.id);
  expect(target.squad).toBe('senior');

  const sent = dispatch(s, { type: 'scout', scoutId: s.scouts[0].id, personId: target.id, region: null });
  expect(sent.error).toBeNull();
  s = sent.state;
  const assignment = s.assignments.find((a) => a.personId === target.id)!;
  expect(assignment).toBeDefined();
  // The trip comes back during the next match interval, after which play goes on.
  s = playMatch(s);
  expect(s.assignments.some((a) => a.id === assignment.id)).toBe(false);

  const d = dossier(s, target.id);
  const report = d.observations.find((o) => o.source === assignment.id);
  expect(report).toBeDefined();
  // The opponent is a real club in the foreign league that met this player's club in the match they played.
  const abroadShorts = new Set(league.clubIds.map((c) => s.clubs[c].short));
  expect(abroadShorts.has(report!.opponent), report!.opponent).toBe(true);
  const game = s.fixtures.find((f) => f.competition === league.id && f.result && f.result.players.some((x) => x.personId === target.id))!;
  expect([game.home, game.away]).toContain(m.clubId);
  const other = game.home === m.clubId ? game.away : game.home;
  expect(s.clubs[other].short).toBe(report!.opponent);
  expect(report!.minutes).toBe(game.result!.players.find((x) => x.personId === target.id)!.minutes);
  expect(report!.note).toContain(report!.opponent);

  // The inbox names the same opponent.
  expect(s.inbox.some((x) => x.id === `in-${assignment.id}` && x.body.includes(report!.opponent))).toBe(true);

  // Estimates are ranges, never a single exact value. The dossier carries no ceiling field at all.
  const e = d.estimate!;
  expect(e.high - e.low).toBeGreaterThanOrEqual(2);
  expect(e.potHigh - e.potLow).toBeGreaterThanOrEqual(2);
  expect(d.attrs).not.toBeNull();
  expect(d.attrs!.some((v, i) => v !== target.skills[i])).toBe(true);
  expect(Object.keys(d)).not.toContain('ceiling');
});

test('save refusals: an ordinary save with league fields, a bad two-league save, and the same two-league save damaged in four ways', () => {
  const ordinary = JSON.parse(serialize(createCareer(SEED))) as Record<string, unknown>;
  expect(parseSave(JSON.stringify(ordinary)).seed).toBe(SEED);

  // Ordinary saves may not carry any league field.
  const people = (o: Record<string, unknown>) => Object.values(o.people as Record<string, Person>);
  const withLeague = { ...ordinary, leagues: [{ id: 'iberia', name: 'x', region: 'Iberia', clubIds: [], history: [] }] };
  const taggedPlayer = structuredClone(ordinary);
  people(taggedPlayer)[0].league = 'iberia';
  const taggedFixture = structuredClone(ordinary) as { fixtures: { competition?: string }[] };
  taggedFixture.fixtures[0].competition = 'iberia';
  for (const bad of [withLeague, taggedPlayer, taggedFixture]) {
    expect(() => parseSave(JSON.stringify(bad))).toThrow(SaveError);
    expect(() => parseSave(JSON.stringify(bad))).toThrow(/a second league/);
  }

  // A two-league save opens as it stands, and is refused when its numbering is not the test world's.
  const two = JSON.parse(serialize(twoLeagueCareer(SEED))) as Record<string, unknown>;
  expect(parseSave(JSON.stringify(two)).leagues).toHaveLength(1);
  for (const schema of [SCHEMA, FIXTURE_SCHEMA - 1, FIXTURE_SCHEMA + 1]) {
    expect(() => parseSave(JSON.stringify({ ...two, schema }))).toThrow(NewerSaveError);
  }

  // A fixture that pairs a club in one league with a club in the other.
  const cross = structuredClone(two) as { fixtures: Fixture[]; fixtureClubs: string[] };
  const abroadFixture = cross.fixtures.find((f) => f.competition === 'iberia')!;
  abroadFixture.away = cross.fixtureClubs[0];
  expect(() => parseSave(JSON.stringify(cross))).toThrow(/fixture across leagues/);

  // A player registered with a club in the other league.
  const registered = structuredClone(two) as { people: Record<string, Person>; fixtureClubs: string[] };
  const abroadPlayer = Object.values(registered.people).find((p) => p.league === 'iberia' && p.clubId !== null && p.squad === 'senior')!;
  abroadPlayer.clubId = registered.fixtureClubs[0];
  expect(() => parseSave(JSON.stringify(registered))).toThrow(/registration across leagues/);

  // Leagues out of step: the manager's league has played round one and the other has not.
  const stepped = playMatch(twoLeagueCareer(SEED));
  const stale = JSON.parse(serialize(stepped)) as { fixtures: Fixture[] };
  expect(stale.fixtures.filter((f) => f.competition === 'iberia' && f.result)).toHaveLength(4);
  for (const f of stale.fixtures) if (f.competition === 'iberia') f.result = null;
  expect(() => parseSave(JSON.stringify(stale))).toThrow(/leagues out of step/);

  // Control: the untouched mid-season save still opens and carries on.
  const reopened = parseSave(serialize(stepped));
  expect(reopened.day).toBe(stepped.day);
  expect(nextFixture(reopened)).toBeDefined();
  expect(seasonComplete(reopened)).toBe(false);
});

test('no fee is recorded against a player abroad, whose price would give away an unscouted rating', { timeout: 60_000 }, () => {
  let s = twoLeagueCareer(1);
  const abroad = () => s.milestones.filter((m) => m.type === 'transfer' && s.people[m.personId].league);
  for (let season = 0; season < 4 && !abroad().length; season++) {
    while (nextFixture(s)) s = playMatch(s);
    s = fullSeasonEnd(s);
  }
  expect(abroad().length).toBeGreaterThan(0);
  for (const m of abroad()) expect(m.text).not.toContain('£');
});

test('a queued signing or open bid across leagues is refused on load', () => {
  const s = twoLeagueCareer(1);
  const player = Object.values(s.people).find((p) => p.squad === 'pool' && p.league)!;
  s.signings = [{ id: `q${++s.serial}`, seq: s.serial, day: s.day, personId: player.id, clubId: s.userClub, fee: 0, wage: 50_000, status: 'queued', reason: 'edited' }];
  expect(() => parseSave(serialize(s))).toThrow(/across leagues/);
});

test('foreign honours name their league', { timeout: 60_000 }, () => {
  let s = twoLeagueCareer(1);
  while (nextFixture(s)) s = playMatch(s);
  s = fullSeasonEnd(s);
  const foreign = s.stories.filter((x) => x.type === 'award' && x.personId && s.people[x.personId].league);
  expect(foreign.length).toBeGreaterThan(0);
  for (const x of foreign) expect(x.headline).toContain(s.leagues![0].name);
});
