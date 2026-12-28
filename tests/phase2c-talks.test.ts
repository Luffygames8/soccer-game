// Phase 2C-5 talks and promises (rules 8): what players ask and when (rounds 2 and 7 only, at most two a season,
// one open talk or promise at a time), the answers and their exact effects on trust, frustration and attachment
// (clamped to 0-100), how a promise is kept, broken or voided, the rollover, the refusal rules for renewals and
// moves, save checks, and a measured run over 10 seasons on seeds 1-4 (printed). The farming measure over 10
// seasons is gated behind TALKS_FARM=1 to keep this file under its 40-second budget. SOURCE GAP tests use
// test.fails: they pass while the source still accepts a damaged save, and turn red once it refuses it.
// Careers are natural (createCareer, rules 8) unless a test is labelled CONTROLLED: a hand-built pledge, story or
// round result that the calendar cannot produce on its own. Nothing here changes product code.
import { beforeAll, describe, expect, test } from 'vitest';
import { createCareer, dispatch, must } from './helpers';
import { pendingDecisions } from '../src/sim/decisions';
import { decide } from '../src/sim/media';
import { minutesShare, moveRefusal, renewalRefusal, talkRound, talksOn, wishOf } from '../src/sim/personality';
import { promote, promoteError, renewError } from '../src/sim/market';
import { COVERAGE, ROLE_LINE, ROUND_DAYS, SENIOR_MAX, SENIOR_MIN, TALK, YEAR, RULES_VERSION } from '../src/sim/rules';
import { parseSave, serialize, SaveError } from '../src/sim/save';
import { ovr } from '../src/sim/ratings';
import { members } from '../src/sim/squad';
import { allClubs } from '../src/sim/leagues';
import { emptyLine, lineCounts } from '../src/sim/generate';
import { seasonComplete } from '../src/sim/season';
import type { Fixture, GameState, MatchResult, Person, Story } from '../src/sim/types';

const clone = <T,>(x: T): T => structuredClone(x);
const SEEDS = [1, 2, 3, 4];
const WAITING = 'Answer what is waiting first, or let it lapse';
const REFUSAL = 'They will not renew: too little football, and they no longer believe it will change';
const ASK_DAYS = TALK.askRounds.map((r) => ROUND_DAYS[r]);
/** Day within the season, for a day counted from the start of the game. */
const seasonDay = (day: number): number => day - Math.floor(day / YEAR) * YEAR;

type Chooser = (st: Story) => string;
/** The always-pledges manager: the first answer offered on a talk is the promise; anything else goes to staff. */
const pledgeChoice: Chooser = (st) => (st.type === 'talk' ? st.decision!.options[0].id : 'staff');

/** Answers whatever is waiting: offers declined, interviews answered by the chooser. */
function answerAll(s: GameState, choose: Chooser): GameState {
  if (pendingDecisions(s).some((d) => d.kind === 'offer')) s = must(s, { type: 'declineOffers' });
  for (const d of pendingDecisions(s)) {
    const st = s.stories.find((x) => x.id === d.id)!;
    s = must(s, { type: 'decide', storyId: d.id, choice: choose(st) });
  }
  return s;
}

/** Matches this season that the manager's club has played. */
const played = (s: GameState): number =>
  s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === s.userClub || f.away === s.userClub)).length;

/** CONTROLLED: a round result for the manager's club. Only the fields talkRound reads are filled in. */
function roundOf(s: GameState, minutes: [string, number][], day = s.day): Fixture[] {
  const other = s.fixtureClubs.find((c) => c !== s.userClub)!;
  const result = {
    home: { goals: 0 }, away: { goals: 0 },
    players: minutes.map(([personId, m]) => ({ personId, clubId: s.userClub, minutes: m })),
    goals: [], stints: [], shots: [], duels: [], notes: [],
  };
  return [{ id: `controlled:${day}`, season: s.season, round: 0, day, home: s.userClub, away: other, result: result as unknown as MatchResult }];
}

/** CONTROLLED: a talk as the calendar would have left it, unanswered, for the named player. */
function talkFor(s: GameState, p: Person, kind: 'minutes' | 'promotion' = 'minutes', id = `talk:${s.season}:${s.day}:${p.id}`): Story {
  return {
    id, day: s.day, type: 'talk', personId: p.id, clubId: s.userClub, verified: true,
    headline: 'controlled', body: 'controlled', reactions: [], effects: [],
    decision: {
      options: [{ id: `pledge-${kind}`, label: 'pledge' }, { id: 'honest', label: 'honest' }, { id: 'staff', label: 'staff' }],
      deadline: s.day + 20, chosen: null,
    },
  };
}

const senior = (s: GameState): Person => members(s, s.userClub, 'senior')[0];
const academy = (s: GameState): Person => members(s, s.userClub, 'academy')[0];
const otherClub = (s: GameState): string => s.fixtureClubs.find((c) => c !== s.userClub)!;

/** CONTROLLED: the one open promise, as an answer to a talk would have left it. */
function openPledge(s: GameState, p: Person, kind: 'minutes' | 'promotion' = 'minutes', id = 'controlled-pledge'): NonNullable<GameState['pledges']>[number] {
  s.pledges = [{ id, personId: p.id, clubId: s.userClub, kind, made: s.day, roundsLeft: TALK.rounds, minutes: 0, status: 'open' }];
  return s.pledges[0];
}

// ---- Play helpers for natural careers. The pledge manager answers talks with the promise, declines offers, and
// lets staff handle everything else, so the calendar, not a stuck pause, decides how far a season goes.

