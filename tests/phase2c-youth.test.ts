// Phase 2C-4 academy competition (rules 7): deterministic results, reload and double-tap safety, table and
// line reconciliation, injury at lineup lock, isolation from growth, money and reputation, rollover honours,
// nudges, the rules gate, two-league separation, save checks and pruning.
// Seeds: 1 is the primary career; 2 and 3 are added for variety. Every career here is natural (createCareer)
// except the two-league case, which is the labelled TEST FIXTURE from src/sim/fixtures.
import { describe, expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, playMatch, playSeason, settle } from './helpers';
import { playYouthRound, pruneYouth, youthLine, youthNudge, youthRating, youthTable } from '../src/sim/youth';
import { parseSave, serialize, SaveError } from '../src/sim/save';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { YOUTH } from '../src/sim/rules';
import { DOMESTIC, clubsIn, leagueIds } from '../src/sim/leagues';
import { members } from '../src/sim/squad';
import type { GameState, Milestone, Person } from '../src/sim/types';

const clone = <T,>(x: T): T => structuredClone(x);
const SEEDS = [1, 2, 3];

const career = (seed: number): GameState => {
  const s = createCareer(seed);
  // Pinned: what is under test arrived with rules 7, and later rules must not blur the comparisons with rules 6.
  s.rules = 7;
  return s;
};

// Expensive shared states. Nothing below mutates them in place: every test clones or round-trips first.
const ended = new Map<number, GameState>();
/** A natural career through one full season and its rollover (season 1 has just begun). */
const afterSeason = (seed: number): GameState => {
  if (!ended.has(seed)) ended.set(seed, fullSeason(career(seed)));
  return ended.get(seed)!;
};
/** The same career one round into season 1, so that academy records exist for the live season. */
const live = (): GameState => playMatch(afterSeason(1));

/** Plain copy of every youth line of the current season, keyed by player. */
interface Snap { clubId: string; apps: number; goals: number; assists: number; minutes: number; ratingSum: number }
function snap(s: GameState): Record<string, Snap> {
  const out: Record<string, Snap> = {};
  for (const p of Object.values(s.people)) {
    const l = youthLine(p, s.season);
    if (l) out[p.id] = { clubId: l.clubId, apps: l.apps, goals: l.goals, assists: l.assists, minutes: l.minutes, ratingSum: l.ratingSum };
  }
  return out;
}

/**
 * The state with every youth trace removed and the rest normalised (milestone ids and serial numbers are
 * bookkeeping, not career facts), so a rules 7 career can be compared with a rules 6 twin.
 */
function normalised(s: GameState): unknown {
  const c = clone(s);
  delete c.youth;
  delete c.youthHistory;
  for (const p of Object.values(c.people)) delete p.youth;
  c.inbox = c.inbox.filter((m) => !m.id.startsWith('in-youth'));
  c.milestones = c.milestones
    .filter((m) => m.type !== 'academy-honour')
    .map((m: Milestone): Milestone => ({ id: '', day: m.day, personId: m.personId, clubId: m.clubId, type: m.type, text: m.text }));
  for (const k of Object.keys(c.done)) if (k.startsWith('ms:honour:')) delete c.done[k];
  c.serial = 0;
  c.rules = 0;
  return c;
}

const academyOf = (s: GameState, clubId: string): Person[] => members(s, clubId, 'academy');

/** Fixtures whose results were first keyed by the latest round, with their scores. */
function roundFixtures(before: GameState, after: GameState) {
  const old = new Set(before.youth?.season === before.season ? Object.keys(before.youth.results) : []);
  return Object.keys(after.youth?.results ?? {})
    .filter((id) => !old.has(id))
    .map((id) => ({ f: after.fixtures.find((x) => x.id === id)!, score: after.youth!.results[id] }));
}

