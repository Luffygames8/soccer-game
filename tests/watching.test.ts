// Watching briefs (rules 12): repeat visits, second opinions, and deciding on a player.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { advice, bar, judgmentOf, opinions, pastCalls, regionLeads, scoutFee, settled, watchEnds } from '../src/sim/scout';
import { leftForManager } from '../src/sim/evidence';
import { nextFixture, tick } from '../src/sim/season';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { parseSave, serialize } from '../src/sim/save';
import { emptyLine } from '../src/sim/generate';
import { marketView } from '../src/ui/view';
import { EYE, MONEY, ROUND_DAYS, WATCH, YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const prospect = (s: GameState): Person => Object.values(s.dossiers).map((d) => s.people[d.personId]).filter((p) => p.squad === 'pool').sort((a, b) => a.id.localeCompare(b.id))[0];
const rival = (s: GameState): Person => Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub && p.role !== 'GK').sort((a, b) => a.id.localeCompare(b.id))[0];
const send = (s: GameState, id: string, watch: boolean, i = 0) => must(s, { type: 'scout', scoutId: s.scouts[i].id, personId: id, region: null, watch });
const days = (s: GameState, n: number) => { const next = structuredClone(s); for (let i = 0; i < n; i++) tick(next); return next; };
const fees = (s: GameState) => -s.txns.filter((t) => t.kind === 'scouting').reduce((n, t) => n + t.amount, 0);
/** Nobody else may sign them while the test runs. */
const held = (s: GameState, id: string) => { s.people[id].poolDeadline = 9999; return s; };
const reports = (s: GameState, id: string) => s.dossiers[id].observations.filter((o) => !o.source.startsWith('first:'));

test('a brief makes up to three visits for one fee, with a report after each', () => {
  let ended = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const start = createCareer(seed), id = prospect(start).id;
    const s0 = held(send(start, id, true), id);
    let s = s0;
    while (s.assignments.length) {
      const before = reports(s, id).length;
      s = days(s, 7);
      expect(reports(s, id)).toHaveLength(before + 1);
      if (s.people[id].squad !== 'pool') break;
    }
    if (s.people[id].squad !== 'pool') continue;
    ended++;
    const n = reports(s, id).length;
    expect(n <= WATCH.visits && (n === WATCH.visits || settled(s, s.people[id]))).toBe(true);
    expect(fees(s)).toBe(MONEY.assignment);
    // One id is used however many visits follow, so watching does not renumber the players still to come.
    expect(s0.assignments[0].id).toBe(`a${s0.serial}`);
    expect(new Set(s.inbox.map((m) => m.id)).size).toBe(s.inbox.length);
    expect(reports(s, id).every((o) => o.call && o.bar)).toBe(true);
  }
  expect(ended).toBeGreaterThan(6);
});

test('a watch reloads part way through and carries on exactly', () => {
  const start = createCareer(3), id = prospect(start).id;
  const mid = days(send(start, id, true), 9);
  expect(serialize(days(parseSave(serialize(mid)), 30))).toBe(serialize(days(mid, 30)));
  for (const damage of [
    (x: any) => { x.assignments = [{ ...send(start, id, true).assignments[0], visit: 4 }]; },
    (x: any) => { x.assignments = [{ ...send(start, id, true).assignments[0], personId: null, region: 'Iberia' }]; },
    (x: any) => { x.dossiers[id].passed = 9999; },
    (x: any) => { x.dossiers[id].observations.at(-1).call = 'maybe'; },
    (x: any) => { delete x.dossiers[id].observations.at(-1).bar; },
  ]) {
    const x = JSON.parse(serialize(mid)); damage(x);
    expect(() => parseSave(JSON.stringify(x))).toThrow();
  }
});

test('a rival club player is watched match by match, and one scout never counts a match twice', () => {
  let s = playMatch(playMatch(createCareer(2)));
  const id = rival(s).id, club = s.people[id].clubId!;
  s = send(s, id, true);
  s = days(s, 7);
  const [first] = reports(s, id);
  expect(s.assignments).toHaveLength(1);
  const due = s.assignments[0].due;
  expect(s.fixtures.some((f) => f.day === due - 1 && (f.home === club || f.away === club))).toBe(true);
  expect(due - s.day).toBeGreaterThanOrEqual(7);
  // The same scout again before another match: training only. The other scout may report on that match.
  const idle = { ...structuredClone(s), assignments: [] };
  const [same, other] = [0, 1].map((i) => reports(days(send(idle, id, false, i), 7), id).at(-1)!);
  expect(first.match).toBeDefined();
  expect([same.quality, same.match]).toEqual([0.4, undefined]);
  expect(other.match).toBe(first.match);
});