interface Run {
  seed: number;
  talks: Map<string, { season: number; day: number; kind: string }>;
  pledges: Map<string, { kind: string; status: string }>;
  oneOpenViolations: number;
  candidates: number;
  candidatesLeft: number;
  neededRefusedLeft: number;
  squadProblems: string[];
  trustDeltas: { kind: string; status: string; delta: number }[];
  promoted: { ready: boolean }[];
  rounds: number;
}

const newRun = (seed: number): Run => ({
  seed, talks: new Map(), pledges: new Map(), oneOpenViolations: 0, candidates: 0, candidatesLeft: 0,
  neededRefusedLeft: 0, squadProblems: [], trustDeltas: [], promoted: [], rounds: 0,
});

function observe(s: GameState, run: Run): void {
  for (const x of s.stories) {
    if (x.type === 'talk' && !run.talks.has(x.id)) {
      run.talks.set(x.id, { season: Math.floor(x.day / YEAR), day: seasonDay(x.day), kind: x.decision!.options[0].id });
    }
  }
  for (const x of s.pledges ?? []) run.pledges.set(x.id, { kind: x.kind, status: x.status });
  const openTalks = s.stories.filter((x) => x.type === 'talk' && x.decision && !x.decision.chosen).length;
  const openPledges = (s.pledges ?? []).filter((x) => x.status === 'open').length;
  if (openTalks + openPledges > 1) run.oneOpenViolations++;
}

/** Plays one match for the manager's club, answering as the pledge manager, and records what happened. */
function playMatch(s: GameState, run: Run | null, farm = false): GameState {
  const before = played(s);
  for (let guard = 0; guard < 10 && played(s) === before; guard++) {
    s = answerAll(s, pledgeChoice);
    if (farm && run) {
      // A farming manager promotes a pledged academy player as soon as the club allows it.
      for (const x of s.pledges ?? []) {
        if (x.status !== 'open' || x.kind !== 'promotion') continue;
        const p = s.people[x.personId];
        if (p.squad !== 'academy' || promoteError(s, p)) continue;
        const sen = members(s, s.userClub, 'senior').map(ovr).sort((a, b) => b - a);
        const bar = sen.length > SENIOR_MIN - 1 ? sen[SENIOR_MIN - 1] - 4 : 0;
        run.promoted.push({ ready: ovr(p) >= bar });
        const out = dispatch(s, { type: 'promote', personId: p.id });
        if (!out.error) s = out.state;
      }
    }
    const open = (s.pledges ?? []).filter((x) => x.status === 'open').map((x) => ({ id: x.id, kind: x.kind, trust: s.people[x.personId].trust }));
    const out = dispatch(s, { type: 'play' });
    if (out.error) throw new Error(`play: ${out.error}`);
    s = out.state;
    if (run) {
      for (const o of open) {
        const now = (s.pledges ?? []).find((x) => x.id === o.id);
        if (now && now.status !== 'open') run.trustDeltas.push({ kind: o.kind, status: now.status, delta: s.people[now.personId].trust - o.trust });
      }
      observe(s, run);
    }
  }
  if (played(s) === before) throw new Error('the match never happened');
  if (run) run.rounds++;
  return s;
}

/** Ends the season: staff take the contracts, unanswered talks are settled, and the rollover runs. */
function endSeason(s: GameState, run: Run | null): GameState {
  const season = s.season;
  const candidates: { id: string; clubId: string; needed: boolean }[] = [];
  if (run) {
    // Expiring senior players whose renewal conditions are met, read before the rollover.
    for (const c of allClubs(s)) {
      const squad = members(s, c, 'senior');
      for (const p of squad) {
        if (p.temporary || !p.contract || p.contract.until > s.season || !renewalRefusal(s, p)) continue;
        const line = ROLE_LINE[p.role];
        candidates.push({ id: p.id, clubId: c, needed: lineCounts(squad)[line] <= COVERAGE[line] });
      }
    }
    run.candidates += candidates.length;
  }
  for (let guard = 0; guard < 10 && s.season === season; guard++) {
    s = answerAll(s, pledgeChoice);
    const out = dispatch(s, { type: 'endSeason', letContractsLapse: true });
    if (out.error) throw new Error(`endSeason: ${out.error}`);
    s = out.state;
  }
  if (s.season !== season + 1) throw new Error('the season never rolled over');
  if (run) {
    observe(s, run);
    for (const c of candidates) {
      if (s.people[c.id].clubId !== c.clubId) { run.candidatesLeft++; if (c.needed) run.neededRefusedLeft++; }
    }
    for (const c of allClubs(s)) {
      const squad = members(s, c, 'senior');
      if (squad.length < SENIOR_MIN || squad.length > SENIOR_MAX) run.squadProblems.push(`season ${season} ${c}: ${squad.length} senior`);
      const counts = lineCounts(squad);
      for (const line of Object.keys(COVERAGE) as (keyof typeof COVERAGE)[]) {
        if (counts[line] < COVERAGE[line]) run.squadProblems.push(`season ${season} ${c}: ${counts[line]} ${line}`);
      }
    }
  }
  return s;
}

/** A natural career with contracts and squad given to staff, so every club runs the same rollover rules. */
function staffedCareer(seed: number): GameState {
  let s = createCareer(seed);
  s = must(s, { type: 'delegate', key: 'contracts', value: true });
  s = must(s, { type: 'delegate', key: 'squad', value: true });
  return s;
}

/** One whole natural season under the pledge manager. */
function playSeason(s: GameState, run: Run | null = null, farm = false): GameState {
  while (played(s) < 14) s = playMatch(s, run, farm);
  return endSeason(s, run);
}

