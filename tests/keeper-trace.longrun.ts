// How each computer club came by its fourth goalkeeper, what became of the crowd, and what it cost young players.
// A measurement: nothing in the game is changed. The hooks below only read the state where the rollover decides.
// One file a seed goes to test-output/keeper-trace-<seed>.json; `node scripts/keeper-trace.mjs` adds them up.
//   SEEDS=1,2 YEARS=30 npx vitest run --config vitest.longrun.config.ts tests/keeper-trace.longrun.ts
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { GameState, Person } from '../src/sim/types';
import type { Marks } from '../src/sim/evidence';

type Seen = { stretched: (s: GameState, club: string) => void; judged: (s: GameState, p: Person, nudge: number) => void; joined: (s: GameState, club: string, id: string, how: 'promoted' | 'signed') => void;
  /** A senior's contract is up and the club is about to decide. */
  expiring: (s: GameState, club: string, p: Person, needed: boolean) => void;
  /** One club's day of business. `go` does it. */
  business: (s: GameState, club: string, window: 0 | 1, league: Marks, go: () => void) => void };
const hook = vi.hoisted(() => ({ on: null as Seen | null }));
// The study is of rules 13, and its write-up quotes it: a later rules version must not change what it replays.
vi.mock('../src/sim/rules', async (original) => ({ ...(await original<Record<string, unknown>>()), RULES_VERSION: 13 }));
vi.mock('../src/sim/planning', async (original) => {
  const real = await original<typeof import('../src/sim/planning')>();
  return { ...real, stretched: (s: GameState, c: string) => { hook.on?.stretched(s, c); return real.stretched(s, c); } };
});
vi.mock('../src/sim/youth', async (original) => {
  const real = await original<typeof import('../src/sim/youth')>();
  return { ...real, youthNudge: (s: GameState, p: Person) => { const n = real.youthNudge(s, p); hook.on?.judged(s, p, n); return n; } };
});
vi.mock('../src/sim/market', async (original) => {
  const real = await original<typeof import('../src/sim/market')>();
  return {
    ...real,
    needsCover: (s: GameState, c: string, p: Person) => { const n = real.needsCover(s, c, p); hook.on?.expiring(s, c, p, n); return n; },
    promote: (s: GameState, id: string) => { hook.on?.joined(s, s.people[id].clubId!, id, 'promoted'); real.promote(s, id); },
    signTrial: (s: GameState, club: string, id: string, to: 'senior' | 'academy') => { if (to === 'senior') hook.on?.joined(s, club, id, 'signed'); real.signTrial(s, club, id, to); },
  };
});

// The same loop as the game's, with each club's turn passed through the hook. CHECK=1 proves the career is the same.
vi.mock('../src/sim/recruit', async (original) => {
  const real = await original<typeof import('../src/sim/recruit')>();
  const { marks } = await import('../src/sim/evidence'), { clubsIn, keyTail, leagueIds } = await import('../src/sim/leagues');
  const { windowOpen } = await import('../src/sim/market'), { dayOfSeason } = await import('../src/sim/money'), { WINDOWS } = await import('../src/sim/rules'), { Rng } = await import('../src/sim/rng');
  return { ...real, recruitDay: (s: GameState) => {
    const on = hook.on;
    if (!on) return real.recruitDay(s);
    if (!windowOpen(s)) return;
    const d = dayOfSeason(s), window: 0 | 1 = d < WINDOWS[1][0] ? 0 : 1;
    let league: Marks | undefined;
    for (const l of leagueIds(s)) {
      const due = clubsIn(s, l).filter((c) => c !== s.userClub && real.recruitDates(s, c, window).includes(d));
      for (const club of new Rng(s.seed, 'recruit-order', s.day, ...keyTail(l)).shuffle(due)) { const m = league ??= marks(s); on.business(s, club, window, m, () => real.recruit(s, club, window, m)); }
    }
  } };
});

