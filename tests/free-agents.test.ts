// Rules 14: an academy record counts when a club judges a player, clubs look for backups among players without a club,
// and the manager's list of released players shows only what he could know.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, must, playMatch } from './helpers';
import { NAMES } from '../src/sim/data';
import { judge, publicFacts, publicView, yardstick } from '../src/sim/evidence';
import { age } from '../src/sim/ratings';
import { backupNeeds, needs, publicInterest, recruitDates, recruitDay } from '../src/sim/recruit';
import { LEADERS, releasedPlayers } from '../src/sim/released';
import { RECRUIT, YEAR } from '../src/sim/rules';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import { assign, completeAssignments, discover, scoutFee } from '../src/sim/scout';
import { members } from '../src/sim/squad';
import type { GameState, Person } from '../src/sim/types';
import { youthLeaders } from '../src/sim/youth';
import { FileLog } from './keeper-follow';

const base = fullSeason(fullSeason(createCareer(3)));
const rivalsOf = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);
/** Released from another club's academy without a senior match. */
const graduates = (s: GameState) => Object.values(s.people).filter((p) => p.squad === 'free' && p.youth?.length && !p.seasons.some((l) => l.minutes) && !p.youth.some((l) => l.clubId === s.userClub));
const record = (p: Person, mark: number, apps = 14) => { p.youth = [{ ...p.youth![0], apps, ratingSum: mark * apps }]; };

test('a better academy record means a better estimate, for a player with or without a club', () => {
  const s = structuredClone(base), c = rivalsOf(s)[0], p = graduates(s)[0], y = yardstick(s, c);
  const at = (mark: number, apps?: number) => { record(p, mark, apps); return judge(s, c, p, y); };
  expect(at(7).level).toBeGreaterThan(at(6.3).level + 4);
  expect(at(6.3).level).toBeGreaterThan(at(5.6).level + 4);
  // A couple of matches say little.
  expect(at(7, 2).level - at(5.6, 2).level).toBeLessThan((at(7).level - at(5.6).level) / 2);
  expect(at(7).spread).toBeLessThan(at(7, 2).spread);
  // Losing his club costs him much less of it than it did.
  const lost = (x: GameState) => { record(p, 7); const free = judge(x, c, p, y).level; return judge(x, c, { ...p, squad: 'senior', clubId: rivalsOf(x)[1] }, y).level - free; };
  expect(lost(s)).toBeLessThan(lost({ ...s, rules: 13 }) * 0.6);
});

test('under rules 13 the academy record is not read, and old marks fade from view', () => {
  const s = structuredClone(base), c = rivalsOf(s)[0], p = graduates(s)[0], old = { ...s, rules: 13 };
  record(p, 7.5);
  const was = judge(old, c, p);
  expect(publicFacts(old, p).academy).toBeNull();
  record(p, 5);
  expect(judge(old, c, p)).toEqual(was);
  p.youth![0].season = s.season - 4;
  expect(publicFacts(s, p).academy).toBeNull();
});

test('clubs read the record and never the ability, and the manager is shown neither', () => {
  const s = structuredClone(base), c = rivalsOf(s)[0], p = graduates(s)[0], y = yardstick(s, c);
  const seen = judge(s, c, p, y), shown = publicView(s, p), list = releasedPlayers(s).map((x) => [x.p.id, x.why]);
  p.skills = p.skills.map(() => 90); p.ceiling = 99;
  expect(judge(s, c, p, y)).toEqual(seen);
  // Same place in the published ten, different mark: nothing the manager sees moves.
  const ten = () => youthLeaders(s, undefined, undefined, s.season - 1).slice(0, LEADERS).map((x) => x.p.id);
  const before = ten(), top = s.people[before[0]];
  top.youth!.at(-1)!.ratingSum += 5; p.youth!.at(-1)!.ratingSum -= 0.01;
  expect(ten()).toEqual(before);
  expect(publicView(s, p)).toEqual(shown);
  expect(releasedPlayers(s).map((x) => [x.p.id, x.why])).toEqual(list);
});

