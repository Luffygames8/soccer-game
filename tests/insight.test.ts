// Match explanation, preview, history, dressing room, finance outlook, captain and match plan.
import { describe, expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { changes, chanceKind, expectedConceded, goalMoments, halves, keeperWork, verdict } from '../src/sim/explain';
import { approachAt } from '../src/sim/match';
import { preview } from '../src/sim/preview';
import { closestRival, eras, honours, leaders, rollOfHonour, seasonBest } from '../src/sim/world';
import { CAPTAIN_ROUNDS, captainError, dressingRoom, feeling } from '../src/sim/dressing';
import { contracts, outlook, scoutingPace } from '../src/sim/outlook';
import { nextFixture, tick } from '../src/sim/season';
import { parseSave, serialize } from '../src/sim/save';
import { bidWage, registered, renewError, sellerFloor } from '../src/sim/market';
import { members } from '../src/sim/squad';
import { commitments, dayOfSeason, payroll, post, spendable } from '../src/sim/money';
import { YEAR } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

/** Play out a season already under way. */
const finishSeason = (s: GameState): GameState => {
  while (nextFixture(s)) s = playMatch(s);
  return fullSeasonEnd(s);
};

const played = playSeason(createCareer(4));
const three = [0, 1, 2].reduce((s) => fullSeason(s), createCareer(5));
/** Reading must never write. */
const pure = <T>(s: GameState, read: (s: GameState) => T): T => {
  const before = serialize(s);
  const out = read(s);
  expect(serialize(s)).toBe(before);
  return out;
};

describe('match story', () => {
  const done = played.fixtures.filter((f) => f.result);
  test('goals, halves and changes agree with the stored result in every match', () => {
    for (const f of done) {
      const r = f.result!;
      const g = pure(played, () => goalMoments(f));
      expect(g.length).toBe(r.home.goals + r.away.goals);
      if (g.length) expect(g.at(-1)!.score).toEqual([r.home.goals, r.away.goals]);
      expect(g.every((x) => x.chance)).toBe(true);
      // One winning goal at most, and never in a draw.
      const winners = g.filter((x) => x.mark === 'winner');
      expect(winners.length).toBeLessThanOrEqual(r.home.goals === r.away.goals ? 0 : 1);
      for (const w of winners) expect(w.clubId).toBe(r.home.goals > r.away.goals ? f.home : f.away);
      const h = halves(f)!;
      for (const side of ['home', 'away'] as const) {
        expect(h[0][side].shots + h[1][side].shots).toBe(r[side].shots);
        expect(h[0][side].goals + h[1][side].goals).toBe(r[side].goals);
        expect(h[0][side].xg + h[1][side].xg).toBeCloseTo(r[side].xg, 1);
      }
      const subs = changes(f);
      expect(subs.flatMap((c) => c.on).sort()).toEqual(r.players.filter((p) => !p.started).map((p) => p.personId).sort());
      for (const c of subs) {
        // As many off as on, all in the same place at the same minute: nobody else could have been replaced.
        expect(c.off.length).toBe(c.on.length);
        for (const id of c.off) expect(r.stints.some((x) => x.personId === id && x.to === c.minute && x.clubId === c.clubId)).toBe(true);
      }
      for (const c of [f.home, f.away]) {
        const k = keeperWork(r, c);
        if (k) expect(k.prevented).toBeCloseTo(expectedConceded(r, c) - r.players.find((p) => p.personId === k.personId)!.conceded, 6);
      }
    }
  });
  test('two players leaving one position together are not paired by guesswork', () => {
    const pairs = done.flatMap((f) => changes(f)).filter((c) => c.on.length === 2);
    expect(pairs.length).toBeGreaterThan(0);
    expect(new Set(pairs[0].off).size).toBe(2);
  });
  test('the verdict never contradicts the score, from either side', () => {
    for (const f of done) for (const c of [f.home, f.away]) {
      const r = f.result!;
      const net = (r.home.goals - r.away.goals) * (c === f.home ? 1 : -1);
      const [first, ...rest] = verdict(played, f, c);
      const us = played.clubs[c].short;
      if (net > 0) expect(first).toMatch(new RegExp(`${us} (made the better chances and won|won against|had the goals)`));
      if (net < 0) expect(first).not.toMatch(new RegExp(`${us} (won|had the goals)|and won`));
      if (!net) expect(first).toMatch(/enough to win it|grateful for the point|A draw/);
      expect(rest.length).toBeLessThanOrEqual(2);
    }
  });
  test('a match whose detail has been cleared still reads', () => {
    const old = three.fixtures.find((f) => f.season === 2 && f.result!.goals.length)!;
    expect(old.result!.shots).toEqual([]);
    expect(halves(old)).toBeNull();
    expect(changes(old)).toEqual([]);
    expect(goalMoments(old).every((x) => x.chance === null)).toBe(true);
    expect(verdict(three, old, old.home).length).toBe(1);
  });
  test('chance names follow the three shot qualities', () => expect([0.04, 0.12, 0.28].map(chanceKind)).toEqual(['long shot', 'half chance', 'clear chance']));
});

describe('preview', () => {
  test('uses the opponent, the table and earlier meetings', () => {
    let s = createCareer(4);
    const first = pure(s, (x) => preview(x, nextFixture(x)!));
    expect(first.attackRank).toBeNull();
    expect(first.meetings).toEqual([]);
    for (let i = 0; i < 9; i++) s = playMatch(s);
    const f = nextFixture(s)!;
    const v = pure(s, (x) => preview(x, f));
    expect([f.home, f.away]).toContain(v.clubId);
    expect(v.clubId).not.toBe(s.userClub);
    expect(v.meetings.length).toBe(1);
    expect(v.scorers.every((x) => x.person.clubId === v.clubId)).toBe(true);
    expect(v.missing.every((p) => p.injuredUntil > f.day)).toBe(true);
  });
  test('hidden figures do not move it', () => {
    let s = createCareer(4);
    for (let i = 0; i < 5; i++) s = playMatch(s);
    const twin = structuredClone(s);
    for (const p of Object.values(twin.people)) if (p.clubId !== twin.userClub) { p.skills = p.skills.map(() => 50); p.ceiling = 99; p.traits.outspokenness = 1; }
    const shape = (x: GameState) => { const v = preview(x, nextFixture(x)!); return JSON.stringify({ ...v, scorers: v.scorers.map((y) => [y.person.id, y.goals]), missing: v.missing.map((p) => p.id) }); };
    expect(shape(twin)).toBe(shape(s));
  });
});

describe('league history', () => {
  test('honours, records and rivals add up', () => {
    const roll = pure(three, rollOfHonour);
    expect(roll.reduce((t, h) => t + h.titles.length, 0)).toBe(3);
    expect(roll.reduce((t, h) => t + h.runnerUp, 0)).toBe(3);
    expect(roll.every((h) => h.finishes.length === 3)).toBe(true);
    expect(roll.reduce((t, h) => t + h.awards, 0)).toBe(three.awards.filter((a) => a.kind === 'player').reduce((t, a) => t + a.winners.length, 0));
    const top = pure(three, (s) => leaders(s, 'goals'));
    expect(top.map((x) => x.total)).toEqual([...top.map((x) => x.total)].sort((a, b) => b - a));
    const best = seasonBest(three, 'goals')!;
    expect(best.total).toBe(Math.max(...three.history.map((h) => h.topScorer!.goals)));
    expect(leaders(three, 'cleanSheets').every((x) => x.person.role === 'GK')).toBe(true);
    for (const c of three.fixtureClubs) { const r = closestRival(three, c); if (r) expect(r.adjacent).toBeLessThanOrEqual(3); }
    expect(honours(three, three.userClub).clubId).toBe(three.userClub);
  });
  test('runs, droughts and leaps are described only when they happened', () => {
    const s = structuredClone(three);
    const ids = s.fixtureClubs;
    const row = (order: string[]) => order.map((clubId, i) => ({ clubId, points: 30 - i, gd: 0, rank: i + 1 }));
    const won = (first: string, season: number) => ({ ...s.history[0], season, champion: first, table: row([first, ...ids.filter((x) => x !== first)]) });
    s.history = [ids[0], ids[1], ids[1], ids[1], ids[2], ids[1], ids[7]].map(won);
    const lines = eras(s).join('\n');
    expect(lines).toContain(`${s.clubs[ids[1]].short} won 3 titles in a row, seasons 2 to 4`);
    expect(lines).toContain(`${s.clubs[ids[0]].short} have waited 6 seasons`);
    expect(lines).toContain(`${s.clubs[ids[7]].short} went from 8th to champions in season 7`);
    expect(lines).not.toContain('have won the last');
    s.history = [ids[0], ids[0], ids[1], ids[1]].map(won);
    expect(eras(s).join('\n')).toContain('the joint longest run on record');
    s.history = s.history.slice(0, 2);
    expect(eras(s)).toEqual([]);
  });
});

describe('dressing room', () => {
  test('covers the squad once, and does not read a trait', () => {
    const room = pure(played, dressingRoom);
    expect(room.map((x) => x.person.id).sort()).toEqual(registered(played, played.userClub).map((p) => p.id).sort());
    const twin = structuredClone(played);
    for (const p of Object.values(twin.people)) p.traits = { professionalism: 1, impulsiveness: 99, outspokenness: 99, media: 1, empathy: 1, resilience: 1 };
    expect(dressingRoom(twin).map((x) => [x.person.id, x.mood, x.reason])).toEqual(room.map((x) => [x.person.id, x.mood, x.reason]));
  });
  test('warns of a refusal exactly when the renewal button would refuse', () => {
    const s = structuredClone(played);
    for (const p of registered(s, s.userClub)) { p.trust = 20; p.chances = { club: s.userClub, minutes: Array(10).fill(0) }; }
    const room = dressingRoom(s);
    expect(room.some((x) => x.wouldLeave)).toBe(true);
    expect(room.every((x) => x.mood === 'Unhappy')).toBe(true);
    for (const p of registered(s, s.userClub)) p.contract!.until = s.season;
    // The same answer as the button, player by player.
    for (const p of registered(s, s.userClub)) expect(/will not renew/.test(renewError(s, p) ?? '')).toBe(feeling(s, p).wouldLeave);
    for (const p of registered(s, s.userClub)) p.trust = 90;
    expect(registered(s, s.userClub).map((p) => feeling(s, p)).some((x) => x.wouldLeave)).toBe(false);
  });
});

describe('reasons', () => {
  test('a broken promise of a start is named, whatever trust is left', () => {
    for (const trust of [50, 70]) {
      let s = structuredClone(createCareer(4));
      const p = registered(s, s.userClub).find((x) => !s.lineup.includes(x.id) && x.role !== 'GK')!;
      p.trust = trust;
      const xi = [...s.lineup];
      s = must(s, { type: 'promise', personId: p.id });
      s = playMatch(must(s, { type: 'lineup', xi }));
      expect(s.promises.at(-1)!.status).toBe('broken');
      expect(feeling(s, s.people[p.id]).reason).toBe('You broke a promise to them');
    }
  });
  test('a promise kept does not hide one broken after it, and an old break is not blamed for new trouble', () => {
    const base = structuredClone([0, 1, 2, 3, 4, 5, 6].reduce((s) => playMatch(s), createCareer(4)));
    const p = base.people[base.lineup[1]!];
    const mine = base.fixtures.filter((f) => f.result && (f.home === base.userClub || f.away === base.userClub)).sort((a, b) => a.day - b.day);
    const start = (n: number, status: 'kept' | 'broken') => ({ id: `t${n}`, personId: p.id, clubId: base.userClub, fixtureId: mine[n].id, made: mine[n].day - 1, status });
    const reason = (trust: number, frustration: number) => { p.trust = trust; p.frustration = frustration; return feeling(base, p).reason; };
    // Minutes promised after the second match and denied over the next four; a start promised later was kept at once.
    base.promises = [start(3, 'kept')];
    base.pledges = [{ id: 'x', personId: p.id, clubId: base.userClub, kind: 'minutes', made: mine[1].day, roundsLeft: 0, minutes: 90, status: 'broken' }];
    expect(reason(46, 0)).toBe('You broke a promise to them');
    expect(reason(60, 0)).not.toMatch(/broke/);
    // Broken in the first match, six matches ago.
    base.pledges = [];
    base.promises = [start(0, 'broken')];
    expect(reason(55, 32)).toBe('Frustrated at the moment');
    expect(reason(46, 0)).toBe('You broke a promise to them');
    base.promises.push(start(1, 'kept'));
    expect(reason(46, 0)).not.toMatch(/broke/);
  });
  test('someone waiting for an answer is never said to be content', () => {
    let seen = 0;
    for (const seed of [5, 8]) {
      let s = createCareer(seed);
      for (let i = 0; i < 9; i++) {
        s = playMatch(s);
        for (const x of s.stories.filter((y) => y.type === 'talk' && !y.decision!.chosen)) {
          const p = s.people[x.personId!];
          if (p.squad !== 'senior') continue;
          seen++;
          expect(feeling(s, p)).toMatchObject({ reason: expect.stringMatching(/Waiting for your answer|Would turn down/) });
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('captain', () => {
  const start = createCareer(6);
  const other = (s: GameState) => registered(s, s.userClub).find((p) => p.id !== s.clubs[s.userClub].captainId)!;
  test('changes hands once a season, costs the old captain, and survives a reload', () => {
    const old = start.clubs[start.userClub].captainId!;
    const next = other(start);
    let s = must(start, { type: 'captain', personId: next.id });
    expect(s.clubs[s.userClub].captainId).toBe(next.id);
    expect(s.people[old].frustration).toBe(start.people[old].frustration + 10);
    s = parseSave(serialize(s));
    expect(dispatch(s, { type: 'captain', personId: old }).error).toMatch(/already changed/);
    s = fullSeason(s);
    if (s.people[next.id].clubId === s.userClub) expect(s.clubs[s.userClub].captainId).toBe(next.id);
    expect(captainError(s, other(s))).toBeNull();
  });
  test('is settled by the middle of the season, but a vacancy can be filled', () => {
    let s = start;
    for (let i = 0; i < CAPTAIN_ROUNDS; i++) s = playMatch(s);
    expect(captainError(s, other(s))).toMatch(/settled/);
    s = structuredClone(s);
    s.clubs[s.userClub].captainId = null;
    expect(captainError(s, other(s))).toBeNull();
  });
  test('nobody takes the credit once the last match is played', () => {
    const s = structuredClone(playSeason(start));
    s.clubs[s.userClub].captainId = null;
    expect(captainError(s, other(s))).toMatch(/season is over/);
  });
  test('only a senior player of yours', () => {
    const youth = members(start, start.userClub, 'academy')[0];
    const rival = members(start, 'kingsport', 'senior')[0];
    for (const id of [youth.id, rival.id, 'nobody', start.clubs[start.userClub].captainId!]) {
      const out = dispatch(start, { type: 'captain', personId: id });
      expect(out.error).toBeTruthy();
      expect(out.state).toBe(start);
    }
  });
});

describe('match plan', () => {
  test('applies from the hour, by the score, and otherwise leaves the approach alone', () => {
    const club = { ...createCareer(1).clubs.westbridge, plan: { behind: 'attack' as const, ahead: 'defend' as const } };
    expect([[45, -1], [60, 0], [60, -1], [75, 2]].map(([m, d]) => approachAt(club, m, d))).toEqual(['balanced', 'balanced', 'attack', 'defend']);
    expect(approachAt({ ...club, plan: { behind: 'attack' } }, 75, 1)).toBe('balanced');
  });
  test('leaves no trace when cleared, and a plan that repeats the approach changes nothing', () => {
    const s = createCareer(3);
    let t = must(s, { type: 'plan', when: 'behind', approach: 'attack' });
    t = must(t, { type: 'plan', when: 'behind', approach: null });
    expect(serialize({ ...t, rev: s.rev })).toBe(serialize(s));
    const same = playSeason(must(must(s, { type: 'plan', when: 'behind', approach: 'balanced' }), { type: 'plan', when: 'ahead', approach: 'balanced' }));
    const plain = playSeason(s);
    expect(JSON.stringify(same.fixtures)).toBe(JSON.stringify(plain.fixtures));
  });
  test('says so in the report, changes nothing before the hour, and reloads the same', () => {
    let a = createCareer(3);
    let b = must(must(a, { type: 'plan', when: 'behind', approach: 'attack' }), { type: 'plan', when: 'ahead', approach: 'defend' });
    b = parseSave(serialize(b));
    expect(b.clubs[b.userClub].plan).toEqual({ behind: 'attack', ahead: 'defend' });
    let used = 0;
    for (let i = 0; i < 14; i++) {
      const id = nextFixture(a)!.id;
      b = { ...structuredClone(a), clubs: { ...structuredClone(a.clubs), [a.userClub]: { ...structuredClone(a.clubs[a.userClub]), plan: { behind: 'attack', ahead: 'defend' } } } };
      a = playMatch(a); b = playMatch(b);
      const [x, y] = [a, b].map((s) => s.fixtures.find((f) => f.id === id)!.result!);
      const early = (r: typeof x) => JSON.stringify(r.shots.filter((q) => q.minute <= 60));
      expect(early(y)).toBe(early(x));
      if (y.notes.some((n) => /switched to/.test(n))) used++;
    }
    expect(used).toBeGreaterThan(0);
  });
  test('refuses nonsense, in a command and in a save', () => {
    const s = createCareer(3);
    expect(dispatch(s, { type: 'plan', when: 'behind', approach: 'toString' as never }).error).toBeTruthy();
    expect(dispatch(s, { type: 'plan', when: 'level' as never, approach: 'attack' }).error).toBeTruthy();
    for (const plan of [{ behind: 'rush' }, { level: 'attack' }, {}, 'attack']) {
      const bad = structuredClone(s) as unknown as { clubs: Record<string, { plan: unknown }>; userClub: string };
      bad.clubs[bad.userClub].plan = plan;
      expect(() => parseSave(JSON.stringify(bad))).toThrow(/match plan/);
    }
    const rival = structuredClone(s);
    rival.clubs.kingsport.plan = { behind: 'attack' };
    expect(() => parseSave(serialize(rival))).toThrow(/match plan/);
  });
});

describe('finance outlook', () => {
  test('the forecast adds up at the opening and after the last match', () => {
    let s = createCareer(8);
    const o = pure(s, outlook);
    expect(o.weeksLeft).toBe(52);
    expect(o.homeGames).toBe(7);
    expect(o.prize).toBe(0);
    // Hold wages still and count only what the forecast claims to cover.
    s = playSeason(s);
    const kinds = new Set(['distribution', 'sponsor', 'wages', 'overhead', 'gate']);
    const now = outlook(s);
    expect(now.homeGames).toBe(0);
    expect(now.weeksLeft).toBe(52 - s.txns.filter((t) => t.clubId === s.userClub && t.kind === 'overhead').length);
    const cash = s.clubs[s.userClub].cash, wages = payroll(s, s.userClub);
    const end = structuredClone(s);
    while (end.day < YEAR - 1) end.day++;
    expect(outlook(end).weeksLeft).toBe(0);
    expect(now.low).toBe(cash + now.weeksLeft * (now.weekly.income - wages - now.weekly.overhead) - now.owed);
    expect(now.likely - now.low).toBe(now.prize);
    expect(s.txns.filter((t) => t.clubId === s.userClub && kinds.has(t.kind)).length).toBeGreaterThan(100);
  });
  test('a fee due next season is kept out of this one, and one due this season is counted with its wages', () => {
    let s = createCareer(8);
    for (let i = 0; i < 9; i++) s = playMatch(s);
    s = structuredClone(s);
    const deal = (extra: object) => ({ id: 'b99999', day: s.day, deadline: s.day + 10, personId: members(s, 'kingsport', 'senior')[0].id, buyer: s.userClub, seller: 'kingsport', fee: 100_000_000, wage: 100_000, countered: false, status: 'agreed' as const, reason: '', dossier: { estimate: 60, appeal: 50, standing: 60, market: 1 }, ...extra });
    const plain = outlook(s);
    s.bids.push(deal({}));
    expect(outlook(s)).toMatchObject({ likely: plain.likely, low: plain.low, owed: 0, later: -100_000_000 });
    // Early in the season the same deal settles in the second window.
    const early = createCareer(8);
    while (early.day < 60) early.day++;
    const before = outlook(early);
    early.bids.push(deal({}));
    expect(outlook(early)).toMatchObject({ likely: before.likely - 102_800_000, low: before.low - 102_800_000, owed: 100_000_000, wageChange: -2_800_000, later: 0 });
    early.bids = [deal({ buyer: 'kingsport', seller: early.userClub })];
    // A sale can still fall through, so the cautious figure does not count on it.
    const sold = members(early, early.userClub, 'senior')[0];
    early.bids = [deal({ buyer: 'kingsport', seller: early.userClub, personId: sold.id })];
    expect(outlook(early)).toMatchObject({ likely: before.likely + 100_000_000 + 28 * sold.contract!.wage, low: before.low, coming: 100_000_000 });
  });
  test('an agreed signing never leaves less in the bank than the cautious figure', () => {
    let bought = 0;
    for (const seed of [1, 2, 3]) {
      let s = createCareer(seed);
      for (let i = 0; i < 5; i++) s = playMatch(s);
      s = settle(s);
      const n = bought;
      for (const club of s.fixtureClubs.filter((c) => c !== s.userClub)) {
        for (const p of members(s, club, 'senior')) {
          if (bought > n) break;
          const r = dispatch(s, { type: 'bid', personId: p.id, fee: sellerFloor(s, p), wage: bidWage(s, p) });
          if (!r.error && r.state.bids.at(-1)!.status === 'agreed') { s = r.state; bought++; }
        }
      }
      const o = outlook(s), deals = s.bids.filter((b) => b.status === 'agreed' && b.buyer === s.userClub);
      if (!deals.length) continue;
      const end = structuredClone(s);
      while (dayOfSeason(end) < 168) tick(end);
      const paid = end.txns.filter((t) => t.clubId === end.userClub && t.kind === 'transfer' && t.day > s.day).reduce((t, x) => t - x.amount, 0);
      expect(paid).toBe(o.owed);
      for (const b of deals) expect(end.people[b.personId].contract!.wage).toBe(b.wage);
      // Wages actually added over the weeks left once they have joined.
      const weeks = outlook(end).weeksLeft + (dayOfSeason(end) % 7 === 6 ? 1 : 0);
      expect(o.wageChange).toBe(-weeks * deals.reduce((t, b) => t + b.wage, 0));
      let run = s;
      for (let i = 0; i < 9; i++) run = playMatch(run);
      run = structuredClone(run);
      while (dayOfSeason(run) < YEAR - 1) tick(run);
      expect(run.clubs[run.userClub].cash).toBeGreaterThanOrEqual(o.low);
    }
    expect(bought).toBeGreaterThan(0);
  });
  test('staff scouting is a guess of its own, in no other figure', () => {
    const fees = (s: GameState) => s.txns.filter((t) => t.clubId === s.userClub && t.kind === 'scouting');
    let s = createCareer(8);
    expect(scoutingPace(s)).toBeNull();
    s = must(s, { type: 'delegate', key: 'scouting', value: true });
    expect(scoutingPace(s)).toMatchObject({ trips: 0, cost: null });
    s = playMatch(s);
    expect(scoutingPace(s)!.cost).toBeNull();
    for (let i = 0; i < 4; i++) s = playMatch(s);
    const cash = s.clubs[s.userClub].cash, room = spendable(s, s.userClub), owed = commitments(s, s.userClub), ledger = structuredClone(s.txns);
    const pace = pure(s, scoutingPace)!;
    const recent = fees(s).filter((t) => t.day > s.day - 84);
    expect(pace.weeks).toBe(12);
    expect(pace.trips).toBeGreaterThanOrEqual(3);
    // What the ledger shows, less what came back, over the weeks left.
    expect(pace.cost).toBe(Math.round((-recent.reduce((t, x) => t + x.amount, 0) / 12) * outlook(s).weeksLeft));
    const again = parseSave(serialize(s));
    expect(scoutingPace(again)).toEqual(pace);
    // Reading the guess, before or after a reload, moves no money and sets none aside.
    for (const x of [s, again]) {
      expect(x.clubs[x.userClub].cash).toBe(cash);
      expect(spendable(x, x.userClub)).toEqual(room);
      expect(commitments(x, x.userClub)).toEqual(owed);
      expect(x.txns).toEqual(ledger);
    }
    // Handing it back ends the guess and leaves the forecast, and so everything spendable, as it was.
    const off = must(s, { type: 'delegate', key: 'scouting', value: false });
    expect(scoutingPace(off)).toBeNull();
    expect(outlook(off)).toEqual(outlook(s));
    expect(spendable(off, off.userClub)).toEqual(spendable(s, s.userClub));
    // A refund cancels its own trip, even one paid for before the weeks counted; a free return visit adds nothing.
    const first = recent.find((t) => t.amount < 0)!;
    const back = structuredClone(s);
    post(back, back.userClub, -first.amount, first.key.replace('scout:', 'scoutrefund:'), 'scouting', 'Scouting fee refunded');
    expect(scoutingPace(back)).toMatchObject({ trips: pace.trips - 1 });
    const old = structuredClone(s);
    post(old, old.userClub, 200_000, 'scoutrefund:a0', 'scouting', 'Scouting fee refunded');
    expect(scoutingPace(old)).toEqual(pace);
    const free = structuredClone(s);
    free.assignments.push({ id: 'a99999', scoutId: free.scouts[0].id, personId: free.scouts[0].id, region: null, start: free.day, due: free.day + 7, visit: 2 });
    expect(scoutingPace(free)).toEqual(pace);
    // A new season starts its own count.
    const next = finishSeason(s);
    expect(next.season).toBe(1);
    expect(next.delegation.scouting).toBe(true);
    expect(scoutingPace(next)).toMatchObject({ cost: null });
    expect(scoutingPace(next)!.weeks).toBeLessThan(8);
  });
  test('contracts add up to the squad and its wages', () => {
    const c = pure(played, contracts);
    const squad = registered(played, played.userClub);
    const bill = squad.reduce((t, p) => t + p.contract!.wage, 0);
    expect(Object.values(c.lines).reduce((t, l) => t + l.players, 0)).toBe(squad.length);
    expect(c.ends.reduce((t, e) => t + e.wages, 0)).toBe(bill);
    expect(c.earners.reduce((t, e) => t + e.share, 0)).toBeCloseTo(1, 6);
  });
});
