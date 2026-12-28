// Regressions from the independent Phase 2C review on issue #1.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { answerTalk, moveRefusal, renewalRefusal, talkRound, walkedOut, wishOf } from '../src/sim/personality';
import { familyMean, ovr } from '../src/sim/ratings';
import { COVERAGE, ROLE_LINE, TALK } from '../src/sim/rules';
import { rebuildSquad } from '../src/sim/planning';
import { queueTrialError, signTrialError, userBid } from '../src/sim/market';
import { academyRecognition, creditDay, graduates, timeline } from '../src/sim/careers';
import type { GameState } from '../src/sim/types';

const learner = (s: GameState) => members(s, s.userClub, 'academy').find((p) => p.role !== 'GK' && !p.secondary.length)!;
const start = (s: GameState, id: string) => {
  const p = s.people[id];
  for (const role of ['DM', 'CM', 'FB', 'CB', 'W'] as const) {
    const out = dispatch(s, { type: 'retrain', personId: id, role });
    if (!out.error && p.role !== role) return out.state;
  }
  throw new Error('no position to learn');
};
/** Stop at the first interruption on or after day 8, before the first match. */
const atDayEight = (s: GameState) => {
  for (let i = 0; i < 20 && s.day < 8; i++) s = must(settle(s), { type: 'play' });
  return s;
};

test('a position chosen part way through an interval earns only the days it was trained', () => {
  let s = createCareer(1);
  const id = learner(s).id;
  const early = playMatch(start(s, id));
  s = atDayEight(s);
  expect(s.day).toBeGreaterThan(0);
  expect(s.day).toBeLessThan(21);
  const chosen = s.day;
  const late = playMatch(parseSave(serialize(start(s, id))));
  expect(early.people[id].retrain!.done).toBeGreaterThan(0);
  expect(late.people[id].retrain!.done / early.people[id].retrain!.done).toBeCloseTo((21 - chosen) / 21, 5);
});

test('the growth given up matches the days trained, and stopping before the match costs nothing', () => {
  const fresh = createCareer(1);
  const id = learner(fresh).id;
  // The same balanced plan in every case, so only the position training differs.
  const s = must(fresh, { type: 'focus', personId: id, focus: null });
  const skills = (x: GameState) => x.people[id].skills.reduce((a, b) => a + b, 0);
  const none = skills(playMatch(s));
  const whole = skills(playMatch(start(s, id)));
  const late = skills(playMatch(start(atDayEight(s), id)));
  const stopped = skills(playMatch(must(start(s, id), { type: 'retrain', personId: id, role: null })));
  expect(whole).toBeLessThan(late);
  expect(late).toBeLessThan(none);
  expect(stopped).toBeCloseTo(none, 4);
});

test('staff position training starts at the opening, or on arrival if that is later', () => {
  const learners = (x: GameState) => Object.values(x.people).filter((p) => p.retrain);
  // Most opening squads need no one retrained, so find a career where the staff start someone.
  let seed = 1;
  while (seed < 60 && !learners(playMatch(createCareer(seed))).length) seed++;
  const opening = learners(playMatch(createCareer(seed)));
  expect(opening.length).toBeGreaterThan(0);
  for (const p of opening) expect(p.retrain!.from).toBe(0);
  // The same players, each recorded as arriving on day 10: they get only the days since.
  const late = createCareer(seed);
  for (const p of opening) late.transfers.push({ day: 10, personId: p.id, from: null, to: p.clubId, fee: 0 });
  const after = playMatch(late);
  for (const p of opening) expect(after.people[p.id].retrain!.from).toBe(10);
});

/** Academy minutes each player of a club gained over one round. */
function academyRound(s: GameState) {
  const lines = (x: GameState) => Object.fromEntries(Object.values(x.people).flatMap((p) => (p.youth ?? []).filter((l) => l.clubId === x.userClub && l.season === x.season).map((l) => [p.id, l])));
  const next = playMatch(s);
  const before = lines(s), after = lines(next);
  const gained = Object.entries(after).map(([id, l]) => ({ p: next.people[id], minutes: l.minutes - (before[id]?.minutes ?? 0), apps: l.apps - (before[id]?.apps ?? 0) })).filter((x) => x.apps);
  return { next, gained };
}