test('return visits and second opinions cost days, not money; a visit never made is still charged', () => {
  const start = createCareer(1), id = prospect(start).id;
  held(start, id);
  expect(scoutFee(start, id)).toBe(MONEY.assignment);
  const recalled = must(send(start, id, true), { type: 'recall', scoutId: start.scouts[0].id });
  expect([recalled.assignments.length, reports(recalled, id).length, scoutFee(recalled, id)]).toEqual([0, 0, MONEY.assignment]);
  const seen = days(send(start, id, false), 7);
  const paid = fees(seen);
  const poor = structuredClone(seen); poor.clubs[poor.userClub].cash = 0;
  const both = send(send(poor, id, true, 1), id, false, 0);
  expect(both.assignments).toHaveLength(2);
  expect(fees(both)).toBe(paid);
  // Someone known only by name, or shortlisted without a report, has not been visited.
  const stranger = regionLeads(start, 'Iberia')[0].id;
  expect(scoutFee(must(start, { type: 'shortlist', personId: stranger }), stranger)).toBe(MONEY.assignment);
});

test('passing keeps the file and the shortlist place, brings scouts home, and any new interest undoes it', () => {
  let s = createCareer(1);
  const id = prospect(s).id;
  s = must(send(send(s, id, true), id, false, 1), { type: 'shortlist', personId: id });
  const out = must(s, { type: 'pass', personId: id });
  expect([out.assignments.length, out.dossiers[id].passed, out.dossiers[id].shortlisted]).toEqual([0, s.day, true]);
  expect(out.dossiers[id].observations).toEqual(s.dossiers[id].observations);
  expect(serialize(parseSave(serialize(out)))).toBe(serialize(out));
  // The manager's own staff leave someone passed on alone, shortlisted or not.
  out.dossiers[id].shortlisted = false;
  expect(leftForManager(out, out.userClub, out.people[id], true)).toBe(true);
  for (const c of [{ type: 'reopen', personId: id }, { type: 'shortlist', personId: id }, { type: 'scout', scoutId: s.scouts[0].id, personId: id, region: null }] as const) {
    expect(must(out, c).dossiers[id].passed).toBeUndefined();
  }
  expect(must(out, { type: 'shortlist', personId: id }).dossiers[id].shortlisted).toBe(true);
  const signed = dispatch(out, { type: 'signTrial', personId: id, to: 'academy' });
  if (!signed.error) expect(signed.state.dossiers[id].passed).toBeUndefined();
  const mine = Object.values(s.people).find((p) => p.clubId === s.userClub)!;
  for (const personId of [mine.id, regionLeads(s, 'Iberia')[0].id, 'nobody']) {
    const r = dispatch(s, { type: 'pass', personId });
    expect(r.error).not.toBeNull();
    expect(r.state).toBe(s);
  }
});

test('a brief ends when the player signs for you or can no longer be signed', () => {
  const start = createCareer(1), id = prospect(start).id;
  const sent = send(start, id, true);
  const mine = must(sent, { type: 'signTrial', personId: id, to: 'academy' });
  expect(days(mine, 1).assignments).toHaveLength(0);
  const lost = structuredClone(sent);
  Object.assign(lost.people[id], { squad: 'academy', clubId: lost.fixtureClubs.find((c) => c !== lost.userClub) });
  const after = days(lost, 1);
  expect(after.assignments).toHaveLength(0);
  expect(after.inbox.at(-1)!.title).toMatch(/^Watch ended/);
});

test('the advice, the bar and an early finish read the report, never the player', () => {
  const start = createCareer(4), id = prospect(start).id;
  const s = days(send(start, id, true), 14);
  const p = s.people[id], before = [advice(s, p), bar(s, p), settled(s, p)];
  p.skills = p.skills.map(() => 95); p.ceiling = 99;
  expect([advice(s, p), bar(s, p), settled(s, p)]).toEqual(before);
  expect(opinions(s.dossiers[id])).toHaveLength(1);
});