/** A natural career that stops on an unanswered talk (not an offer) when one arrives, or null. */
function unansweredTalk(seed: number): GameState | null {
  let s = createCareer(seed);
  for (let guard = 0; guard < 400; guard++) {
    const out = dispatch(s, { type: 'play' });
    if (out.error === WAITING) {
      const talkWaiting = pendingDecisions(s).some((d) => d.kind === 'interview' && s.stories.find((x) => x.id === d.id)?.type === 'talk');
      if (talkWaiting) return s;
      // Something else is waiting: staff or the offers answer it, and the calendar goes on.
      s = answerAll(s, () => 'staff');
      continue;
    }
    if (out.error) return null;
    s = out.state;
    if (seasonComplete(s)) return null;
  }
  return null;
}

let base: Run[] = [];
beforeAll(() => {
  base = SEEDS.map((seed) => {
    const run = newRun(seed);
    let s = staffedCareer(seed);
    observe(s, run);
    for (let k = 0; k < 10; k++) s = playSeason(s, run);
    return run;
  });
}, 600_000);

describe('asks: two a season, only in rounds 2 and 7, one open at a time', () => {
  test('every talk falls on round index 2 or 7, and no season has more than two (seeds 1-4, 10 seasons)', () => {
    for (const run of base) {
      const bySeason = new Map<number, number>();
      for (const t of run.talks.values()) {
        expect(ASK_DAYS, `seed ${run.seed}: talk on season day ${t.day}`).toContain(t.day);
        bySeason.set(t.season, (bySeason.get(t.season) ?? 0) + 1);
      }
      for (const [season, n] of bySeason) expect(n, `seed ${run.seed}, season ${season}`).toBeLessThanOrEqual(2);
    }
  });

  test('no two talks or promises are open together at any point (seeds 1-4, 10 seasons)', () => {
    for (const run of base) expect(run.oneOpenViolations, `seed ${run.seed}`).toBe(0);
  });

  test('CONTROLLED: a walk through every round asks only on rounds 2 and 7, and an unanswered talk blocks the next', () => {
    const start = createCareer(1);
    const asked: number[] = [];
    let st = clone(start);
    for (const r of ROUND_DAYS.keys()) {
      st.day = ROUND_DAYS[r];
      const before = st.stories.length;
      talkRound(st, roundOf(st, []), {});
      if (st.stories.length > before) {
        asked.push(r);
        st = must(st, { type: 'decide', storyId: st.stories.at(-1)!.id, choice: 'staff' });
      }
    }
    expect(asked).toEqual([2, 7]);

    st = clone(start);
    st.day = ROUND_DAYS[2];
    talkRound(st, roundOf(st, []), {});
    expect(st.stories.filter((x) => x.type === 'talk' && !x.decision!.chosen).length).toBe(1);
    st.day = ROUND_DAYS[7];
    talkRound(st, roundOf(st, []), {});
    expect(st.stories.filter((x) => x.type === 'talk').length, 'round 7 blocked while round 2 is unanswered').toBe(1);
  });

  test('CONTROLLED: an open promise blocks a new talk even on an ask day', () => {
    const s = clone(createCareer(1));
    openPledge(s, senior(s));
    s.day = ROUND_DAYS[2];
    talkRound(s, roundOf(s, []), {});
    expect(s.stories.filter((x) => x.type === 'talk').length).toBe(0);
  });
});

describe('delegated interviews: staff answer at once', () => {
  test('with delegation.interviews on, each talk is answered by staff in the round it arrives, and nothing waits', () => {
    let s = createCareer(1);
    s = must(s, { type: 'delegate', key: 'interviews', value: true });
    for (let r = 0; r < 14; r++) {
      s = playMatch(s, null);
      expect(pendingDecisions(s).filter((d) => d.kind === 'interview')).toEqual([]);
    }
    const talks = s.stories.filter((x) => x.type === 'talk');
    for (const x of talks) {
      expect(x.decision!.chosen).toBe('staff');
      expect(x.effects).toContain('The staff spoke to them');
    }
    expect(s.pledges ?? []).toEqual([]);
    console.log(`[delegated interviews, seed 1, one season] talks answered by staff at once: ${talks.length}`);
  });
});

describe('answers: refused when repeated or unknown, and deadlines pause Play', () => {
  // The first natural career (seeds 1-4) that stops on an unanswered talk; computed once.
  let waiting: GameState | null | undefined;
  const talkWaiting = (): GameState => {
    if (waiting === undefined) waiting = SEEDS.map(unansweredTalk).find((x) => x !== null) ?? null;
    if (!waiting) throw new Error('no natural career stopped on a talk for seeds 1-4');
    return waiting;
  };

  test('a natural talk waiting on the manager pauses Play, and advancing stops at its deadline', () => {
    const s = talkWaiting();
    const talk = pendingDecisions(s).find((d) => d.kind === 'interview')!;
    expect(dispatch(s, { type: 'play' }).error).toBe(WAITING);
    const adv = dispatch(s, { type: 'advance' }).state;
    expect(adv.day).toBeLessThanOrEqual(talk.deadline);
    expect(dispatch(adv, { type: 'play' }).error).toBe(WAITING);
  });

  test('a reloaded save keeps the same pending talk, the same deadline and the pause', () => {
    const s = talkWaiting();
    const reloaded = parseSave(serialize(s));
    expect(pendingDecisions(reloaded)).toEqual(pendingDecisions(s));
    expect(dispatch(reloaded, { type: 'play' }).error).toBe(WAITING);
  });

  test('an unknown answer is refused and leaves the talk open; a second answer is refused', () => {
    const s = talkWaiting();
    const talk = pendingDecisions(s).find((d) => d.kind === 'interview')!;
    const story = s.stories.find((x) => x.id === talk.id)!;
    const bad = dispatch(s, { type: 'decide', storyId: talk.id, choice: 'pledge-bribe' });
    expect(bad.error).toBe('Not one of the answers');
    expect(bad.state).toBe(s);
    expect(story.decision!.chosen).toBeNull();
    // The promise the talk actually offers (its first option), not a fixed one.
    const first = dispatch(s, { type: 'decide', storyId: talk.id, choice: story.decision!.options[0].id });
    expect(first.error).toBeNull();
    const again = dispatch(first.state, { type: 'decide', storyId: talk.id, choice: 'honest' });
    expect(again.error).toBe('Already settled');
    expect(again.state).toBe(first.state);
  });

  test('CONTROLLED: older media decisions validate choices too (an outburst offers two answers)', () => {
    const s = clone(createCareer(1));
    s.stories.push({
      id: 'controlled:outburst', day: s.day, type: 'outburst', personId: senior(s).id, clubId: s.userClub, verified: true,
      headline: 'c', body: 'c', reactions: [], effects: [],
      decision: { options: [{ id: 'apologise', label: 'a' }, { id: 'back', label: 'b' }], deadline: s.day + 14, chosen: null },
    });
    expect(decide(s, 'controlled:outburst', 'pledge-minutes')).toBe('Not one of the answers');
    expect(s.stories.at(-1)!.decision!.chosen).toBeNull();
    expect(decide(s, 'controlled:outburst', 'staff')).toBeNull();
    expect(decide(s, 'controlled:outburst', 'back')).toBe('Already settled');
  });
});