import { createHash } from 'node:crypto';
import { createCareer, fullSeason, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import { seniorPlaces, signTrialError } from '../src/sim/market';
import { youthLeaders } from '../src/sim/youth';
import { age, ovr } from '../src/sim/ratings';
import { sameMarket } from '../src/sim/leagues';
import { serialize } from '../src/sim/save';
import { bar as worthSigning } from '../src/sim/scout';
import { COVERAGE, SENIOR_MAX, SENIOR_MIN, YEAR, type Line } from '../src/sim/rules';
import { lineCounts } from '../src/sim/generate';
import { replay, type Refusal } from './keeper-eligibility';
import { lapses, noRoute, noRouteAtFirst, rivals, type Rival } from './keeper-route';
import { beforeBusiness, beforeCover, FileLog } from './keeper-follow';

const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const YEARS = Number(process.env.YEARS ?? 30);
/** Set only by vitest.keeper-trial.config.ts, which changes how a squad is filled. Never set in the game or in other runs. */
const ARM = (globalThis as { __keeperTrial?: string }).__keeperTrial ?? '';
const r1 = (v: number) => Math.round(v * 10) / 10;

const reallyStretched = (await vi.importActual<typeof import('../src/sim/planning')>('../src/sim/planning')).stretched;
const permanent = (s: GameState, c: string) => members(s, c, 'senior').filter((p) => !p.temporary);
const keepersOf = (s: GameState, c: string) => permanent(s, c).filter((p) => p.role === 'GK').sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id));
const minutesIn = (p: Person, season: number, club?: string) => p.seasons.filter((l) => l.season === season && (!club || l.clubId === club)).reduce((t, l) => t + l.minutes, 0);