test('watching changes nothing for anyone else', { timeout: 60_000 }, () => {
  const start = createCareer(5), id = rival(start).id;
  const world = (s: GameState) => { const { dossiers, assignments, inbox, rev, ...rest } = s; return JSON.stringify(rest); };
  const play = (s: GameState) => { for (let i = 0; i < 6; i++) s = playMatch(s); return s; };
  // One paid trip either way: the only difference is that one scout keeps going back.
  const once = play(send(start, id, false)), often = play(send(start, id, true));
  expect(reports(often, id).length).toBeGreaterThan(reports(once, id).length);
  expect(world(often)).toBe(world(once));
});

test('a brief under way crosses the season end, reloads and makes its next visit', { timeout: 60_000 }, () => {
  let s = must(settle(playSeason(createCareer(2))), { type: 'delegate', key: 'squad', value: false });
  s = days(s, 360 - s.day);
  const id = Object.values(s.people).filter((p) => p.squad === 'pool').sort((a, b) => b.born - a.born || a.id.localeCompare(b.id))[0].id;
  s.people[id].poolDeadline = 9999;
  s = fullSeasonEnd(send(s, id, true));
  expect([s.season, s.assignments.length, s.assignments[0].visit]).toEqual([1, 1, 1]);
  s = days(parseSave(serialize(s)), 8);
  expect(reports(s, id)).toHaveLength(1);
  expect(s.assignments.length === 1 || settled(s, s.people[id])).toBe(true);
});

test('older careers wait for the new season, and players abroad get single trips only', () => {
  const old: GameState = { ...createCareer(1), rules: 11 }, id = prospect(old).id;
  for (const c of [{ type: 'scout', scoutId: old.scouts[0].id, personId: id, region: null, watch: true }, { type: 'pass', personId: id }] as const) expect(dispatch(old, c).error).toMatch(/next season/);
  expect(dispatch(send(old, id, false), { type: 'recall', scoutId: old.scouts[0].id }).error).toMatch(/next season/);
  expect(scoutFee(days(send(old, id, false), 7), id)).toBe(MONEY.assignment);
  const two = twoLeagueCareer(1);
  const abroad = Object.values(two.people).find((p) => p.squad === 'senior' && p.league)!;
  expect(dispatch(two, { type: 'scout', scoutId: two.scouts[0].id, personId: abroad.id, region: null, watch: true }).error).toMatch(/abroad/);
  expect(dispatch(two, { type: 'scout', scoutId: two.scouts[0].id, personId: abroad.id, region: null }).error).toBeNull();
});

test('each scout is the better judge of somebody, and only from rules 12', () => {
  const s = createCareer(1), [a, b] = s.scouts;
  const people = Object.values(s.people);
  const better = (p: Person) => judgmentOf(s, a, p) - judgmentOf(s, b, p);
  expect(people.some((p) => better(p) > 0.1) && people.some((p) => better(p) < -0.1)).toBe(true);
  expect(people.every((p) => judgmentOf(s, a, p) <= EYE.best && judgmentOf(s, b, p) <= EYE.best)).toBe(true);
  expect(judgmentOf({ ...s, rules: 11 }, b, people[0])).toBe(b.judgment);
});

test('past calls count each player once, settle only on what can be seen, and are never rewritten', () => {
  const s = createCareer(1), id = prospect(s).id, p = s.people[id], scout = s.scouts[0].name;
  const say = (day: number, call: 'sign' | 'pass' | 'again', pro?: true) => s.dossiers[id].observations.push({ ...s.dossiers[id].observations[0], source: `a${day}`, day, call, bar: 70, pro });
  const now = () => pastCalls(s, scout).map((x) => [x.call, x.outcome]);
  say(1, 'again');
  expect(now()).toEqual([]);
  say(2, 'pass'); say(3, 'sign'); say(4, 'again');
  expect(now()).toEqual([['sign', 'open']]);
  // Another club's youngster with a high hidden level is still unknown.
  p.skills = p.skills.map(() => 95); p.ceiling = 99;
  expect(now()).toEqual([['sign', 'open']]);
  const line = { ...emptyLine(1, s.fixtureClubs[0]), apps: 10, minutes: 899 };
  p.seasons.push(line);
  expect(now()).toEqual([['sign', 'open']]);
  line.minutes = 900;
  expect(now()).toEqual([['sign', 'made']]);
  say(YEAR * 2, 'pass', true);
  expect(now()).toEqual([['sign', 'made']]);
  // Two clubs in one season add up; two seasons do not.
  const other = { ...emptyLine(1, s.fixtureClubs[1]), apps: 5, minutes: 450 };
  line.minutes = 450; p.seasons.push(other);
  expect(now()).toEqual([['sign', 'made']]);
  expect(pastCalls(parseSave(serialize({ ...s, people: { ...s.people, [id]: { ...p, clubId: s.fixtureClubs.find((c) => c !== s.userClub)!, squad: 'academy' } } })), scout)[0]).toMatchObject({ outcome: 'made', by: 'regular' });
  other.minutes = 449;
  expect(now()).toEqual([['sign', 'open']]);
  Object.assign(other, { season: 2, minutes: 899 });
  expect(now()).toEqual([['sign', 'open']]);
  // Minutes from before the advice do not count towards it.
  Object.assign(other, { season: -1, minutes: 2000 });
  expect(now()).toEqual([['sign', 'open']]);
  p.seasons.pop();
  p.seasons.pop(); p.squad = 'departed';
  expect(now()).toEqual([['sign', 'not']]);
  p.squad = 'senior'; p.clubId = s.userClub;
  expect(now()).toEqual([['sign', 'made']]);
  expect(pastCalls(s, s.scouts[1].name)).toEqual([]);
});