describe('promises: kept once, broken once, voided, injury and rounds', () => {
  test('CONTROLLED: kept once 240 minutes are passed, in the third match, with exact effects, and never kept twice', () => {
    const s = clone(createCareer(1));
    const p = senior(s);
    p.trust = 50; p.frustration = 40; p.attachment[s.userClub] = 20;
    const pledge = openPledge(s, p, 'minutes');
    const injured = { [p.id]: 0 };
    talkRound(s, roundOf(s, [[p.id, 90]]), injured);
    talkRound(s, roundOf(s, [[p.id, 90]]), injured);
    expect(pledge).toMatchObject({ status: 'open', minutes: 180, roundsLeft: 2 });
    expect(p.trust).toBe(50);
    talkRound(s, roundOf(s, [[p.id, 90]]), injured);
    expect(pledge.status).toBe('kept');
    expect(p.trust).toBe(62);
    expect(p.frustration).toBe(30);
    expect(p.attachment[s.userClub]).toBe(23);
    expect(s.milestones.filter((m) => m.type === 'trust').length).toBe(1);
    talkRound(s, roundOf(s, [[p.id, 90]]), injured);
    expect(p.trust).toBe(62);
    expect(p.attachment[s.userClub]).toBe(23);
    expect(s.milestones.filter((m) => m.type === 'trust').length).toBe(1);
  });

  test('CONTROLLED: broken after four matches short of the minutes, with exact effects, and not before the fourth', () => {
    const s = clone(createCareer(1));
    const p = senior(s);
    p.trust = 50; p.frustration = 40; p.attachment[s.userClub] = 20;
    const pledge = openPledge(s, p, 'minutes');
    const injured = { [p.id]: 0 };
    for (let i = 0; i < 3; i++) talkRound(s, roundOf(s, [[p.id, 0]]), injured);
    expect(pledge.status).toBe('open');
    expect(p.trust).toBe(50);
    talkRound(s, roundOf(s, [[p.id, 0]]), injured);
    expect(pledge.status).toBe('broken');
    expect(p.trust).toBe(30);
    expect(p.frustration).toBe(70);
    expect(p.attachment[s.userClub]).toBe(15);
    talkRound(s, roundOf(s, [[p.id, 90]]), injured);
    expect(p.trust).toBe(30);
    expect(p.attachment[s.userClub]).toBe(15);
  });

  test('CONTROLLED: a match the player was injured for counts neither as minutes nor as a round', () => {
    const s = clone(createCareer(1));
    const p = senior(s);
    const pledge = openPledge(s, p, 'minutes');
    for (let i = 0; i < 6; i++) talkRound(s, roundOf(s, [[p.id, 90]]), { [p.id]: 5 });
    expect(pledge).toMatchObject({ status: 'open', roundsLeft: TALK.rounds, minutes: 0 });
    talkRound(s, roundOf(s, [[p.id, 90]]), { [p.id]: 0 });
    expect(pledge).toMatchObject({ status: 'open', roundsLeft: TALK.rounds - 1, minutes: 90 });
  });

  test('CONTROLLED: a player missing from the line-up counts as a round with no minutes', () => {
    const s = clone(createCareer(1));
    const pledge = openPledge(s, senior(s), 'minutes');
    talkRound(s, roundOf(s, []), {});
    expect(pledge).toMatchObject({ status: 'open', roundsLeft: TALK.rounds - 1, minutes: 0 });
  });

  test('CONTROLLED: transfer, release and retirement each void an open promise, with no effects', () => {
    const cases: [string, (p: Person, s: GameState) => void][] = [
      ['transfer', (p, s) => { p.clubId = otherClub(s); }],
      ['release', (p) => { p.clubId = null; p.squad = 'free'; }],
      ['retirement', (p) => { p.clubId = null; p.squad = 'retired'; }],
    ];
    for (const [name, change] of cases) {
      const s = clone(createCareer(1));
      const p = senior(s);
      p.trust = 50; p.frustration = 40;
      const pledge = openPledge(s, p, 'minutes');
      change(p, s);
      talkRound(s, roundOf(s, [[p.id, 90]]), {});
      expect(pledge.status, name).toBe('void');
      expect(p.trust, name).toBe(50);
      expect(p.frustration, name).toBe(40);
      expect(s.inbox.some((m) => m.id.startsWith('in-pledge-')), name).toBe(false);
    }
  });

  test('CONTROLLED: a promotion promise is kept when the player reaches the senior squad', () => {
    const s = clone(createCareer(1));
    s.rules = 9; // the values and measure before rules 10
    const a = academy(s);
    a.trust = 50; a.frustration = 40; a.attachment[s.userClub] = 20;
    const pledge = openPledge(s, a, 'promotion');
    promote(s, a.id);
    talkRound(s, roundOf(s, []), {});
    expect(pledge.status).toBe('kept');
    expect(a.trust).toBe(62);
    expect(a.frustration).toBe(30);
    expect(a.attachment[s.userClub]).toBe(23);
  });

  test('CONTROLLED: a promotion promise not met within the window is broken like any other', () => {
    const s = clone(createCareer(1));
    const a = academy(s);
    a.trust = 50;
    const pledge = openPledge(s, a, 'promotion');
    for (let i = 0; i < TALK.rounds; i++) talkRound(s, roundOf(s, []), {});
    expect(pledge.status).toBe('broken');
    expect(a.trust).toBe(30);
  });

  test('CONTROLLED: a broken promise to an outspoken player publishes exactly one story; a quiet player publishes none', () => {
    const loud = clone(createCareer(1));
    const p = senior(loud);
    p.traits.outspokenness = 60;
    openPledge(loud, p, 'minutes', 'loud');
    for (let i = 0; i < TALK.rounds; i++) talkRound(loud, roundOf(loud, [[p.id, 0]]), {});
    expect(loud.stories.filter((x) => x.type === 'outburst').map((x) => x.id)).toEqual(['broken:loud']);
    talkRound(loud, roundOf(loud, [[p.id, 0]]), {});
    expect(loud.stories.filter((x) => x.type === 'outburst').length).toBe(1);

    const quiet = clone(createCareer(1));
    const q = senior(quiet);
    q.traits.outspokenness = 59;
    const pledge = openPledge(quiet, q, 'minutes', 'quiet');
    for (let i = 0; i < TALK.rounds; i++) talkRound(quiet, roundOf(quiet, [[q.id, 0]]), {});
    expect(pledge.status).toBe('broken');
    expect(quiet.stories.filter((x) => x.type === 'outburst').length).toBe(0);
  });

  test('CONTROLLED: a promise is made only to a player at the manager\'s club', () => {
    const s = clone(createCareer(1));
    const p = senior(s);
    p.clubId = otherClub(s);
    const story = talkFor(s, p, 'minutes');
    s.stories.push(story);
    expect(decide(s, story.id, 'pledge-minutes')).toBeNull();
    expect(s.pledges ?? []).toEqual([]);
    expect(story.effects).toEqual([]);
  });
});