test('five seasons of real play: every save reloads, with at most one backup a club and window', { timeout: 60_000 }, () => {
  let s = createCareer(5);
  const backups: string[] = [];
  for (let i = 0; i < 5; i++) {
    while (nextFixture(s)) s = playMatch(s);
    expect(parseSave(serialize(s)).interest).toEqual(s.interest);
    backups.push(...s.interest!.filter((x) => x.reason === 'depth').map((x) => `${x.season}:${x.window}:${x.clubId}`));
    s = fullSeasonEnd(s);
  }
  expect(backups.length).toBeGreaterThan(0);
  expect(new Set(backups).size).toBe(backups.length);
});

/** A rival with a place to spare on its second day of business, a strong striker, and no second one near him. */
function thin(): { s: GameState; c: string; p: Person } {
  const s = structuredClone(base), c = rivalsOf(s)[0];
  s.day = s.season * YEAR + recruitDates(s, c, 0)[1];
  s.interest = []; s.transfers = [];
  const strikers = members(s, c, 'senior').filter((x) => x.role === 'ST');
  strikers.slice(1).forEach((x) => { x.squad = 'retired'; x.clubId = null; x.contract = null; });
  strikers[0].skills = strikers[0].skills.map(() => 95);
  for (const x of members(s, c, 'senior').filter((m) => m.role !== 'ST').slice(20)) { x.squad = 'retired'; x.clubId = null; x.contract = null; }
  const p = graduates(s).find((x) => age(x, s.day) >= 18)!;
  p.role = 'ST'; p.secondary = []; p.skills = p.skills.map(() => 60); delete p.cost;
  record(p, 7.2);
  // Its more pressing places are already dealt with this window.
  for (const n of needs(s, c)) s.interest.push({ id: `${s.season}:0:${c}:${n.role}`, season: s.season, window: 0, day: s.day, clubId: c, role: n.role, personId: p.id, tried: [], reason: n.reason, status: 'signed' });
  return { s, c, p };
}

test('a club without a second striker signs one who did well in an academy, and the save holds it', () => {
  const { s, c } = thin();
  expect(backupNeeds(s, c)[0].role).toBe('ST');
  recruitDay(s);
  const row = s.interest!.find((x) => x.clubId === c && x.reason === 'depth');
  expect(row?.status).toBe('signed');
  const got = s.people[row!.personId!];
  expect([got.clubId, got.squad]).toEqual([c, 'senior']);
  expect(s.transfers.find((t) => t.personId === got.id)?.from ?? null).toBeNull();
  // The news is the signing, as cover: not that the second choice was far behind.
  expect(publicInterest(s).find((x) => x.id === row!.id)).toMatchObject({ reason: 'cover', status: 'signed', personId: got.id });
  expect(publicInterest({ ...s, interest: [{ ...row!, status: 'walked', walk: 'wages' }] })).toEqual([]);
  const saved = { ...base, interest: [{ ...row!, season: base.season, day: base.day, id: `${base.season}:0:${c}:ST`, status: 'signed' as const }] };
  expect(parseSave(serialize(saved)).interest).toEqual(saved.interest);
});

test('no backup under rules 13, in a full squad, or for a club short of money', () => {
  const depth = (s: GameState) => { recruitDay(s); return (s.interest ?? []).filter((x) => x.reason === 'depth'); };
  expect(depth({ ...thin().s, rules: 13 })).toEqual([]);
  const poor = thin(); poor.s.clubs[poor.c].cash = 0;
  expect(depth(poor.s).filter((x) => x.clubId === poor.c)).toEqual([]);
  const full = thin();
  const spare = Object.values(full.s.people).filter((p) => p.squad === 'free' && p.id !== full.p.id && p.role === 'CB');
  for (const p of [...spare, ...graduates(full.s)].filter((x) => x.id !== full.p.id)) {
    if (members(full.s, full.c, 'senior').length >= RECRUIT.backup.squad) break;
    Object.assign(p, { squad: 'senior', clubId: full.c, role: 'CB', contract: { wage: 30_000, until: full.s.season + 2 } });
  }
  expect(members(full.s, full.c, 'senior')).toHaveLength(RECRUIT.backup.squad);
  full.s.transfers = [];
  expect(depth(full.s).filter((x) => x.clubId === full.c)).toEqual([]);
  // And nothing else it did that day stood in the way.
  expect(full.s.transfers.filter((t) => t.to === full.c)).toEqual([]);
});