test.each(SEEDS)('seed %i', { timeout: 3_600_000 }, (seed) => {
  // The change under test is the one asked for: a cached copy of the code must never stand in for another arm.
  expect(ARM).toBe(process.env.KEEPER_ARM ?? '');
  let s = createCareer(seed);
  const computers = s.fixtureClubs.filter((c) => c !== s.userClub);
  const opening = new Map(Object.values(s.people).map((p) => [p.id, p.clubId ? p.squad : 'pool']));
  /** Where a player first came from: the opening squads and academies, a later intake (its season), or the unattached. */
  const origin = (id: string): string => opening.has(id) ? `opening ${opening.get(id)}` : id.startsWith('i') ? 'later intake' : s.emergencies.some((e) => e.personId === id) ? 'emergency' : 'later pool';

  const judged: { season: number; club: string; id: string; role: string; ovr: number; nudge: number; bar: number; barWithoutSpare: number; places: number; keepers: number; before: Refusal[]; after: Refusal[]; together: Refusal[]; ahead: Rival[]; noRoute: boolean; atFirst: boolean; leader: boolean; promoted: boolean }[] = [];
  /** A keeper's ability at the start of each season after the club judged him. */
  const levels = new Map<string, number[]>();
  const bars = new Map<string, { bar: number; without: number }>();
  const joined = new Map<string, { how: string; when: 'judged' | 'cover' | 'season'; counts: number; squad: number }>();
  let turning = false, from = 0;
  const tight = new Set<string>();
  /** Keepers whose contracts were up, as the club stood when it decided. `route` is the renewal trial's rule: true if he would be let go. */
  const files = new FileLog();
  const expiring = new Map<string, { season: number; club: string; id: string; ovr: number; age: number; ahead: number; needed: boolean; overBar: boolean; lapse: boolean }>();
  /** Keepers refused for want of a route, or let go by the renewal rule, for five seasons from then. One entry a man and departure. */
  interface Followed { season: number; club: string; id: string; kind: 'graduate' | 'lapsed'; stops: Record<string, number>; judged: number[]; real: number[]; truly: number; eligible: number; visits: number; cover: { judged: number; rank: number | null; of: number; by: string; real: number; chosen: number }[]; status: string[] }
  const followed = new Map<string, Followed>();
  /** Every time a club wanted a keeper, or filled a place with one, while any of them was free. */
  const vacancies: object[] = [];
  const add = (season: number, club: string, id: string, kind: Followed['kind']) => { const key = `${season}:${id}`; if (!followed.has(key)) followed.set(key, { season, club, id, kind, stops: {}, judged: [], real: [], truly: 0, eligible: 0, visits: 0, cover: [], status: [] }); };
  const following = (x: GameState): Followed[] => {
    for (const j of judged) if (j.season === from && ARM === 'promotion' && j.noRoute && !j.before.length) add(j.season, j.club, j.id, 'graduate');
    for (const e of expiring.values()) if (e.season === from && ARM === 'renewal' && e.lapse && !e.needed && e.overBar && !tight.has(`${from}:${e.club}`)) add(e.season, e.club, e.id, 'lapsed');
    const latest = new Map([...followed.values()].map((f) => [f.id, f]));
    return [...latest.values()].filter((f) => x.people[f.id].squad === 'free' && x.day < (f.season + 6) * YEAR);
  };
  const came2 = (p: Person) => ({ id: p.id, age: 0, ovr: r1(ovr(p)), from: p.squad === 'senior' ? 'a club' : p.squad === 'academy' ? 'own academy' : p.squad === 'pool' ? 'unsigned name' : p.seasons.some((l) => l.minutes > 0) ? 'free agent who has played' : 'free agent who has not' });
  hook.on = {
    // Called once a club at rollover, on the squad the bar has just been read from.
    expiring: (x, c, p, needed) => {
      if (!turning || x.season !== from || p.role !== 'GK' || p.squad !== 'senior' || p.clubId !== c || p.temporary || !computers.includes(c) || p.contract!.until > x.season) return;
      // The last asking is the club's own decision; earlier ones are other rules looking ahead.
      files.decided(x, from, p.id);
      expiring.set(`${from}:${p.id}`, { season: from, club: c, id: p.id, ovr: ovr(p), age: age(p, x.day), ahead: rivals(x, c, p).filter((v) => v.fit).length, needed, overBar: ovr(p) >= (bars.get(`${from}:${c}`)?.bar ?? 0), lapse: lapses(x, c, p) });
    },
    business: (x, c, window, league, go) => {
      const who = computers.includes(c) ? following(x) : [];
      if (!who.length) return go();
      const men = who.map((f) => x.people[f.id]), look = beforeBusiness(x, c, window, league, men);
      const can = men.map((p) => !signTrialError(x, c, p, 'senior')), was = new Map(Object.values(x.people).filter((p) => p.role === 'GK').map((p) => [p.id, came2(p)]));
      go();
      look.settle(x);
      who.forEach((f, i) => {
        const v = look.views.get(f.id)!, key = `${v.reason ?? '-'}|${v.stop}`;
        f.visits++; f.stops[key] = (f.stops[key] ?? 0) + 1;
        if (can[i]) f.eligible++;
        if (v.judged !== null) { f.judged.push(r1(v.judged)); f.real.push(r1(ovr(men[i]))); if (v.truly) f.truly++; }
      });
      const got = look.got();
      if (look.wanted) vacancies.push({ season: x.season, club: c, how: 'window', reason: look.reason, open: who.length, got: got && { ...was.get(got.id)!, age: age(x.people[got.id], x.day) } });
    },
    stretched: (x, c) => {
      if (!turning || x.season !== from || !computers.includes(c) || bars.has(`${from}:${c}`)) return;
      if (reallyStretched(x, c)) tight.add(`${from}:${c}`);
      const squad = members(x, c, 'senior').sort((a, b) => ovr(b) - ovr(a));
      const at = (list: Person[]) => (list.length > 17 ? ovr(list[17]) - 4 : 0);
      const spare = new Set(squad.filter((p) => p.role === 'GK').slice(2).map((p) => p.id));
      bars.set(`${from}:${c}`, { bar: at(squad), without: at(squad.filter((p) => !spare.has(p.id))) });
    },
    judged: (x, p, nudge) => {
      if (!turning || x.season !== from || !computers.includes(p.clubId!)) return;
      const b = bars.get(`${from}:${p.clubId}`)!;
      judged.push({ season: from, club: p.clubId!, id: p.id, role: p.role, ovr: ovr(p), nudge, bar: b.bar, barWithoutSpare: b.without, places: seniorPlaces(x, p.clubId!),
        keepers: keepersOf(x, p.clubId!).length, ...replay(x, p, nudge, b.bar, b.without, judged.filter((j) => j.season === from && j.club === p.clubId && j.role !== 'GK' && !j.promoted && !j.together.length).map((j) => j.id)), ahead: p.role === 'GK' ? rivals(x, p.clubId!, p) : [], noRoute: noRoute(x, p.clubId!, p), atFirst: noRouteAtFirst(x, p.clubId!, p),
        // Named to the manager on the academy league's page, one of two ways to hear of another club's youngster.
        leader: p.role === 'GK' && youthLeaders(x).slice(0, 10).some((l) => l.p.id === p.id), promoted: false });
      if (p.role === 'GK') { levels.set(p.id, []); files.decided(x, from, p.id); }
    },
    joined: (x, c, id, how) => {
      if (!computers.includes(c)) return;
      const when = !turning ? 'season' : x.season === from ? 'judged' : 'cover';
      joined.set(`${c}:${id}`, { how, when, counts: keepersOf(x, c).length, squad: permanent(x, c).length });
      if (when === 'judged') judged.filter((j) => j.id === id).at(-1)!.promoted = true;
      const p = x.people[id];
      if (when === 'cover' && p.role === 'GK') {
        const who = following(x), short = tight.has(`${from}:${c}`);
        if (!short) for (const v of beforeCover(x, c, id, who.map((f) => x.people[f.id]))) followed.get(`${who.find((f) => f.id === v.id)!.season}:${v.id}`)!.cover.push({ judged: r1(v.judged), rank: v.rank, of: v.of, by: c, real: r1(ovr(x.people[v.id])), chosen: r1(ovr(p)) });
        vacancies.push({ season: x.season, club: c, how: short ? 'rebuild' : 'cover', reason: null, open: who.length, got: { ...came2(p), age: age(p, x.day) } });
      }
    },
  };

  interface Spell { club: string; id: string; route: string; want: string | null; filled: { keepers: number; squad: number } | null; /** Place among the club's keepers when last seen, best first. */ rank: number; origin: string; season: number; age: number; ovr: number; before: number; renewals: number; until: number; end: number | null; exit: string | null }
  const spells: Spell[] = [];
  /** Keepers' contracts that ran out, by their place in the queue, and whether the club kept them. */
  const ends: { season: number; club: string; id: string; rank: number; of: number; age: number; kept: boolean }[] = [];
  const open = new Map<string, Spell>();
  const fourth: object[] = [];
  const had = new Set<string>();
  const last = new Map(computers.map((c) => [c, new Set<string>()]));
  /** Compare every club's keepers with the last look, and say how each new one came. */
  const look = (first = false) => {
    for (const c of computers) {
      const now = keepersOf(s, c), known = last.get(c)!, fresh: Spell[] = [];
      for (const p of now) {
        const key = `${c}:${p.id}`;
        if (known.has(p.id)) {
          const x = open.get(key)!;
          if (p.contract!.until > x.until) { x.renewals++; ends.push({ season: s.season - 1, club: c, id: p.id, rank: x.rank, of: known.size, age: age(p, s.day), kept: true }); }
          x.until = p.contract!.until;
          continue;
        }
        const move = s.transfers.filter((t) => t.personId === p.id && t.to === c).at(-1), j = joined.get(key);
        // Each spell at a club has its own way in.
        joined.delete(key);
        const want = (s.interest ?? []).filter((x) => x.season === s.season && x.clubId === c && x.personId === p.id && x.status === 'signed').at(-1)?.reason ?? null;
        const route = first ? 'opening squad' : s.emergencies.some((e) => e.personId === p.id && e.clubId === c) ? 'emergency'
          : j ? `${j.how} ${{ judged: 'on ability at 19', cover: 'to fill the squad', season: 'in season' }[j.when]}`
          : move?.from ? 'bought from a club' : 'signed unattached';
        const x: Spell = { club: c, id: p.id, route, want, filled: j?.when === 'cover' ? { keepers: j.counts, squad: j.squad } : null, rank: 0, origin: origin(p.id), season: s.season, age: age(p, s.day), ovr: r1(ovr(p)), before: known.size, renewals: 0, until: p.contract!.until, end: null, exit: null };
        spells.push(x); open.set(key, x); fresh.push(x);
      }
      for (const id of known) if (!now.some((p) => p.id === id)) {
        const x = open.get(`${c}:${id}`)!, p = s.people[id];
        if (x.until < s.season && p.squad !== 'retired') ends.push({ season: s.season - 1, club: c, id, rank: x.rank, of: known.size, age: age(p, s.day), kept: false });
        x.end = s.season; x.exit = p.squad === 'retired' ? 'retired' : p.clubId && p.clubId !== c ? 'sold' : 'released';
        open.delete(`${c}:${id}`);
      }
      if (now.length >= 4 && !had.has(c)) {
        had.add(c);
        fourth.push({
          seed, club: c, season: s.season, inSeason: s.day - s.season * YEAR, count: now.length, squad: permanent(s, c).length,
          arrived: fresh.map((x) => ({ route: x.route, origin: x.origin, age: x.age, rank: now.findIndex((p) => p.id === x.id) + 1, want: x.want, filled: x.filled })),
          keepers: now.map((p) => { const x = open.get(`${c}:${p.id}`)!; return { id: p.id, age: age(p, s.day), ovr: r1(ovr(p)), route: x.route, origin: x.origin, renewals: x.renewals, here: s.season - x.season, lastSeason: minutesIn(p, s.season - 1, c) }; }),
        });
      }
      now.forEach((p, i) => { open.get(`${c}:${p.id}`)!.rank = i + 1; });
      last.set(c, new Set(now.map((p) => p.id)));
    }
  };
  look(true);

  const books = (x: GameState) => Object.values(x.clubs).map((c) => c.cash - (x.ledgerCarry[c.id] ?? 0) - x.txns.filter((t) => t.clubId === c.id).reduce((a, t) => a + t.amount, 0));
  const opened = books(s);
  /** What each season offered the manager, and what the computer clubs did in it. */
  const world: object[] = [];
  /** Free agents the manager could approach at a season start, as `season:id`. */
  const unsigned = new Set<string>();
  /** The whole world, hashed at each season's last whistle: equal in two arms while their histories still match. */
  const digest: string[] = [];
  let seen = 0, covered = 0;
  const rows: object[] = [];
  for (let y = 0; y < YEARS; y++) {
    const start = new Map(computers.map((c) => [c, { keepers: keepersOf(s, c).map((p) => ({ id: p.id, age: age(p, s.day), ovr: r1(ovr(p)), wage: p.contract!.wage })), squad: permanent(s, c).map((p) => p.id), wages: permanent(s, c).reduce((t, p) => t + p.contract!.wage, 0) }]));
    const day = s.day;
    const names = Object.values(s.people).filter((p) => p.squad === 'pool' && age(p, day) <= 18), good = names.filter((p) => p.ceiling >= worthSigning(s, p)).map((p) => p.id);
    const free = Object.values(s.people).filter((p) => p.squad === 'free' && age(p, day) <= 21 && sameMarket(s, s.userClub, p));
    for (const p of free) unsigned.add(`${y}:${p.id}`);
    const short = computers.map((c) => { const k = lineCounts(permanent(s, c)); return { below: (Object.keys(COVERAGE) as Line[]).some((l) => k[l] < COVERAGE[l]) || permanent(s, c).length < SENIOR_MIN, under22: permanent(s, c).length < 22, lines: k }; });
    while (nextFixture(s)) { s = must(settle(s), { type: 'play' }); look(); }
    const people = Object.values(s.people);
    for (const c of computers) {
      const st = start.get(c)!;
      const young = people.filter((p) => p.role !== 'GK' && age(p, day) <= 21 && minutesIn(p, y, c) > 0);
      const by = (f: (p: Person) => boolean) => young.filter(f).reduce((t, p) => t + minutesIn(p, y, c), 0);
      rows.push({
        season: y, club: c, keepers: st.keepers.map((k) => ({ ...k, minutes: minutesIn(s.people[k.id], y, c) })),
        squad: st.squad.length, empty: SENIOR_MAX - st.squad.length, wages: st.wages,
        idleOutfield: st.squad.filter((id) => s.people[id].role !== 'GK' && minutesIn(s.people[id], y) === 0).length,
        u21: by(() => true), u21Opening: by((p) => opening.has(p.id)),
        u21Graduates: by((p) => !!p.discoveredBy && p.discoveredBy === c && !opening.get(p.id)?.startsWith('senior')),
        u21Players: young.length,
      });
    }
    const lost = (ids: string[]) => ids.filter((id) => s.people[id].clubId && s.people[id].clubId !== s.userClub).length;
    const cover = s.emergencies.slice(covered).filter((e) => computers.includes(e.clubId));
    world.push({
      season: y, freeYoung: free.length, freeKeepers: free.filter((p) => p.role === 'GK').length, names: names.length, good: good.length, namesLost: lost(names.map((p) => p.id)), goodLost: lost(good),
      below: short.filter((x) => x.below).length, under22: short.filter((x) => x.under22).length,
      lines: Object.fromEntries((Object.keys(COVERAGE) as Line[]).map((l) => [l, short.reduce((t, x) => t + x.lines[l], 0) / short.length])),
      cover: cover.length, coverKeepers: cover.filter((e) => s.people[e.personId].role === 'GK').length,
      cash: computers.map((c) => s.clubs[c].cash), userCash: s.clubs[s.userClub].cash,
    });
    covered = s.emergencies.length;
    digest.push(createHash('sha256').update(serialize(s)).digest('hex').slice(0, 16));
    from = s.season; turning = true;
    s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
    while (s.season === from) s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
    turning = false;
    look();
    following(s);
    files.seasonStart(s);
    for (const f of followed.values()) if (f.status.length < 5) { const p = s.people[f.id]; f.status.push(p.squad === 'senior' ? (p.clubId === f.club ? 'same club' : p.clubId === s.userClub ? 'manager' : 'another club') : p.squad); }
    for (const [id, v] of levels) v.push(r1(ovr(s.people[id])));
    expect(books(s)).toEqual(opened);
    const moves = s.transfers.slice(seen);
    seen = s.transfers.length;
    Object.assign(world[y], { sales: moves.filter((t) => t.from && t.to && t.fee > 0).length, fees: moves.filter((t) => t.from && t.to).reduce((a, t) => a + t.fee, 0), fromPool: moves.filter((t) => !t.from && t.to && computers.includes(t.to)).length });
  }
  // The same career without the hooks, so looking has changed nothing.
  hook.on = null;
  if (process.env.CHECK) { let plain = createCareer(seed); for (let y = 0; y < YEARS; y++) plain = fullSeason(plain); expect(serialize(s)).toBe(serialize(plain)); }

  // Our reading of the rollover's test agrees with the game on every player, and in that trial with its one added test.
  for (const j of judged) expect([j.id, j.season, !j.before.length && !(ARM === 'promotion' && j.noRoute)]).toEqual([j.id, j.season, j.promoted]);

  // The renewal trial let go exactly those its rule names.
  if (ARM === 'renewal') for (const e of expiring.values()) if (e.lapse && !e.needed && !tight.has(`${e.season}:${e.club}`)) expect(s.transfers.some((t) => t.personId === e.id && t.from === e.club && t.day === (e.season + 1) * YEAR - 1)).toBe(true);

  // What became of every academy player a computer club judged at 19 or took into its seniors early.
  const best = (p: Person, season: number, years: number) => Math.max(0, ...Array.from({ length: years }, (_, i) => minutesIn(p, season + 1 + i)));
  /** Where a keeper went once judged: his next club, whether the manager could have signed him, and his minutes in five seasons. */
  const after = (id: string, season: number, club: string) => {
    const next = s.transfers.filter((t) => t.personId === id && t.to && t.day >= (season + 1) * YEAR - 1)[0];
    return { next: next ? { own: next.to === club, summer: next.day <= (season + 1) * YEAR, season: Math.floor(next.day / YEAR), within5: next.day < (season + 6) * YEAR } : null, unsigned: unsigned.has(`${season + 1}:${id}`),
      /** Seasons played after the decision before the career ended. */
      observed: YEARS - season - 1, ...files.of(season, id),
      minutes5: Array.from({ length: 5 }, (_, i) => minutesIn(s.people[id], season + 1 + i)).reduce((a, b) => a + b, 0) };
  };
  const graduates = judged.map((j) => ({ ...j, ovr: r1(j.ovr), nudge: r1(j.nudge), bar: r1(j.bar), barWithoutSpare: r1(j.barWithoutSpare),
    // Unrounded, so the tables never judge a close case on a rounded number.
    reached: j.ovr + j.nudge >= j.bar,
    /** Refused, and nothing would have stood in the way had the spare keepers been gone. */
    turnedAway: !j.promoted && !j.after.length, turnedAwayTogether: !j.promoted && !j.together.length,
    origin: origin(j.id), ...(levels.has(j.id) && { levels: levels.get(j.id)!.slice(0, 6), ...after(j.id, j.season, j.club) }),
    best5: best(s.people[j.id], j.season, 5), bestOwn5: Math.max(0, ...Array.from({ length: 5 }, (_, i) => minutesIn(s.people[j.id], j.season + 1 + i, j.club))) }));
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/keeper-trace-${seed}${ARM && `-${ARM}`}.json`, JSON.stringify({ seed, years: YEARS, rules: s.rules, arm: ARM || 'control', world, saveBytes: Buffer.byteLength(serialize(s)), fourth, spells, ends, rows, graduates, digest, vacancies,
    followed: [...followed.values()].map((f) => ({ ...f, ...after(f.id, f.season, f.club) })),
    expiring: [...expiring.values()].map((e) => ({ ...e, ovr: r1(e.ovr), tight: tight.has(`${e.season}:${e.club}`), stayed: !s.transfers.some((t) => t.personId === e.id && t.from === e.club && t.day >= (e.season + 1) * YEAR - 1 && t.day <= (e.season + 1) * YEAR), ...after(e.id, e.season, e.club) })) }));
  expect(s.season).toBe(YEARS);
});