/** A career whose academy holds exactly these: that many keepers and outfield players, taken from anywhere young. */
function academyOf(keepers: number, outfield: number): GameState {
  const s = createCareer(1);
  for (const p of members(s, s.userClub, 'academy')) { p.clubId = null; p.squad = 'free'; }
  const spare = Object.values(s.people).filter((p) => p.squad === 'pool' || p.squad === 'free' || (p.squad === 'academy' && p.clubId !== s.userClub));
  for (const [list, n] of [[spare.filter((p) => p.role === 'GK'), keepers], [spare.filter((p) => p.role !== 'GK'), outfield]] as const) {
    expect(list.length).toBeGreaterThanOrEqual(n);
    for (const p of list.slice(0, n)) { p.clubId = s.userClub; p.squad = 'academy'; p.injuredUntil = 0; }
  }
  return s;
}

test.each([[1, 11], [3, 9], [0, 12], [0, 5], [2, 10], [1, 0]])('an academy with %i keepers and %i others plays exactly its minutes', (keepers, outfield) => {
  let s = academyOf(keepers, outfield);
  const played = new Set<string>();
  for (let round = 0; round < 3; round++) {
    const { next, gained } = academyRound(s);
    s = parseSave(serialize(next));
    const goalMinutes = gained.filter((x) => x.p.role === 'GK').reduce((t, x) => t + x.minutes, 0);
    const outMinutes = gained.filter((x) => x.p.role !== 'GK').reduce((t, x) => t + x.minutes, 0);
    // One goal for ninety minutes and ten outfield places; guests make up what the squad cannot.
    expect(goalMinutes).toBe(keepers ? 90 : 0);
    expect(outMinutes).toBe(Math.min(outfield, 10) * 90);
    for (const x of gained) { expect(x.apps).toBe(1); played.add(x.p.id); }
  }
  // Everyone gets on within three matches, reserve keepers included.
  expect(played.size).toBe(keepers + outfield);
});

const signYouth = (s: GameState) => {
  const prospect = Object.values(s.people).filter((p) => p.squad === 'pool' && (s.day - p.born) / 364 < 18).sort((a, b) => a.id.localeCompare(b.id));
  for (const p of prospect) {
    const out = dispatch(s, { type: 'signTrial', personId: p.id, to: 'academy' });
    if (!out.error) return { s: out.state, id: p.id };
  }
  throw new Error('nobody to sign');
};
const release = (s: GameState, id: string) => must(s, { type: 'release', personId: id });

test('signed and released at once: tracked as a brief stay, with both events and no credit', () => {
  let { s, id } = signYouth(createCareer(1));
  const before = academyRecognition(s);
  s = parseSave(serialize(release(s, id)));
  expect(graduates(s).map((p) => p.id)).toContain(id);
  expect(creditDay(s, s.people[id])).toBeNull();
  expect(academyRecognition(s).graduates).toBe(before.graduates);
  const texts = timeline(s, s.people[id]).map((m) => m.text);
  expect(texts.filter((t) => t.startsWith('Joined'))).toHaveLength(1);
  expect(texts.filter((t) => t.startsWith('Left'))).toHaveLength(1);
  expect(texts.findIndex((t) => t.startsWith('Joined'))).toBeLessThan(texts.findIndex((t) => t.startsWith('Left')));
});

test('one completed interval earns credit, and same-day re-signing keeps every event', () => {
  let { s, id } = signYouth(createCareer(1));
  s = release(playMatch(s), id);
  expect(creditDay(s, s.people[id])).not.toBeNull();
  const again = must(s, { type: 'signTrial', personId: id, to: 'academy' });
  const texts = timeline(again, again.people[id]).map((m) => m.text);
  expect(texts.filter((t) => t.startsWith('Left'))).toHaveLength(1);
  expect(texts.filter((t) => t.startsWith('Joined')).length).toBeGreaterThanOrEqual(2);
});

test('achievements from before the academy, and senior-only training, earn no credit', () => {
  const s = createCareer(1);
  const senior = members(s, s.userClub, 'senior')[0];
  const after = playMatch(s);
  expect(after.people[senior.id].schooled).toBeUndefined();
  expect(graduates(after).map((p) => p.id)).not.toContain(senior.id);
  // An honour dated before the first academy day is not the academy's.
  const kid = members(after, after.userClub, 'academy')[0];
  const base = academyRecognition(after).honoured;
  after.milestones.push({ id: 'm-old', day: 0, personId: kid.id, clubId: after.userClub, type: 'award-youth', text: 'Earlier honour' });
  after.people[kid.id].schooled = { [after.userClub]: 21 };
  delete after.people[kid.id].youth;
  expect(academyRecognition(after).honoured).toBe(base);
});

