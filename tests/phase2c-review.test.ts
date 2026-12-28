// Regressions from the independent Phase 2C review on issue #1.
import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playMatch, settle } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { answerTalk, renewalRefusal, talkRound, wishOf } from '../src/sim/personality';
import { familyMean, ovr } from '../src/sim/ratings';
import { TALK } from '../src/sim/rules';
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

test('a plan the staff set at the opening counts for the whole first interval', () => {
  const s = createCareer(1);
  const after = playMatch(s);
  for (const p of Object.values(after.people)) if (p.retrain) expect(p.retrain.from).toBe(0);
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
  const again = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
  if (!again.error) {
    const texts = timeline(again.state, again.state.people[id]).map((m) => m.text);
    expect(texts.filter((t) => t.startsWith('Left'))).toHaveLength(1);
    expect(texts.filter((t) => t.startsWith('Joined')).length).toBeGreaterThanOrEqual(2);
  }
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

test('an older career keeps credit for a documented promotion, and gains none without one', () => {
  const s = { ...createCareer(1), rules: 4 };
  const [promoted, other] = members(s, s.userClub, 'academy');
  s.milestones.push({ id: 'm-pro', day: s.day, personId: promoted.id, clubId: s.userClub, type: 'professional', text: 'First professional contract' });
  const after = playMatch(s);
  expect(creditDay(after, after.people[promoted.id])).not.toBeNull();
  expect(creditDay(after, after.people[other.id])).toBeNull();
  expect(after.people[other.id].schooled).toBeUndefined();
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