describe('answer effects: exact and clamped', () => {
  test('CONTROLLED: a promise made gives trust +4 and frustration -15; staff change nothing', () => {
    const s = clone(createCareer(1));
    s.rules = 9; // the values and measure before rules 10
    const p = senior(s);
    p.trust = 50; p.frustration = 40;
    const story = talkFor(s, p, 'promotion');
    s.stories.push(story);
    expect(decide(s, story.id, 'pledge-promotion')).toBeNull();
    expect(p.trust).toBe(54);
    expect(p.frustration).toBe(25);
    expect(s.pledges!.length).toBe(1);
    expect(s.pledges![0]).toMatchObject({ kind: 'promotion', status: 'open', roundsLeft: TALK.rounds, minutes: 0, made: s.day });

    const other = members(s, s.userClub, 'senior')[1];
    other.trust = 50; other.frustration = 40;
    const staffed = talkFor(s, other, 'minutes', 'talk:staff');
    s.stories.push(staffed);
    expect(decide(s, staffed.id, 'staff')).toBeNull();
    expect(other.trust).toBe(50);
    expect(other.frustration).toBe(40);
    expect(staffed.effects).toEqual(['The staff spoke to them']);
  });

  test('CONTROLLED: an honest answer goes one way for a player at the threshold of 50 and the other below it', () => {
    const cases: [number, number, number, number][] = [
      // professionalism, resilience, trust change, frustration change
      [50, 50, 4, -10], // average exactly 50 takes it as respect
      [49, 50, -4, 10], // average 49.5 does not
      [100, 100, 4, -10],
      [0, 0, -4, 10],
    ];
    for (const [prof, res, dt, df] of cases) {
      const s = clone(createCareer(1));
      const p = senior(s);
      p.traits.professionalism = prof; p.traits.resilience = res;
      p.trust = 50; p.frustration = 40;
      const story = talkFor(s, p);
      s.stories.push(story);
      expect(decide(s, story.id, 'honest')).toBeNull();
      expect(p.trust, `professionalism ${prof}, resilience ${res}`).toBe(50 + dt);
      expect(p.frustration, `professionalism ${prof}, resilience ${res}`).toBe(40 + df);
      expect(s.pledges ?? []).toEqual([]);
    }
  });

  test('CONTROLLED: trust, frustration and attachment stay inside 0-100 at both ends', () => {
    const top = clone(createCareer(1));
    const p = senior(top);
    p.trust = 100; p.frustration = 100; p.attachment[top.userClub] = 100;
    const kept = openPledge(top, p, 'minutes');
    for (let i = 0; i < 3; i++) talkRound(top, roundOf(top, [[p.id, 90]]), {});
    expect(kept.status).toBe('kept');
    expect(p.trust).toBe(100);
    expect(p.frustration).toBe(90);
    expect(p.attachment[top.userClub]).toBe(100);

    const bottom = clone(createCareer(1));
    const q = senior(bottom);
    q.trust = 2; q.frustration = 95; q.attachment[bottom.userClub] = 2;
    const broken = openPledge(bottom, q, 'minutes');
    for (let i = 0; i < TALK.rounds; i++) talkRound(bottom, roundOf(bottom, [[q.id, 0]]), {});
    expect(broken.status).toBe('broken');
    expect(q.trust).toBe(0);
    expect(q.frustration).toBe(100);
    expect(q.attachment[bottom.userClub]).toBe(0);
  });

  test('CONTROLLED: an honest answer clamps at both ends of trust and frustration', () => {
    const s = clone(createCareer(1));
    const p = senior(s);
    p.traits.professionalism = 100; p.traits.resilience = 100;
    p.trust = 98; p.frustration = 5;
    const story = talkFor(s, p);
    s.stories.push(story);
    decide(s, story.id, 'honest');
    expect(p.trust).toBe(100);
    expect(p.frustration).toBe(0);
  });
});