test('an older save keeps credit for a documented promotion, and gains none without one', () => {
  const old = createCareer(1);
  const [promoted, other] = members(old, old.userClub, 'academy');
  old.milestones.push({ id: 'm-pro', day: old.day, personId: promoted.id, clubId: old.userClub, type: 'professional', text: 'First professional contract' });
  const s = parseSave(JSON.stringify({ ...JSON.parse(serialize(old)), schema: 13 }));
  expect(creditDay(s, s.people[promoted.id])).toBe(old.day);
  expect(creditDay(s, s.people[other.id])).toBeNull();
});

test('signing and promoting on the same day earns no credit', () => {
  let { s, id } = signYouth(createCareer(1));
  s.people[id].born = s.day - 17 * 364;
  s = playMatch(must(s, { type: 'promote', personId: id }));
  expect(creditDay(s, s.people[id])).toBeNull();
  // The opening academy trained for that interval; this arrival is not among them.
  expect(academyRecognition(s).graduates).toBe(academyRecognition(playMatch(createCareer(1))).graduates);
});

const talkStory = (s: GameState, id: string, kind: 'minutes' | 'promotion') => ({
  id: `t-${kind}`, day: s.day, type: 'talk' as const, personId: id, clubId: s.userClub, verified: true, headline: 'x', body: 'x', reactions: [], effects: [],
  decision: { options: [{ id: `pledge-${kind}`, label: 'x' }, { id: 'staff', label: 'x' }], deadline: s.day + 20, chosen: null },
});

test.each([['minutes', 4], ['promotion', 2]] as const)('rules 10: a %s promise earns +%i when made', (kind, made) => {
  const s = createCareer(1);
  const p = kind === 'minutes' ? members(s, s.userClub, 'senior')[0] : members(s, s.userClub, 'academy')[0];
  p.trust = 50;
  expect(answerTalk(s, talkStory(s, p.id, kind), `pledge-${kind}`)).toBeNull();
  expect(p.trust).toBe(50 + made);
});

test('rules 10: a kept promotion earns +6', () => {
  const s = createCareer(1);
  const p = members(s, s.userClub, 'academy')[0];
  p.trust = 50; p.squad = 'senior';
  s.pledges = [{ id: 'x', personId: p.id, clubId: s.userClub, kind: 'promotion', made: 0, roundsLeft: 4, minutes: 0, status: 'open' }];
  talkRound(s, [], {});
  expect(s.pledges[0].status).toBe('kept');
  expect(p.trust).toBe(56);
});

test('rules 10: chances count matches since joining that the player was fit for', () => {
  let s = createCareer(1);
  const [a, b] = members(s, s.userClub, 'senior');
  s.people[b.id].injuredUntil = 400;
  s = playMatch(s);
  expect(s.people[a.id].chances!.minutes).toHaveLength(1);
  expect(s.people[b.id].chances).toBeUndefined();
  s = parseSave(serialize(playMatch(s)));
  expect(s.people[a.id].chances!.minutes).toHaveLength(2);
});

test('rules 10: refusal needs seven chances, little football and lost trust', () => {
  const s = createCareer(1);
  const p = members(s, s.userClub, 'senior').find((x) => wishOf(s.seed, x) === 'minutes' || wishOf(s.seed, x) === 'stage')!;
  p.born = s.day - 24 * 364;
  const set = (n: number, m: number, trust: number) => { p.chances = { club: s.userClub, minutes: Array(n).fill(m) }; p.trust = trust; return renewalRefusal(s, p); };
  expect(set(TALK.sustained - 1, 0, 0)).toBeNull();
  expect(set(TALK.sustained, 0, 0)).not.toBeNull();
  expect(set(TALK.sustained, 0, TALK.refuseTrust)).toBeNull();
  expect(set(TALK.sustained, 90, 0)).toBeNull();
  // A record from another club says nothing here.
  p.chances = { club: 'elsewhere', minutes: Array(10).fill(0) }; p.trust = 0;
  expect(renewalRefusal(s, p)).toBeNull();
});

test('a focus redistributes growth and adds none, at equal minutes', () => {
  const base = createCareer(1);
  const p = members(base, base.userClub, 'academy').find((x) => x.role === 'CB' || x.role === 'CM')!;
  const run = (focus: 'A' | null) => playMatch(must(base, { type: 'focus', personId: p.id, focus })).people[p.id];
  const even = run(null), focused = run('A');
  expect(ovr(focused)).toBeCloseTo(ovr(even), 3);
  expect(familyMean(focused.skills, 'A')).toBeGreaterThan(familyMean(even.skills, 'A'));
});