test('a club with a spare keeper does not look for another', () => {
  const s = structuredClone(base), c = rivalsOf(s)[0];
  const keepers = Object.values(s.people).filter((p) => p.role === 'GK' && p.squad !== 'retired').slice(0, 4);
  for (const p of members(s, c, 'senior').filter((x) => x.role === 'GK')) { p.squad = 'free'; p.clubId = null; }
  keepers.forEach((p, i) => { Object.assign(p, { clubId: c, squad: 'senior' }); p.skills = p.skills.map(() => (i ? 40 : 80)); });
  const wants = () => backupNeeds(s, c).some((n) => n.role === 'GK');
  expect(wants()).toBe(false);
  for (const p of keepers.slice(2)) { p.squad = 'free'; p.clubId = null; }
  expect(wants()).toBe(true);
});

test('released players are listed only for a reason the manager can see, and never in order of ability', () => {
  const s = structuredClone(base);
  const published = new Set(youthLeaders(s, undefined, undefined, s.season - 1).slice(0, LEADERS).map((x) => x.p.id));
  const list = releasedPlayers(s), free = Object.values(s.people).filter((p) => p.squad === 'free');
  expect(list.length).toBeGreaterThan(0);
  expect(list.length).toBeLessThan(free.length / 2);
  for (const x of list) {
    expect(x.p.squad).toBe('free');
    if (x.why === 'leader') expect(published.has(x.p.id)).toBe(true);
    if (x.why === 'report') expect(s.dossiers[x.p.id]).toBeDefined();
  }
  // Giving everyone another ability changes neither who is listed nor the order.
  const ids = list.map((x) => x.p.id);
  for (const p of free) p.skills = p.skills.map((v) => 100 - v);
  expect(releasedPlayers(s).map((x) => x.p.id)).toEqual(ids);
  // A file adds him; passing on him takes him off.
  const p = graduates(s).find((x) => !ids.includes(x.id))!;
  discover(s, p.id);
  expect(releasedPlayers(s).find((x) => x.p.id === p.id)?.why).toBe('report');
  s.dossiers[p.id].passed = s.day;
  expect(releasedPlayers(s).some((x) => x.p.id === p.id)).toBe(false);
});

test('someone who left without playing is still yours, and a shortlisting is not called a report', () => {
  const s = structuredClone(createCareer(3)), mine = members(s, s.userClub, 'senior').at(-1)!;
  const t = must(s, { type: 'release', personId: mine.id });
  expect(releasedPlayers(t).find((x) => x.p.id === mine.id)).toMatchObject({ why: 'yours', club: s.userClub });
  const listed = new Set(releasedPlayers(base).map((x) => x.p.id)), p = graduates(base).find((x) => !listed.has(x.id))!;
  const u = must(base, { type: 'shortlist', personId: p.id });
  expect(releasedPlayers(u).find((x) => x.p.id === p.id)?.why).toBe('shortlist');
});

test('a scouting desk brings in names from its own region only', () => {
  const s = structuredClone(base), before = releasedPlayers(s).length;
  const t = must(s, { type: 'project', kind: 'desk', region: 'Iberia' });
  const later = releasedPlayers({ ...t, day: t.day + YEAR });
  expect(later.length).toBeGreaterThan(before);
  for (const x of later) if (x.why === 'desk') expect(NAMES[x.p.nat].region).toBe('Iberia');
  expect(later.length).toBeLessThan(Object.values(s.people).filter((p) => p.squad === 'free').length);
});

