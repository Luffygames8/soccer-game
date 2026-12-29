import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playMatch, settle } from './helpers';
import { followUpError, regionLeads } from '../src/sim/scout';
import { NAMES } from '../src/sim/data';
import { parseSave, serialize } from '../src/sim/save';
import { MONEY } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const trip = (s: GameState, i = 0, region = 'Iberia') => must(s, { type: 'scout', scoutId: s.scouts[i].id, personId: null, region });
const desk = () => must(createCareer(1), { type: 'project', kind: 'desk', region: 'Iberia' });
/** Desk built, one search out, results in. */
const results = () => must(trip(desk()), { type: 'advance' });

test('a desk search can be followed up once, at the normal fee and six days', () => {
  const s = results(), [find] = s.finds!;
  expect([s.day, find.personIds.length]).toEqual([6, 2]);
  expect(s.dossiers[find.personIds[0]].observations).toHaveLength(1);
  const out = must(s, { type: 'followUp', findId: find.id, personId: find.personIds[0] });
  expect(out.assignments.at(-1)).toMatchObject({ scoutId: find.scoutId, personId: find.personIds[0], due: 12 });
  expect(s.clubs[s.userClub].cash - out.clubs[out.userClub].cash).toBe(MONEY.assignment);
  expect(out.finds).toEqual([]);
  expect(dispatch(out, { type: 'followUp', findId: find.id, personId: find.personIds[1] }).error).toBe('That search can no longer be followed up');
  let reported = out;
  while (reported.assignments.length) reported = must(settle(reported), { type: 'advance' });
  expect(reported.day).toBe(12);
  expect(reported.dossiers[find.personIds[0]].observations).toHaveLength(2);
});

test('no desk, another region, a busy scout or a signed player: no follow-up', () => {
  const plain = must(trip(createCareer(1)), { type: 'advance' });
  const [find] = plain.finds!;
  expect(followUpError(plain, find.id, find.personIds[0])).toMatch(/desk/);
  const away = must(trip(desk(), 0, 'Nordics'), { type: 'advance' });
  expect(followUpError(away, away.finds![0].id, away.finds![0].personIds[0])).toMatch(/desk/);
  const s = results(), [mine] = s.finds!;
  const sent = trip(s);
  expect(followUpError(sent, mine.id, mine.personIds[0])).toBe('That search can no longer be followed up');
  const taken = structuredClone(s);
  taken.people[mine.personIds[0]].squad = 'senior';
  expect(followUpError(taken, mine.id, mine.personIds[0])).toBe('No longer available to follow');
});

test('Play runs through results unless asked to stop', () => {
  expect(playMatch(trip(createCareer(1))).day).toBe(21);
  const s = must(trip(createCareer(1)), { type: 'pauseReports', value: true });
  const paused = must(settle(s), { type: 'play' });
  expect([paused.day, paused.finds!.length, paused.fixtures.some((f) => f.result)]).toEqual([7, 1, false]);
  const reloaded = parseSave(serialize(paused));
  expect(serialize(reloaded)).toBe(serialize(paused));
  expect(playMatch(reloaded).day).toBe(21);
});

test('two scouts back the same day make one pause, and nothing is spent or sent for you', () => {
  let s = must(createCareer(1), { type: 'pauseReports', value: true });
  s = trip(trip(s), 1, 'Nordics');
  const spent = (x: GameState) => x.txns.filter((t) => t.kind === 'scouting').length;
  const paused = must(settle(s), { type: 'play' });
  expect([paused.finds!.length, paused.assignments.length, spent(paused)]).toEqual([2, 0, spent(s)]);
});