describe('academy results are deterministic and replay exactly', () => {
  test('same seed and same commands give identical results; another seed differs', () => {
    const run = (seed: number) => { let s = career(seed); for (let i = 0; i < 3; i++) s = playMatch(s); return s; };
    const a = run(1), b = run(1), c = run(2);
    expect(Object.keys(a.youth!.results).length).toBeGreaterThan(0);
    expect(serialize(a)).toBe(serialize(b));
    expect(JSON.stringify(a.youth!.results)).not.toBe(JSON.stringify(c.youth!.results));
  });

  test.each(SEEDS)('seed %i: a save before a round replays that round identically, and a save after it reloads unchanged', (seed) => {
    let s = career(seed);
    s = playMatch(s);
    s = playMatch(s);
    const reloaded = parseSave(serialize(s));
    const direct = playMatch(s);
    const replayed = playMatch(reloaded);
    expect(serialize(replayed)).toBe(serialize(direct));
    expect(serialize(parseSave(serialize(direct)))).toBe(serialize(direct));
  });

  test('a double tap on Play cannot replay a round: the stale revision does nothing', () => {
    // The screen was drawn at `ready`; the first tap plays a round, the second arrives with the stale revision.
    const ready = settle(career(1));
    const once = playMatch(ready);
    expect(once.rev).toBeGreaterThan(ready.rev);
    expect(Object.keys(once.youth!.results).length).toBeGreaterThan(0);
    const twice = dispatch(once, { type: 'play' }, ready.rev);
    expect(twice.error).toBeNull();
    expect(twice.state).toBe(once);
    expect(twice.state.rev).toBe(once.rev);
    expect(serialize(twice.state)).toBe(serialize(once));
  });

  test('running the youth step again on already-played fixtures changes nothing', () => {
    const s = playMatch(career(1));
    const played = s.fixtures.filter((f) => f.season === s.season && s.youth!.results[f.id]);
    expect(played.length).toBeGreaterThan(0);
    const before = serialize(s);
    playYouthRound(s, played, {});
    expect(serialize(s)).toBe(before);
  });
});

describe('results reconcile with the table and the players', () => {
  test.each(SEEDS)('seed %i: table points and goals equal an independent sum of the results', (seed) => {
    let s = career(seed);
    for (let i = 0; i < 6; i++) s = playMatch(s);
    const results = s.youth!.results;
    const expected: Record<string, { played: number; won: number; drawn: number; lost: number; gf: number; ga: number; points: number }> = {};
    const row = (id: string) => (expected[id] ??= { played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 });
    for (const f of s.fixtures) {
      if (f.season !== s.season || !results[f.id]) continue;
      const [h, a] = results[f.id];
      for (const [id, gf, ga] of [[f.home, h, a], [f.away, a, h]] as const) {
        const r = row(id);
        r.played++; r.gf += gf; r.ga += ga;
        if (gf > ga) { r.won++; r.points += 3; } else if (gf === ga) { r.drawn++; r.points += 1; } else r.lost++;
      }
    }
    const table = youthTable(s);
    expect(table.length).toBe(clubsIn(s, DOMESTIC).length);
    for (const r of table) expect(r).toEqual({ clubId: r.clubId, ...(expected[r.clubId] ?? row(r.clubId)) });
    expect(table.reduce((t, r) => t + r.gf, 0)).toBe(table.reduce((t, r) => t + r.ga, 0));
    for (let i = 1; i < table.length; i++) expect(table[i - 1].points).toBeGreaterThanOrEqual(table[i].points);
    expect(table.reduce((t, r) => t + r.played, 0)).toBe(2 * Object.keys(results).length);
  });

  test.each(SEEDS)('seed %i: over a season, no player scores more than his side and no side has more assists than goals', (seed) => {
    let s = career(seed);
    let guestGoalSides = 0, playerAssistsAboveGoals = 0, fixturesChecked = 0;
    for (let round = 0; round < 14; round++) {
      const before = s;
      const beforeSnap = snap(before);
      s = playMatch(s);
      const afterSnap = snap(s);
      for (const { f, score } of roundFixtures(before, s)) {
        fixturesChecked++;
        for (const [clubId, goals] of [[f.home, score[0]], [f.away, score[1]]] as const) {
          let sideGoals = 0, sideAssists = 0, starters = 0;
          for (const [id, l] of Object.entries(afterSnap)) {
            if (l.clubId !== clubId) continue;
            const prev = beforeSnap[id];
            const dApps = l.apps - (prev?.apps ?? 0);
            if (dApps === 0) continue;
            const dGoals = l.goals - (prev?.goals ?? 0);
            const dAssists = l.assists - (prev?.assists ?? 0);
            const dMinutes = l.minutes - (prev?.minutes ?? 0);
            expect(dApps).toBe(1);
            expect([25, 90]).toContain(dMinutes);
            if (dMinutes === 90) starters++;
            expect(dGoals).toBeLessThanOrEqual(goals);
            if (dAssists > dGoals) playerAssistsAboveGoals++;
            sideGoals += dGoals; sideAssists += dAssists;
          }
          expect(sideGoals).toBeLessThanOrEqual(goals);
          expect(sideAssists).toBeLessThanOrEqual(goals);
          expect(starters).toBeLessThanOrEqual(11);
          if (sideGoals < goals) guestGoalSides++;
        }
      }
    }
    expect(fixturesChecked).toBe(14 * clubsIn(s, DOMESTIC).length / 2);
    console.log(`[youth goals] seed ${seed}: fixtures ${fixturesChecked}; sides where a guest (not a record) scored ${guestGoalSides}; individual players with more assists than goals in a fixture ${playerAssistsAboveGoals}`);
  });
});