test('an injured first keeper hands the whole match to the reserve', () => {
  const s = academyOf(2, 10);
  const [first, second] = members(s, s.userClub, 'academy').filter((p) => p.role === 'GK').sort((a, b) => ovr(b) - ovr(a));
  first.injuredUntil = 400;
  const { gained } = academyRound(s);
  expect(gained.filter((x) => x.p.role === 'GK').map((x) => [x.p.id, x.minutes])).toEqual([[second.id, 90]]);
});

/** A computer club's ambitious regular, and a clearly weaker computer club. */
function stepDown(s: GameState) {
  const clubs = Object.values(s.clubs).filter((c) => c.id !== s.userClub).sort((a, b) => b.strength - a.strength);
  const strong = clubs[0], weak = clubs.at(-1)!;
  strong.strength = 80; weak.strength = 50;
  const p = members(s, strong.id, 'senior').find((x) => wishOf(s.seed, x) === 'stage')!;
  p.born = s.day - 24 * 364;
  p.chances = { club: strong.id, minutes: Array(TALK.sustained).fill(90) };
  return { p, strong: strong.id, weak: weak.id };
}

test('rules 10: only an established regular refuses a step down', () => {
  const s = createCareer(1);
  const { p, weak } = stepDown(s);
  expect(moveRefusal(s, p, weak)).not.toBeNull();
  p.chances!.minutes = p.chances!.minutes.slice(1);
  expect(moveRefusal(s, p, weak)).toBeNull();
});