describe('the rollover closes promises and drops old talk', () => {
  test('a promise open at the season end is voided, and an unanswered talk is answered by staff', () => {
    const s0 = clone(createCareer(1));
    let s = s0;
    while (played(s) < 14) s = playMatch(s, null);
    const p = senior(s);
    openPledge(s, p, 'minutes', 'late');
    const late = talkFor(s, members(s, s.userClub, 'senior')[1], 'minutes', 'talk:late');
    // Not due until after the season, so the calendar cannot close it first.
    late.decision!.deadline = s.day + 500;
    s.stories.push(late);
    const out = dispatch(s, { type: 'endSeason', letContractsLapse: true });
    expect(out.error).toBeNull();
    const after = out.state;
    expect(after.season).toBe(1);
    expect(after.pledges!.find((x) => x.id === 'late')!.status).toBe('void');
    const talk = after.stories.find((x) => x.id === 'talk:late')!;
    expect(talk.decision!.chosen).toBe('staff');
    expect(talk.effects).toContain('The season ended first');
  });

  test('talk stories are kept through the rollover that closes their season and dropped at the next one (seed 1, 3 seasons)', () => {
    const onRecord = (s: GameState, season: number) => s.stories.filter((x) => x.type === 'talk' && x.day >= season * YEAR && x.day < (season + 1) * YEAR).length;
    let s = staffedCareer(1);
    s = playSeason(s);
    const season0 = onRecord(s, 0);
    expect(season0, 'season 0 talks before any drop').toBeGreaterThan(0);
    s = playSeason(s);
    expect(s.season).toBe(2);
    expect(s.stories.filter((x) => x.type === 'talk' && x.day < YEAR), 'season 0 dropped at the next rollover').toEqual([]);
    const season1 = onRecord(s, 1);
    expect(season1, 'season 1 still on record after its own rollover').toBeGreaterThan(0);
    s = playSeason(s);
    expect(s.season).toBe(3);
    expect(s.stories.filter((x) => x.type === 'talk' && x.day < 2 * YEAR), 'season 1 dropped at the following rollover').toEqual([]);
    console.log(`[rollover, seed 1] talk stories on record: season 0 ${season0} (dropped at the second rollover); season 1 ${season1} (dropped at the third)`);
  }, 120_000);
});

describe('rules 7 has none of it', () => {
  test('CONTROLLED: a season on rules 7 never asks, never makes a promise and never refuses a move or renewal', () => {
    const s0 = createCareer(1);
    s0.rules = 7;
    let s = s0;
    while (played(s) < 14) s = playMatch(s, null);
    expect(s.rules).toBe(7);
    expect(talksOn(s)).toBe(false);
    expect(s.stories.filter((x) => x.type === 'talk')).toEqual([]);
    expect(s.pledges ?? []).toEqual([]);
    for (const p of members(s, s.userClub, 'senior')) {
      p.trust = 0;
      expect(renewalRefusal(s, p)).toBeNull();
      expect(moveRefusal(s, p, otherClub(s))).toBeNull();
    }
    // The rules move to the current version at this rollover, so talks start the season after (STATUS: rules change at rollover).
    s = endSeason(s, null);
    expect(s.rules).toBe(RULES_VERSION);
    expect(talksOn(s)).toBe(true);
  });

  test('CONTROLLED: a promise left open on rules 7 is not moved by a round', () => {
    const s = clone(createCareer(1));
    s.rules = 7;
    const pledge = openPledge(s, senior(s), 'minutes');
    for (let i = 0; i < 6; i++) talkRound(s, roundOf(s, [[pledge.personId, 90]]), {});
    expect(pledge).toMatchObject({ status: 'open', roundsLeft: TALK.rounds, minutes: 0 });
  });
});