describe('injury, growth, money and reputation', () => {
  test('academy players injured at lineup lock do not appear; one fit on the day he returns does', () => {
    let s = career(1);
    const academy = academyOf(s, s.userClub);
    expect(academy.length).toBeGreaterThan(1);
    const [returning, ...out] = academy;
    for (const p of out) p.injuredUntil = s.day + 60;
    returning.injuredUntil = s.day;
    s = playMatch(s);
    for (const p of out) expect(youthLine(s.people[p.id], s.season)).toBeUndefined();
    expect(youthLine(s.people[returning.id], s.season)?.apps).toBe(1);
  });

  test('a player injured for the season is absent from every round until he is fit', () => {
    let s = career(2);
    const p = academyOf(s, s.userClub)[0];
    p.injuredUntil = s.day + 1000;
    for (let i = 0; i < 3; i++) s = playMatch(s);
    expect(youthLine(s.people[p.id], s.season)).toBeUndefined();
  });

  test('an academy with nobody fit still plays, on guests, and guests can score', () => {
    let s = career(3);
    const club = s.userClub;
    for (const p of academyOf(s, club)) p.injuredUntil = s.day + 500;
    let userGoals = 0, userFixtures = 0;
    for (let i = 0; i < 6; i++) {
      const before = s;
      s = playMatch(s);
      for (const { f, score } of roundFixtures(before, s)) {
        if (f.home !== club && f.away !== club) continue;
        userGoals += f.home === club ? score[0] : score[1];
        userFixtures++;
      }
    }
    expect(Object.values(snap(s)).filter((l) => l.clubId === club)).toHaveLength(0);
    expect(userFixtures).toBe(6);
    expect(userGoals).toBeGreaterThan(0);
    console.log(`[youth guests] seed 3, academy wholly injured: ${userGoals} goals for the academy in ${userFixtures} fixtures; no records made`);
  });

  test.each(SEEDS)('seed %i: a season of academy play changes no growth, injuries, cash, reputation or senior result (rules 7 against rules 6 twin)', (seed) => {
    const a = career(seed);
    const b = clone(a);
    b.rules = 6;
    const runA = playSeason(a), runB = playSeason(b);
    expect(Object.keys(runA.youth!.results).length).toBeGreaterThan(0);
    expect(runB.youth).toBeUndefined();
    expect(normalised(runA)).toEqual(normalised(runB));
  });

  test('reputation and popularity do not change youth results or lines', () => {
    const base = career(1);
    const mutated = clone(base);
    for (const c of Object.values(mutated.clubs)) {
      c.reach = { home: 5, neutral: 5, foreign: 5 };
      c.establishedReach = { home: 5, neutral: 5, foreign: 5 };
    }
    for (const p of Object.values(mutated.people)) {
      p.reach = { home: 100, neutral: 100, foreign: 100 };
      p.approval = { home: 100, neutral: 100, foreign: 100 };
    }
    const a = playSeason(base), b = playSeason(mutated);
    expect(b.youth!.results).toEqual(a.youth!.results);
    expect(snap(b)).toEqual(snap(a));
  });
});