test('a settled call stays settled, and says why', () => {
  const s = createCareer(1), id = prospect(s).id, p = s.people[id], scout = s.scouts[0].name, me = s.userClub;
  const add = (pro?: true) => s.dossiers[id].observations.push({ ...s.dossiers[id].observations[0], source: `a${pro}`, day: pro ? 9 : 3, call: pro ? 'pass' : 'sign', bar: 70, pro });
  add();
  const now = () => pastCalls(s, scout)[0];
  // Reaching the level at your club is kept through a decline and a sale, and through a reload.
  const mine = structuredClone(s), q = mine.people[id];
  Object.assign(q, { squad: 'academy', clubId: me, skills: q.skills.map(() => 80) });
  let later = days(mine, 1);
  Object.assign(later.people[id], { skills: q.skills.map(() => 40), clubId: s.fixtureClubs.find((c) => c !== me)!, squad: 'academy' });
  later = parseSave(serialize(later));
  expect(pastCalls(later, scout)[0]).toMatchObject({ outcome: 'made', by: 'level' });
  // Time runs out after four seasons and by 22; a regular season after that does not rewrite it.
  s.season = 6; s.day = 6 * YEAR; p.born = 4 * YEAR - 22 * 365.25;
  expect(now()).toMatchObject({ outcome: 'not', by: 'time' });
  p.seasons.push({ ...emptyLine(6, s.fixtureClubs[0]), apps: 14, minutes: 1200 });
  expect(now()).toMatchObject({ outcome: 'not', by: 'time' });
  p.seasons[0].season = 3;
  expect(now()).toMatchObject({ outcome: 'made', by: 'regular' });
  p.seasons = []; s.season = 1; s.day = YEAR; p.squad = 'retired';
  expect(now()).toMatchObject({ outcome: 'not', by: 'left' });
  // A later report in the same season, once they had played, does not replace the one before.
  add(true);
  expect(now()).toMatchObject({ call: 'sign', outcome: 'not' });
});

test('advice on someone already playing senior football stays unknown while they are elsewhere', { timeout: 60_000 }, () => {
  let s = playSeason(createCareer(1));
  const id = Object.values(s.people).find((p) => p.squad === 'senior' && p.clubId !== s.userClub && p.seasons.some((l) => l.minutes >= 1100))!.id;
  for (let i = 0; i < 4; i++) s = days({ ...send(s, id, false) }, 7);
  expect(pastCalls(s, s.scouts[0].name).map((x) => x.outcome)).toEqual(['open']);
});