/** Make this player an expiring, unused, distrustful defender who is far better than anyone he could be replaced by. */
function refuser(s: GameState) {
  for (const club of Object.keys(s.clubs).filter((c) => c !== s.userClub)) {
    const defenders = members(s, club, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF');
    const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes');
    if (!p || defenders.length <= COVERAGE.DEF) continue;
    p.born = s.day - 24 * 364;
    p.skills = p.skills.map(() => 90);
    p.contract!.until = s.season;
    p.trust = 0;
    p.chances = { club, minutes: Array(TALK.sustained).fill(0) };
    return { p, club };
  }
  throw new Error('no suitable defender');
}

test.each([1, 2, 3])('rules 10, seed %i: a player who walks out of a computer club is not signed straight back', (seed) => {
  const s = playSeason(createCareer(seed));
  const { p, club } = refuser(s);
  expect(renewalRefusal(s, p)).not.toBeNull();
  const after = fullSeasonEnd(s);
  expect(after.people[p.id].clubId).not.toBe(club);
});

test('rules 10: a squad rebuild does not renew a refuser while anyone else can fill the place', () => {
  const s = createCareer(1);
  const { p, club } = refuser(s);
  rebuildSquad(s, club, [p], 0, () => {});
  expect(s.people[p.id].clubId).not.toBe(club);
});

test('a brief stay reads as one arrival and one exit, and again after re-signing', () => {
  let { s, id } = signYouth(createCareer(1));
  s = release(s, id);
  const moves = (x: GameState) => timeline(x, x.people[id]).map((m) => m.text).filter((t) => /^(Joined|Left|Was in)/.test(t)).map((t) => t.split(' ')[0]);
  expect(moves(s)).toEqual(['Joined', 'Left']);
  s = parseSave(serialize(must(s, { type: 'signTrial', personId: id, to: 'academy' })));
  expect(moves(s)).toEqual(['Joined', 'Left', 'Joined']);
});

test('an honour after an immediate promotion still earns no academy recognition', () => {
  let { s, id } = signYouth(createCareer(1));
  s.people[id].born = s.day - 17 * 364;
  s = parseSave(serialize(playMatch(must(s, { type: 'promote', personId: id }))));
  const before = academyRecognition(s);
  s.milestones.push({ id: 'm-late', day: s.day, personId: id, clubId: s.userClub, type: 'award-youth', text: 'Later honour' });
  expect(academyRecognition(s)).toEqual(before);
  expect(timeline(s, s.people[id]).map((m) => m.type)).toContain('professional');
});

test('a change of focus starts the comparison afresh', () => {
  let s = createCareer(1);
  const id = learner(s).id;
  s = playMatch(must(s, { type: 'focus', personId: id, focus: 'A' }));
  expect(s.people[id].skillStart).toMatchObject({ focus: 'A', day: 21 });
  s = parseSave(serialize(playMatch(must(s, { type: 'focus', personId: id, focus: 'C' }))));
  expect(s.people[id].skillStart!.focus).toBe('C');
  expect(s.people[id].skillStart!.day).toBeGreaterThan(21);
});

test('a save from the first schema 15 build loads, keeps its history and starts the comparison again', () => {
  const text = gunzipSync(readFileSync(new URL('./fixtures/schema15-9e5c540-save.json.gz', import.meta.url))).toString();
  const was = JSON.parse(text) as GameState;
  const old = Object.values(was.people).filter((p) => p.skillStart);
  expect(old.length).toBeGreaterThan(0);
  const s = parseSave(text);
  for (const p of old) expect(s.people[p.id].skillStart).toBeUndefined();
  expect(s.fixtures).toEqual(was.fixtures);
  expect(s.milestones).toEqual(was.milestones);
  for (const p of Object.values(was.people)) {
    expect([s.people[p.id].retrain, s.people[p.id].schooled, s.people[p.id].chances]).toEqual([p.retrain, p.schooled, p.chances]);
  }
  const later = parseSave(serialize(playMatch(s)));
  expect(later.people[old[0].id].skillStart).toMatchObject({ day: expect.any(Number) });
  // Anything else malformed is still refused.
  for (const bad of [{ season: 0 }, { season: 0, means: [1], day: 0 }, { season: 0, means: 'x' }]) {
    const damaged = JSON.parse(text);
    damaged.people[old[0].id].skillStart = bad;
    expect(() => parseSave(JSON.stringify(damaged))).toThrow();
  }
});

test('the first academy day is the day of the interval or match, not the start of the season', () => {
  let s = atDayEight(createCareer(1));
  const signed = signYouth(s);
  const id = signed.id;
  s = parseSave(serialize(playMatch(signed.s)));
  const day = s.people[id].schooled![s.userClub];
  expect(day).toBe(21);
  const honoured = (on: number) => {
    const x = parseSave(serialize(s));
    x.milestones.push({ id: 'm-h', day: on, personId: id, clubId: x.userClub, type: 'award-youth', text: 'Honour' });
    return academyRecognition(x).honoured - academyRecognition(s).honoured;
  };
  expect(honoured(day - 1)).toBe(0);
  expect(honoured(day)).toBe(1);
});

/** A player of the manager's club who will not sign again, with contracts run by hand or by the staff. */
function walkout(seed: number, byHand: boolean) {
  let s = playSeason(createCareer(seed));
  if (byHand) s = must(s, { type: 'delegate', key: 'contracts', value: false });
  const defenders = members(s, s.userClub, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF');
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes')!;
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  p.born = s.day - 24 * 364; p.skills = p.skills.map(() => 70); p.contract!.until = s.season; p.trust = 0;
  p.chances = { club: s.userClub, minutes: Array(TALK.sustained).fill(0) };
  expect(renewalRefusal(s, p)).not.toBeNull();
  return { s: parseSave(serialize(fullSeasonEnd(s))), id: p.id };
}

test.each([true, false])('a walkout cannot be re-signed by the same club for a season (contracts by hand: %s)', (byHand) => {
  const { s, id } = walkout(1, byHand);
  const p = s.people[id];
  expect(p.clubId).not.toBe(s.userClub);
  expect(walkedOut(s, s.userClub, id)).toBe(true);
  if (p.clubId === null) {
    expect(signTrialError(s, s.userClub, p, 'senior')).toMatch(/will not come back/);
    expect(queueTrialError({ ...s, day: s.season * 364 + 40 }, s.userClub, p)).toMatch(/will not come back/);
    expect(dispatch(s, { type: 'signTrial', personId: id, to: 'senior' }).error).toMatch(/will not come back/);
    // The last resort for an otherwise illegal side, and every other club, are unaffected.
    expect(signTrialError(s, s.userClub, p, 'senior', true) ?? '').not.toMatch(/will not come back/);
    const other = Object.keys(s.clubs).find((c) => c !== s.userClub)!;
    expect(signTrialError(s, other, p, 'senior') ?? '').not.toMatch(/will not come back/);
  } else {
    expect(userBid(s, id, 100)).toMatch(/will not come back/);
  }
  // The following rollover lifts it.
  const next = parseSave(serialize(fullSeason(s)));
  expect(walkedOut(next, next.userClub, id)).toBe(false);
});

test('an ordinary expiry leaves no restriction', () => {
  let s = must(createCareer(1), { type: 'delegate', key: 'contracts', value: false });
  s = fullSeason(s);
  expect(Object.keys(s.done).filter((k) => k.startsWith('refused:'))).toEqual([]);
});

test('a refuser released by a squad rebuild is remembered, and cannot bid his way back', () => {
  const s = createCareer(1);
  s.season = 1; s.day = 364;
  const { p, club } = refuser(s);
  rebuildSquad(s, club, [p], 0, () => {});
  expect(walkedOut(s, club, p.id)).toBe(true);
  expect(signTrialError(s, club, s.people[p.id], 'senior')).not.toBeNull();
});