describe('season rollover honours', () => {
  test.each(SEEDS)('seed %i: rollover records youthHistory, awards one academy honour per league, and clears s.youth', (seed) => {
    const s = afterSeason(seed);
    expect(s.youth).toBeUndefined();
    expect(s.youthHistory).toHaveLength(1);
    const row = s.youthHistory![0];
    expect(row.season).toBe(0);
    expect(row.league).toBeUndefined();
    expect(clubsIn(s, DOMESTIC)).toContain(row.champion);
    expect(row.userRank === null || (row.userRank >= 1 && row.userRank <= clubsIn(s, DOMESTIC).length)).toBe(true);
    const honours = s.milestones.filter((m) => m.type === 'academy-honour');
    if (row.best === null) {
      expect(honours).toHaveLength(0);
    } else {
      expect(honours).toHaveLength(1);
      expect(honours[0].personId).toBe(row.best);
      const line = youthLine(s.people[row.best], 0);
      expect(line).toBeDefined();
      expect(line!.apps).toBeGreaterThanOrEqual(YOUTH.minApps);
      expect(honours[0].clubId).toBe(line!.clubId);
    }
  });

  test('a rollover with the academy records removed beforehand matches a rules 6 twin exactly', () => {
    const youthPlayed = playSeason(career(1));
    delete youthPlayed.youth;
    for (const p of Object.values(youthPlayed.people)) delete p.youth;
    const control = fullSeasonEnd(youthPlayed);
    const twin = career(1);
    twin.rules = 6;
    expect(normalised(control)).toEqual(normalised(fullSeason(twin)));
  });

  test('observation only: academy records through a rollover move promotions and so money (not asserted)', () => {
    const withYouth = afterSeason(1);
    const youthPlayed = playSeason(career(1));
    delete youthPlayed.youth;
    for (const p of Object.values(youthPlayed.people)) delete p.youth;
    const without = normalised(fullSeasonEnd(youthPlayed)) as Record<string, unknown>;
    const withY = normalised(withYouth) as Record<string, unknown>;
    const differing = Object.keys(without).filter((k) => JSON.stringify(without[k]) !== JSON.stringify(withY[k]));
    console.log(`[youth rollover] top-level fields that differ when academy form is present through rollover (seed 1): ${differing.join(', ')}`);
  });

  test('a season with no academy play records nothing', () => {
    const s = career(1);
    expect(s.youth).toBeUndefined();
    expect(youthTable(s)).toHaveLength(clubsIn(s, DOMESTIC).length);
    expect(youthTable(s).every((r) => r.played === 0 && r.points === 0)).toBe(true);
  });
});

describe('youthNudge', () => {
  const withLine = (s: GameState, p: Person, apps: number, rating: number): void => {
    p.youth = [{ season: s.season, clubId: p.clubId ?? s.userClub, apps, minutes: apps * 90, goals: 0, assists: 0, ratingSum: apps * rating }];
  };

  test('zero below the minimum appearances, however good the form', () => {
    const s = career(1);
    const p = academyOf(s, s.userClub)[0];
    withLine(s, p, YOUTH.minApps - 1, 10);
    expect(youthNudge(s, p)).toBe(0);
    delete p.youth;
    expect(youthNudge(s, p)).toBe(0);
  });

  test('bounded to plus or minus one across every rating and appearance count', () => {
    const s = career(1);
    const p = academyOf(s, s.userClub)[0];
    for (let apps = YOUTH.minApps; apps <= 40; apps++) {
      for (let rating = 4; rating <= 10; rating += 0.25) {
        withLine(s, p, apps, rating);
        expect(Math.abs(youthNudge(s, p))).toBeLessThanOrEqual(1);
      }
    }
    withLine(s, p, YOUTH.minApps, 10);
    expect(youthNudge(s, p)).toBe(1);
    withLine(s, p, YOUTH.minApps, 4);
    expect(youthNudge(s, p)).toBe(-1);
    withLine(s, p, YOUTH.minApps, YOUTH.average);
    expect(youthNudge(s, p)).toBe(0);
  });

  test('zero under rules below 7, and only from this season\'s line', () => {
    const s = career(1);
    const p = academyOf(s, s.userClub)[0];
    withLine(s, p, YOUTH.minApps, 10);
    s.rules = 6;
    expect(youthNudge(s, p)).toBe(0);
    s.rules = 7;
    p.youth![0].season = s.season - 1;
    expect(youthNudge(s, p)).toBe(0);
    expect(youthRating(p.youth![0])).toBe(10);
  });
});