test('the keeper study: a file opened a season after the decision is not taken for one held at the time', () => {
  const s = structuredClone(base), [p, q] = graduates(s), log = new FileLog();
  discover(s, q.id);
  log.decided(s, s.season, p.id); log.decided(s, s.season, q.id);
  log.seasonStart(s);
  discover(s, p.id);
  log.seasonStart(s);
  expect(log.of(s.season, p.id)).toEqual({ file: false, fileLater: [false, true] });
  expect(log.of(s.season, q.id)).toEqual({ file: true, fileLater: [true, true] });
});

/** Another club's graduate the manager has no reason to know of, and the same career with a desk in his region. */
function unknown(): { s: GameState; desk: GameState; p: Person } {
  const s = structuredClone(base), listed = new Set(releasedPlayers(s).map((x) => x.p.id));
  const p = graduates(s).find((x) => !listed.has(x.id) && NAMES[x.nat].region === 'Iberia')!;
  const built = must(s, { type: 'project', kind: 'desk', region: 'Iberia' });
  return { s, desk: { ...built, day: built.day + YEAR }, p };
}

test('a manager with a desk finds, watches, passes on and takes up a released player; without one he is not listed', () => {
  const { s, desk, p } = unknown();
  expect(releasedPlayers(s).some((x) => x.p.id === p.id)).toBe(false);
  expect(releasedPlayers(desk).find((x) => x.p.id === p.id)?.why).toBe('desk');
  let t = structuredClone({ ...desk, day: s.day });
  // Watching him costs what watching anyone costs, once.
  const fee = scoutFee(t, p.id), cash = t.clubs[t.userClub].cash, paid = t.txns.length;
  expect(fee).toBeGreaterThan(0);
  t = must(t, { type: 'scout', scoutId: t.scouts[0].id, personId: p.id, region: null, watch: true });
  expect(cash - t.clubs[t.userClub].cash).toBe(fee);
  expect(t.txns.slice(paid).map((x) => [x.kind, x.amount])).toEqual([['scouting', -fee]]);
  expect(releasedPlayers(t).find((x) => x.p.id === p.id)?.why).toBe('report');
  // Passing takes him off this list and keeps the report; taking him up again puts him back.
  const file = t.dossiers[p.id].observations.length;
  t = must(t, { type: 'pass', personId: p.id });
  expect(t.assignments).toEqual([]);
  expect(releasedPlayers(t).some((x) => x.p.id === p.id)).toBe(false);
  t = must(t, { type: 'reopen', personId: p.id });
  expect(releasedPlayers(t).find((x) => x.p.id === p.id)?.why).toBe('report');
  expect(t.dossiers[p.id].observations).toHaveLength(file);
  expect(parseSave(serialize(t)).dossiers[p.id]).toEqual(t.dossiers[p.id]);
});

test('a rival can sign him while he is being watched: the watch goes on, the report stays and the manager is told once', () => {
  const { s, c, p } = thin();
  // Anyone else for the place is out of the way.
  for (const x of Object.values(s.people)) if (x.squad === 'free' && x.role === 'ST' && x.id !== p.id) x.squad = 'departed';
  discover(s, p.id);
  assign(s, s.scouts[0].id, p.id, null, true);
  const estimate = structuredClone(s.dossiers[p.id].estimate);
  recruitDay(s);
  expect(p.clubId).toBe(c);
  expect(releasedPlayers(s).some((x) => x.p.id === p.id)).toBe(false);
  expect(s.dossiers[p.id].estimate).toEqual(estimate);
  expect(s.inbox.filter((x) => x.title.endsWith('signed elsewhere') && x.link === `scout:${p.id}`)).toHaveLength(1);
  // Now a contracted senior, so the watch carries on as it would for any other club's player.
  completeAssignments(s);
  expect(s.assignments.some((a) => a.personId === p.id)).toBe(true);
  // The manager can no longer sign him as a free man.
  expect(dispatch({ ...s, day: s.day }, { type: 'signTrial', personId: p.id, to: 'senior', wage: 1_000_000 }).error).toBeTruthy();
});