describe('refusals: renewal only for the stated conditions, moves only for stage', () => {
  test('renewal refusal follows wish, trust, age and minutes exactly, for every first-team player (CONTROLLED trust and age)', () => {
    for (const seed of SEEDS) {
      const s = createCareer(seed);
      s.rules = 9; // the values and measure before rules 10
      const seen = new Set<string>();
      for (const p of members(s, s.userClub, 'senior')) {
        p.born = -(24 * YEAR + 5);
        p.trust = 10;
        const wish = wishOf(s.seed, p);
        seen.add(wish);
        const refused = renewalRefusal(s, p);
        expect(refused !== null, `seed ${seed}, wish ${wish}`).toBe(wish === 'stage' || wish === 'minutes');
        if (refused) expect(refused).toBe(REFUSAL);
        p.trust = TALK.refuseTrust;
        expect(renewalRefusal(s, p), `seed ${seed}, trust ${TALK.refuseTrust}`).toBeNull();
        p.trust = 10;
        p.born = -(30 * YEAR + 5);
        expect(renewalRefusal(s, p), `seed ${seed}, age 30`).toBeNull();
      }
      expect(seen.size, `seed ${seed} wishes`).toBeGreaterThan(0);
    }
  });

  test('minutes share boundary: exactly 0.35 is not refused, just under is (CONTROLLED minutes)', () => {
    const s = clone(createCareer(1));
    s.rules = 9; // the values and measure before rules 10
    const p = members(s, s.userClub, 'senior').find((x) => ['stage', 'minutes'].includes(wishOf(s.seed, x)))!;
    expect(p, 'a player who would refuse to renew, in seed 1').toBeTruthy();
    p.born = -(24 * YEAR + 5); p.trust = 10;
    const fixture = s.fixtures.find((x) => x.season === s.season && (x.home === s.userClub || x.away === s.userClub))!;
    fixture.result = { home: { goals: 0 }, away: { goals: 0 }, players: [], goals: [], stints: [], shots: [], duels: [], notes: [] } as unknown as MatchResult;
    const line = emptyLine(s.season, s.userClub);
    p.seasons = [...p.seasons.filter((l) => l.season !== s.season), line];
    line.minutes = 31.5;
    expect(minutesShare(s, p)).toBeCloseTo(0.35, 10);
    expect(renewalRefusal(s, p), 'exactly 0.35').toBeNull();
    line.minutes = 31;
    expect(renewalRefusal(s, p), 'just under 0.35').toBe(REFUSAL);
  });

  test('CONTROLLED: renewError gives the refusal only for the stated conditions', () => {
    const s = createCareer(1);
    s.rules = 9; // the values and measure before rules 10
    for (const p of members(s, s.userClub, 'senior')) {
      p.born = -(24 * YEAR + 5);
      p.trust = 10;
      p.contract = { wage: p.contract?.wage ?? 1000, until: s.season };
      const wish = wishOf(s.seed, p);
      const err = renewError(s, p);
      if (wish === 'stage' || wish === 'minutes') expect(err, `wish ${wish}`).toBe(REFUSAL);
      else expect(err, `wish ${wish}`).not.toBe(REFUSAL);
    }
  });

  test('CONTROLLED: a move is refused only to a stage player, and only to a clearly weaker buyer', () => {
    let s = clone(playMatch(createCareer(1), null));
    s.rules = 9; // the values and measure before rules 10
    const buyer = otherClub(s);
    s.clubs[buyer].strength = 0;
    let refused = 0;
    for (const p of members(s, s.userClub, 'senior')) {
      p.born = -(24 * YEAR + 5);
      let line = p.seasons.find((l) => l.season === s.season && l.clubId === s.userClub);
      if (!line) { line = emptyLine(s.season, s.userClub); p.seasons.push(line); }
      line.minutes = 90;
      const why = moveRefusal(s, p, buyer);
      const wish = wishOf(s.seed, p);
      expect(why !== null, `wish ${wish}, share ${minutesShare(s, p)}`).toBe(wish === 'stage');
      if (why) refused++;
      s.clubs[buyer].strength = s.clubs[s.userClub].strength;
      expect(moveRefusal(s, p, buyer), 'an equal buyer is no step down').toBeNull();
      s.clubs[buyer].strength = 0;
    }
    expect(refused, 'stage players in the squad refused a move').toBeGreaterThan(0);
  });

  test('AI renewals (10 seasons, seeds 1-4): no needed player leaves through a refusal, and squads stay legal', () => {
    for (const run of base) {
      expect(run.neededRefusedLeft, `seed ${run.seed}`).toBe(0);
      expect(run.squadProblems, `seed ${run.seed}`).toEqual([]);
    }
  });
});

describe('save round trip and damaged promises', () => {
  test('a promise and a talk survive a save round trip unchanged, and play goes on after reload', () => {
    let s = createCareer(1);
    s = playMatch(s, null);
    const story = talkFor(s, senior(s), 'minutes', 'talk:saved');
    s.stories.push(story);
    const decided = must(s, { type: 'decide', storyId: 'talk:saved', choice: 'pledge-minutes' });
    const reloaded = parseSave(serialize(decided));
    expect(reloaded.pledges).toEqual(decided.pledges);
    expect(reloaded.stories.filter((x) => x.type === 'talk')).toEqual(decided.stories.filter((x) => x.type === 'talk'));
    const next = playMatch(reloaded, null);
    expect(next.pledges!.some((x) => x.status === 'open')).toBe(true);
  });

  test('a save with a damaged promise is refused with a SaveError', () => {
    const s = createCareer(1);
    openPledge(s, senior(s), 'minutes', 'damaged');
    const good = JSON.parse(serialize(s));
    expect(() => parseSave(JSON.stringify(good))).not.toThrow();

    const damage: [string, (x: Record<string, unknown>) => void][] = [
      ['unknown status', (x) => { x.status = 'bogus'; }],
      ['unknown kind', (x) => { x.kind = 'bribe'; }],
      ['unknown player', (x) => { x.personId = 'nobody'; }],
      ['unknown club', (x) => { x.clubId = 'nowhere'; }],
      ['rounds left as text', (x) => { x.roundsLeft = '4'; }],
      ['minutes missing', (x) => { delete x.minutes; }],
    ];
    for (const [name, change] of damage) {
      const save = clone(good);
      change(save.pledges[0]);
      expect(() => parseSave(JSON.stringify(save)), name).toThrow(SaveError);
    }
    const notList = clone(good);
    notList.pledges = {};
    expect(() => parseSave(JSON.stringify(notList)), 'pledges not a list').toThrow(SaveError);
  });

  // SOURCE GAPS. Each is written as the refusal a damaged save should get. test.fails passes while the loader
  // still accepts the value (today it does), and turns red once the source refuses it: then drop the .fails.
  const gapSave = (change: (save: any) => void) => {
    const s = createCareer(1);
    openPledge(s, senior(s), 'minutes', 'odd');
    const save = JSON.parse(serialize(s));
    change(save);
    return JSON.stringify(save);
  };
  test('SOURCE GAP: a promise with negative minutes is refused on load (observed: accepted)', () => {
    expect(() => parseSave(gapSave((x) => { x.pledges[0].minutes = -90; }))).toThrow(SaveError);
  });
  test('SOURCE GAP: a promise with fractional rounds left is refused on load (observed: accepted)', () => {
    expect(() => parseSave(gapSave((x) => { x.pledges[0].roundsLeft = 2.5; }))).toThrow(SaveError);
  });
  test('SOURCE GAP: a promise filed under another club is refused on load (observed: accepted)', () => {
    // Promises are only ever made to the manager's own players, so this can only come from a damaged save.
    expect(() => parseSave(gapSave((x) => { x.pledges[0].clubId = x.fixtureClubs.find((c: string) => c !== x.userClub); }))).toThrow(SaveError);
  });
  test('SOURCE GAP: a talk saved with an answer it never offered is refused on load (observed: accepted)', () => {
    expect(() => parseSave(gapSave((x) => {
      x.stories.push({ id: 'gap-talk', day: 0, type: 'talk', personId: x.pledges[0].personId, clubId: x.userClub, verified: true, headline: 'h', body: 'b', reactions: [], effects: [], decision: { options: [{ id: 'pledge-minutes', label: 'l' }], deadline: 20, chosen: 'bogus-answer' } });
    }))).toThrow(SaveError);
  });
});