describe('rules before 7 play nothing', () => {
  test('rules 6: a full season records no academy results, lines, history or honours', () => {
    const s = career(1);
    s.rules = 6;
    const mid = playSeason(s);
    expect(mid.youth).toBeUndefined();
    expect(Object.values(mid.people).some((p) => p.youth !== undefined)).toBe(false);
    const end = fullSeason(s);
    expect(end.youthHistory).toBeUndefined();
    expect(end.milestones.some((m) => m.type === 'academy-honour')).toBe(false);
    expect(Object.values(end.people).some((p) => p.youth !== undefined)).toBe(false);
  });

  test('rules 1: a played season records no academy results', () => {
    const s = career(1);
    s.rules = 1;
    const mid = playSeason(s);
    expect(mid.youth).toBeUndefined();
    expect(Object.values(mid.people).some((p) => p.youth !== undefined)).toBe(false);
  });
});

describe('two-league career (TEST FIXTURE)', () => {
  test('tables are separate per league and only their own clubs appear', () => {
    let s = twoLeagueCareer(1);
    expect(s.leagues?.length).toBeGreaterThan(0);
    for (let i = 0; i < 4; i++) s = playMatch(s);
    for (const league of leagueIds(s)) {
      const ids = new Set(clubsIn(s, league));
      const table = youthTable(s, league);
      expect(table.every((r) => ids.has(r.clubId))).toBe(true);
      expect(table).toHaveLength(ids.size);
      const expectedPlayed = s.fixtures.filter((f) => f.season === s.season && (f.competition ?? DOMESTIC) === league && s.youth!.results[f.id]).length;
      expect(table.reduce((t, r) => t + r.played, 0)).toBe(2 * expectedPlayed);
    }
  });

  test('a finished season records one history row and one academy honour per league', () => {
    const s = fullSeason(twoLeagueCareer(1));
    expect(s.youth).toBeUndefined();
    expect(s.youthHistory!.length).toBe(leagueIds(s).length);
    for (const league of leagueIds(s)) {
      const row = s.youthHistory!.find((r) => (league === DOMESTIC ? r.league === undefined : r.league === league));
      expect(row).toBeDefined();
      expect(clubsIn(s, league)).toContain(row!.champion);
      const honours = s.milestones.filter((m) => m.type === 'academy-honour' && row!.best !== null && m.personId === row!.best);
      expect(honours.length).toBe(row!.best === null ? 0 : 1);
    }
    expect(s.milestones.filter((m) => m.type === 'academy-honour').length).toBe(s.youthHistory!.filter((r) => r.best !== null).length);
  });
});

describe('saves: round trip and damaged values', () => {
  test('a career with academy data and a rollover round-trips to identical text', () => {
    const s = live();
    const text = serialize(s);
    expect(serialize(parseSave(text))).toBe(text);
    expect(parseSave(text).youthHistory).toEqual(s.youthHistory);
  });

  const damaged = (s: GameState, edit: (raw: any) => void): string => {
    const raw = JSON.parse(serialize(s));
    edit(raw);
    return JSON.stringify(raw);
  };
  const aLineRaw = (raw: any): any => Object.values(raw.people).find((x: any) => x.youth?.length) as any;

  test.each([
    ['a negative goal count in a result', (raw: any) => { raw.youth.results[Object.keys(raw.youth.results)[0]] = [-1, 0]; }],
    ['a fractional goal count in a result', (raw: any) => { raw.youth.results[Object.keys(raw.youth.results)[0]] = [0.5, 0]; }],
    ['a result that is not a pair', (raw: any) => { raw.youth.results[Object.keys(raw.youth.results)[0]] = [1]; }],
    ['academy data from a future season', (raw: any) => { raw.youth.season = raw.season + 1; }],
    ['a fractional user rank in the history', (raw: any) => { raw.youthHistory[0].userRank = 1.5; }],
    ['an unknown champion club in the history', (raw: any) => { raw.youthHistory[0].champion = 'ghost-club'; }],
    ['an unknown best player in the history', (raw: any) => { raw.youthHistory[0].best = 'ghost-person'; }],
    ['a line with a text appearance count', (raw: any) => { aLineRaw(raw).youth[0].apps = 'lots'; }],
    ['a line missing its rating sum', (raw: any) => { delete aLineRaw(raw).youth[0].ratingSum; }],
    ['a negative appearance count on a line', (raw: any) => { aLineRaw(raw).youth[0].apps = -3; }],
    ['a fractional goal count on a line', (raw: any) => { aLineRaw(raw).youth[0].goals = 1.5; }],
    ['a line for an unknown club', (raw: any) => { aLineRaw(raw).youth[0].clubId = 'ghost-club'; }],
    ['a result for an unknown fixture', (raw: any) => { raw.youth.results['ghost-fixture'] = [1, 0]; }],
  ])('refuses %s', (_name, edit) => {
    const s = live();
    expect(Object.keys(s.youth!.results).length).toBeGreaterThan(0);
    expect(() => parseSave(damaged(s, edit))).toThrow(SaveError);
  });
});

