// How each computer club came by its fourth goalkeeper, what became of the crowd, and what it cost young players.
// A measurement: nothing in the game is changed. The hooks below only read the state where the rollover decides.
// One file a seed goes to test-output/keeper-trace-<seed>.json; `node scripts/keeper-trace.mjs` adds them up.
//   SEEDS=1,2 YEARS=30 npx vitest run --config vitest.longrun.config.ts tests/keeper-trace.longrun.ts
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { GameState, Person } from '../src/sim/types';

type Seen = { stretched: (s: GameState, club: string) => void; judged: (s: GameState, p: Person, nudge: number) => void; joined: (s: GameState, club: string, id: string, how: 'promoted' | 'signed') => void };
const hook = vi.hoisted(() => ({ on: null as Seen | null }));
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
    promote: (s: GameState, id: string) => { hook.on?.joined(s, s.people[id].clubId!, id, 'promoted'); real.promote(s, id); },
    signTrial: (s: GameState, club: string, id: string, to: 'senior' | 'academy') => { if (to === 'senior') hook.on?.joined(s, club, id, 'signed'); real.signTrial(s, club, id, to); },
  };
});

import { createCareer, fullSeason, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import { seniorPlaces } from '../src/sim/market';
import { age, ovr } from '../src/sim/ratings';
import { sameMarket } from '../src/sim/leagues';
import { serialize } from '../src/sim/save';
import { bar as worthSigning } from '../src/sim/scout';
import { COVERAGE, SENIOR_MAX, SENIOR_MIN, YEAR, type Line } from '../src/sim/rules';
import { lineCounts } from '../src/sim/generate';
import { replay, type Refusal } from './keeper-eligibility';
import { noRoute, rivals, type Rival } from './keeper-route';

const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const YEARS = Number(process.env.YEARS ?? 30);
/** Set only by vitest.keeper-trial.config.ts, which changes how a squad is filled. Never set in the game or in other runs. */
const ARM = (globalThis as { __keeperTrial?: string }).__keeperTrial ?? '';
const r1 = (v: number) => Math.round(v * 10) / 10;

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

  const judged: { season: number; club: string; id: string; role: string; ovr: number; nudge: number; bar: number; barWithoutSpare: number; places: number; keepers: number; before: Refusal[]; after: Refusal[]; together: Refusal[]; ahead: Rival[]; noRoute: boolean; promoted: boolean }[] = [];
  /** A keeper's ability at the start of each season after the club judged him. */
  const levels = new Map<string, number[]>();
  const bars = new Map<string, { bar: number; without: number }>();
  const joined = new Map<string, { how: string; when: 'judged' | 'cover' | 'season'; counts: number; squad: number }>();
  let turning = false, from = 0;
  hook.on = {
    // Called once a club at rollover, on the squad the bar has just been read from.
    stretched: (x, c) => {
      if (!turning || x.season !== from || !computers.includes(c) || bars.has(`${from}:${c}`)) return;
      const squad = members(x, c, 'senior').sort((a, b) => ovr(b) - ovr(a));
      const at = (list: Person[]) => (list.length > 17 ? ovr(list[17]) - 4 : 0);
      const spare = new Set(squad.filter((p) => p.role === 'GK').slice(2).map((p) => p.id));
      bars.set(`${from}:${c}`, { bar: at(squad), without: at(squad.filter((p) => !spare.has(p.id))) });
    },
    judged: (x, p, nudge) => {
      if (!turning || x.season !== from || !computers.includes(p.clubId!)) return;
      const b = bars.get(`${from}:${p.clubId}`)!;
      judged.push({ season: from, club: p.clubId!, id: p.id, role: p.role, ovr: ovr(p), nudge, bar: b.bar, barWithoutSpare: b.without, places: seniorPlaces(x, p.clubId!),
        keepers: keepersOf(x, p.clubId!).length, ...replay(x, p, nudge, b.bar, b.without, judged.filter((j) => j.season === from && j.club === p.clubId && j.role !== 'GK' && !j.promoted && !j.together.length).map((j) => j.id)), ahead: p.role === 'GK' ? rivals(x, p.clubId!, p) : [], noRoute: noRoute(x, p.clubId!, p), promoted: false });
      if (p.role === 'GK') levels.set(p.id, []);
    },
    joined: (x, c, id, how) => {
      if (!computers.includes(c)) return;
      const when = !turning ? 'season' : x.season === from ? 'judged' : 'cover';
      joined.set(`${c}:${id}`, { how, when, counts: keepersOf(x, c).length, squad: permanent(x, c).length });
      if (when === 'judged') judged.filter((j) => j.id === id).at(-1)!.promoted = true;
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
    from = s.season; turning = true;
    s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
    while (s.season === from) s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
    turning = false;
    look();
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

  // What became of every academy player a computer club judged at 19 or took into its seniors early.
  const best = (p: Person, season: number, years: number) => Math.max(0, ...Array.from({ length: years }, (_, i) => minutesIn(p, season + 1 + i)));
  /** Where a keeper went once judged: his next club, whether the manager could have signed him, and his minutes in five seasons. */
  const after = (id: string, season: number, club: string) => {
    const next = s.transfers.filter((t) => t.personId === id && t.to && t.day >= (season + 1) * YEAR - 1)[0];
    return { next: next ? { own: next.to === club, summer: next.day <= (season + 1) * YEAR, season: Math.floor(next.day / YEAR) } : null, unsigned: unsigned.has(`${season + 1}:${id}`),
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
  writeFileSync(`test-output/keeper-trace-${seed}${ARM && `-${ARM}`}.json`, JSON.stringify({ seed, years: YEARS, rules: s.rules, arm: ARM || 'control', world, saveBytes: Buffer.byteLength(serialize(s)), fourth, spells, ends, rows, graduates }));
  expect(s.season).toBe(YEARS);
});