describe('farming: a promise to a player who would be promoted anyway', () => {
  test('CONTROLLED: a promotion kept from trust 96 ends at 100, never above', () => {
    const s = clone(createCareer(1));
    s.rules = 9; // the values and measure before rules 10
    const a = academy(s);
    a.trust = 96;
    const story = talkFor(s, a, 'promotion');
    s.stories.push(story);
    expect(decide(s, story.id, 'pledge-promotion')).toBeNull();
    expect(a.trust).toBe(100);
    promote(s, a.id);
    talkRound(s, roundOf(s, []), {});
    expect(s.pledges!.find((x) => x.kind === 'promotion')!.status).toBe('kept');
    expect(a.trust).toBe(100);
  });

  // Gated: a 10-season run on four seeds costs about 30 seconds, more than the file's budget. Run it with
  // TALKS_FARM=1 npx vitest run tests/phase2c-talks.test.ts. Without the variable it is skipped, not passed.
  const farmMeasure = process.env.TALKS_FARM === '1' ? test : test.skip;
  farmMeasure('measured: promises to promotion-ready players, promoted by the manager in the window (seeds 1-4, 10 seasons)', () => {
    const farm = SEEDS.map((seed) => {
      const run = newRun(seed);
      let s = staffedCareer(seed);
      observe(s, run);
      for (let k = 0; k < 10; k++) s = playSeason(s, run, true);
      return run;
    });
    for (const run of farm) {
      const promo = [...run.pledges.values()].filter((x) => x.kind === 'promotion');
      const kept = promo.filter((x) => x.status === 'kept').length;
      const ready = run.promoted.filter((x) => x.ready).length;
      const deltas = run.trustDeltas.filter((x) => x.kind === 'promotion' && x.status === 'kept').map((x) => x.delta);
      console.log(`[farming, seed ${run.seed}] promotion promises ${promo.length}, kept ${kept}; promoted by the manager ${run.promoted.length}, of which at or above the bar ${ready}; trust change at the keep (the +4 at the promise comes before it): ${deltas.join(', ') || 'none'}`);
      expect(run.oneOpenViolations, `seed ${run.seed}`).toBe(0);
      expect(run.squadProblems, `seed ${run.seed}`).toEqual([]);
    }
    const kept = farm.flatMap((r) => r.trustDeltas.filter((x) => x.status === 'kept').map((x) => x.delta));
    expect(kept.every((d) => d <= 16 && d >= 0)).toBe(true);
  }, 600_000);
});

describe('measured over 10 seasons, seeds 1-4 (printed)', () => {
  test('talks, promises and squads for a manager who always pledges', () => {
    const lines: string[] = [];
    for (const run of base) {
      const perSeason = Array.from({ length: 10 }, (_, n) => [...run.talks.values()].filter((t) => t.season === n).length);
      const count = (kind: string | null, status: string) => [...run.pledges.values()].filter((x) => (kind === null || x.kind === kind) && x.status === status).length;
      const kept = count(null, 'kept'), broken = count(null, 'broken'), voided = count(null, 'void');
      lines.push(
        `seed ${run.seed}: talks per season ${perSeason.join(' ')} (total ${run.talks.size})`,
        `  promises: kept ${kept}, broken ${broken}, void ${voided}, kept share of decided ${(kept / Math.max(1, kept + broken)).toFixed(2)}`,
        `  by kind: minutes kept ${count('minutes', 'kept')} broken ${count('minutes', 'broken')}; promotion kept ${count('promotion', 'kept')} broken ${count('promotion', 'broken')}`,
        `  renewal refusals: conditions met ${run.candidates}, left at rollover ${run.candidatesLeft}, of whom needed ${run.neededRefusedLeft}; move refusals not exercised (no bids made)`,
        `  squads: ${run.squadProblems.length ? run.squadProblems.slice(0, 4).join('; ') : 'all clubs within 18-26 and covered'}; one-open violations ${run.oneOpenViolations}; rounds ${run.rounds}`,
      );
    }
    console.log(`[talks measured, 10 seasons, always pledges, seeds 1-4]\n${lines.join('\n')}`);
    for (const run of base) expect(run.squadProblems, `seed ${run.seed}`).toEqual([]);
  }, 600_000);
});