test('the end date shown for a watch is the day its third visit reports', { timeout: 60_000 }, () => {
  const start = playMatch(playMatch(createCareer(2)));
  let full = 0;
  const pool = Object.values(start.people).filter((p) => p.squad === 'pool').slice(0, 6), seniors = Object.values(start.people).filter((p) => p.squad === 'senior' && p.clubId !== start.userClub).slice(0, 4);
  for (const { id } of [...pool, ...seniors]) {
    const ends = watchEnds(start, start.people[id]);
    let s = held(send(start, id, true), id), last = 0;
    for (let i = 0; i < 100 && s.assignments.length; i++) {
      const visit = s.assignments[0].visit!;
      s = days(s, 1);
      if (!s.assignments.length) last = visit;
    }
    if (last === WATCH.visits) { full++; expect(s.dossiers[id].observations.at(-1)!.day).toBe(ends); } else expect(s.day).toBeLessThan(ends);
  }
  expect(full).toBeGreaterThan(3);
  // Late in the season the rest of the watch falls on next season's rounds.
  let late = settle(playSeason(createCareer(2)));
  late = days(late, 361 - late.day);
  const shown = seniors.map((p) => late.people[p.id]).filter((p) => p.squad === 'senior' && p.injuredUntil < late.day).map((p) => [p.id, watchEnds(late, p)] as const);
  expect(shown.length).toBeGreaterThan(0);
  for (const [, day] of shown) expect(ROUND_DAYS.some((r) => YEAR + r + 1 === day)).toBe(true);
  let whole = 0;
  for (const [id, day] of shown) {
    let s = fullSeasonEnd(send(late, id, true));
    for (let i = 0; i < 80 && s.assignments.length; i++) s = nextFixture(s)?.day === s.day ? playMatch(settle(s)) : days(s, 1);
    if (reports(s, id).length === WATCH.visits) { whole++; expect(s.dossiers[id].observations.at(-1)!.day).toBe(day); }
  }
  expect(whole).toBeGreaterThan(0);
});

test('staff scouting is off by default, keeps both scouts busy, decides nothing, and stops when you call one home', { timeout: 60_000 }, () => {
  const plain = createCareer(6);
  expect(days(plain, 1).assignments).toEqual([]);
  let s = must(plain, { type: 'delegate', key: 'scouting', value: true });
  s = days(s, 1);
  expect(s.assignments).toHaveLength(2);
  expect(new Set(s.assignments.map((a) => a.personId)).size).toBe(2);
  const recalled = must(s, { type: 'recall', scoutId: s.scouts[0].id });
  expect([recalled.delegation.scouting, days(recalled, 1).assignments.length]).toEqual([false, 1]);
  const before = s.transfers.filter((t) => t.to === s.userClub).length;
  for (let i = 0; i < 3; i++) s = playMatch(s);
  expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));
  expect(s.transfers.filter((t) => t.to === s.userClub)).toHaveLength(before);
  expect(Object.values(s.dossiers).every((d) => d.passed === undefined && !d.shortlisted)).toBe(true);
  const broke = structuredClone(days(must(plain, { type: 'delegate', key: 'scouting', value: true }), 0));
  broke.clubs[broke.userClub].cash = 0;
  expect(days(broke, 1).assignments).toEqual([]);
});

test('staff scouting: three visits a player each year, a stop on search results, and the same after a reload', { timeout: 120_000 }, () => {
  let s = must(must(createCareer(2), { type: 'delegate', key: 'scouting', value: true }), { type: 'pauseReports', value: true });
  s = must(s, { type: 'shortlist', personId: rival(s).id });
  let stops = 0;
  for (let i = 0; i < 400 && s.season < 2; i++) {
    const seen = new Set((s.finds ?? []).map((f) => f.id));
    s = must(settle(s), nextFixture(s) ? { type: 'play' } : { type: 'endSeason', letContractsLapse: true });
    stops += +(s.finds ?? []).some((f) => !seen.has(f.id) && f.day === s.day);
  }
  expect(s.season).toBe(2);
  expect(stops).toBeGreaterThan(3);
  for (const d of Object.values(s.dossiers)) {
    const seen = reports(s, d.personId).map((o) => o.day);
    expect(seen.every((day) => seen.filter((x) => x <= day && x > day - YEAR).length <= WATCH.visits)).toBe(true);
  }
  expect(serialize(playMatch(parseSave(serialize(s))))).toBe(serialize(playMatch(s)));
});

test('the market comparison reads the report and the public record, not the player', () => {
  const s0 = playMatch(playMatch(createCareer(2))), id = rival(s0).id;
  expect(marketView(s0, s0.people[id])).toBeNull();
  const s = days(send(s0, id, false), 7), p = s.people[id], before = marketView(s, p);
  expect(before).not.toBeNull();
  p.skills = p.skills.map(() => 95); p.ceiling = 99;
  expect(marketView(s, p)).toEqual(before);
  // Nor does it move with the manager's own squad, and a file opened without a visit is not enough.
  for (const x of Object.values(s.people)) if (x.clubId === s.userClub) x.skills = x.skills.map(() => 40);
  expect(marketView(s, p)).toEqual(before);
  expect(marketView(send(s0, id, false), s0.people[id])).toBeNull();
});