test('results on match day hold the match, and an offer due then is not lost', () => {
  // Rules 10: no other club has business on these days, so only the offer under test is in play.
  let s = must({ ...createCareer(1), rules: 10 }, { type: 'pauseReports', value: true });
  s.day = 14;
  s = trip(s);
  const me = s.userClub, player = Object.values(s.people).find((p) => p.clubId === me && p.squad === 'senior')!;
  s.bids.push({ id: 'b-test', day: 14, personId: player.id, buyer: s.fixtureClubs.find((c) => c !== me)!, seller: me, fee: 1_000_000, wage: 1_000, status: 'open', deadline: 21, reason: 'test', countered: false, dossier: { estimate: 1, appeal: 1, standing: 1, market: 1 } });
  const paused = must(s, { type: 'play' });
  expect([paused.day, paused.fixtures.some((f) => f.result), paused.bids.find((b) => b.id === 'b-test')!.status]).toEqual([21, false, 'open']);
  expect(serialize(parseSave(serialize(paused)))).toBe(serialize(paused));
});

test('a search on the last day holds the season end once, and stays open to follow up', () => {
  let s = must(desk(), { type: 'pauseReports', value: true });
  s = must(s, { type: 'pauseReports', value: false });
  for (let i = 0; i < 14; i++) s = playMatch(s);
  s = trip(must(s, { type: 'pauseReports', value: true }));
  const paused = must(settle(s), { type: 'endSeason', letContractsLapse: true });
  expect([paused.season, paused.finds!.length, paused.day]).toEqual([0, 1, s.day + 6]);
  let next = paused;
  while (next.season === 0) next = must(settle(next), { type: 'endSeason', letContractsLapse: true });
  expect(next.finds).toHaveLength(1);
  expect(serialize(parseSave(serialize(next)))).toBe(serialize(next));
});

test('damaged search results are refused', () => {
  const good = serialize(results());
  const bad = (change: (x: any) => void) => { const x = JSON.parse(good); change(x); return () => parseSave(JSON.stringify(x)); };
  expect(bad((x) => { x.pauseReports = 'yes'; })).toThrow();
  expect(bad((x) => { x.finds.push({ ...x.finds[0], id: 'other' }); })).toThrow();
  expect(bad((x) => { x.finds[0].personIds = ['nobody']; })).toThrow();
  expect(bad((x) => { x.finds[0].day = 999; })).toThrow();
});

/** Leave only `n` unseen players in a region. */
function thin(s: GameState, region: string, n: number): GameState {
  const next = structuredClone(s);
  for (const p of regionLeads(next, region).slice(n)) p.squad = 'free';
  return next;
}
const fees = (s: GameState) => s.txns.filter((t) => t.kind === 'scouting').reduce((n, t) => n + t.amount, 0);

test('an exhausted region cannot be booked, and reopens when players arrive', () => {
  const s = thin(createCareer(1), 'West Africa', 0);
  const cmd = { type: 'scout', scoutId: s.scouts[0].id, personId: null, region: 'West Africa' } as const;
  const out = dispatch(s, cmd);
  expect(out.error).toBe('No new leads');
  expect(out.state).toBe(s);
  const arrived = structuredClone(s);
  Object.values(arrived.people).find((p) => p.squad === 'free' && NAMES[p.nat].region === 'West Africa')!.squad = 'pool';
  expect(dispatch(arrived, cmd).error).toBeNull();
});

test('a second scout is not sent after leads the first will take', () => {
  const two = trip(thin(createCareer(1), 'Iberia', 2));
  expect(dispatch(two, { type: 'scout', scoutId: two.scouts[1].id, personId: null, region: 'Iberia' }).error).toBe('Search underway');
  const three = trip(thin(createCareer(1), 'Iberia', 3));
  expect(dispatch(three, { type: 'scout', scoutId: three.scouts[1].id, personId: null, region: 'Iberia' }).error).toBeNull();
});

test('leads lost in transit refund the fee once', () => {
  const sent = trip(thin(createCareer(1), 'Iberia', 1));
  expect(fees(sent)).toBe(-MONEY.assignment);
  for (const p of regionLeads(sent, 'Iberia')) p.squad = 'free';
  let back = must(sent, { type: 'advance' });
  expect([fees(back), back.finds ?? []]).toEqual([0, []]);
  expect(back.inbox.find((m) => m.title.includes('nobody new'))!.body).toContain('refunded');
  back = parseSave(serialize(back));
  expect(fees(playMatch(back))).toBe(0);
});