describe('pruning', () => {
  test('youth lines of departed people with no trace in the career are dropped; traced ones stay', () => {
    const s = clone(afterSeason(1));
    const line = (): NonNullable<Person['youth']> => [{ season: 0, clubId: s.userClub, apps: 3, minutes: 200, goals: 0, assists: 0, ratingSum: 20 }];
    const people = Object.values(s.people).filter((p) => !p.seasons.some((l) => l.apps > 0));
    const [nobody, viaTransfer, viaDossier] = people.slice(0, 3);
    for (const p of [nobody, viaTransfer, viaDossier]) { p.squad = 'departed'; p.youth = line(); }
    s.transfers.push({ personId: viaTransfer.id, from: s.userClub, to: null, day: s.day, fee: 0 } as unknown as GameState['transfers'][number]);
    s.dossiers[viaDossier.id] = {} as GameState['dossiers'][string];
    pruneYouth(s);
    expect(nobody.youth).toBeUndefined();
    expect(viaTransfer.youth).toBeDefined();
    expect(viaDossier.youth).toBeDefined();
  });
});

describe('ten natural seasons (printed report)', () => {
  test('youth data size and academy champion spread over ten seasons, seeds 1 and 2', () => {
    const champions: Record<string, number> = {};
    const lines: string[] = [];
    let violationsPerson = 0, violationsLines = 0, honoursTotal = 0;
    for (const seed of [1, 2]) {
      let s = career(seed);
      for (let season = 0; season < 10; season++) {
        s = fullSeason(s);
        for (const p of Object.values(s.people)) {
          const traced = s.transfers.some((t) => t.personId === p.id && (t.to === s.userClub || t.from === s.userClub)) || !!s.dossiers[p.id] || p.seasons.some((l) => l.apps > 0);
          if (p.squad === 'departed' && p.youth && !traced) violationsPerson++;
          const perSeason = new Map<number, number>();
          for (const l of p.youth ?? []) perSeason.set(l.season, (perSeason.get(l.season) ?? 0) + 1);
          for (const n of perSeason.values()) if (n > 1) violationsLines++;
        }
        if (season === 9) {
          const total = serialize(s).length;
          const youthChars = JSON.stringify({ people: Object.values(s.people).map((p) => p.youth ?? null), history: s.youthHistory ?? null }).length;
          lines.push(`seed ${seed}: after 10 seasons total ${total} chars, academy records ${youthChars} chars (${((100 * youthChars) / total).toFixed(2)}%), history rows ${(s.youthHistory ?? []).length}`);
        }
      }
      for (const row of s.youthHistory ?? []) champions[row.champion] = (champions[row.champion] ?? 0) + 1;
      honoursTotal += s.milestones.filter((m) => m.type === 'academy-honour').length;
      expect(parseSave(serialize(s)).youthHistory).toEqual(s.youthHistory);
    }
    const titles = Object.values(champions);
    console.log(`[youth 10 seasons]\n${lines.join('\n')}`);
    console.log(`[youth 10 seasons] academy champions by club over ${titles.reduce((t, x) => t + x, 0)} club-seasons: ${JSON.stringify(champions)}; distinct champion clubs ${titles.length}; most titles by one club ${Math.max(...titles)}; academy honours awarded ${honoursTotal}`);
    console.log(`[youth 10 seasons] invariant violations: departed nobodies not pruned ${violationsPerson}; people with more than one academy line in one season ${violationsLines}`);
    expect(violationsPerson).toBe(0);
    expect(violationsLines).toBe(0);
  }, 60_000);
});
