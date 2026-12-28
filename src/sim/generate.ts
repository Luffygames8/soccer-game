import { Rng, clamp } from './rng';
import { CLUB_SEEDS, NAMES, NAT_WEIGHT, REGIONS, SCOUTS } from './data';
import {
  COVERAGE, FAMILY_SKILLS, MONEY, PEAK_BANDS, POOL, RULES_VERSION, SECONDARY_ROLES, YEAR, type Line, type Role,
  ROLE_LINE, ROLE_WEIGHTS, FAMILIES, POUND,
} from './rules';
import type { Club, GameState, Person, SeasonLine } from './types';
import { ovr, roleScore } from './ratings';
import { DOMESTIC, keyTail, leagueOf, marketOf } from './leagues';
import { IBERIA, IBERIA_CLUBS, IBERIAN_NAMES, type IberianNat } from './iberia';

export const SCHEMA = 14;
/** The two-league test world is disposable: it opens only in the exact build family that made it. */
export const FIXTURE_SCHEMA = 2000 + SCHEMA;

export function emptyLine(season: number, clubId: string): SeasonLine {
  return {
    season, clubId, apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, shots: 0, onTarget: 0, chances: 0,
    duels: 0, duelsWon: 0, faced: 0, saves: 0, xgFaced: 0, conceded: 0, onPitchConceded: 0, cleanSheets: 0, ratingSum: 0, attachment: 0, captain: false, title: false,
  };
}

/** Build a skill vector whose natural-role score is within 0.1 of target. */
function makeSkills(rng: Rng, role: Role, target: number): number[] {
  const skills = new Array<number>(30).fill(0);
  const keeper = role === 'GK';
  const relevant: number[] = [];
  for (const f of FAMILIES) {
    const off = rng.uniform(-7, 7);
    for (const i of FAMILY_SKILLS[f]) {
      if (f === 'K' && !keeper) skills[i] = rng.uniform(5, 20);
      else {
        skills[i] = clamp(target + off + rng.uniform(-5, 5) - (keeper && !ROLE_WEIGHTS.GK[f] ? 18 : 0), 1, 99);
        if (ROLE_WEIGHTS[role][f]) relevant.push(i);
      }
    }
  }
  const order = rng.shuffle(relevant);
  skills[order[0]] = clamp(skills[order[0]] + 8, 1, 99);
  skills[order[1]] = clamp(skills[order[1]] - 8, 1, 99);
  for (let n = 0; n < 40; n++) {
    const diff = target - roleScore(skills, role);
    if (Math.abs(diff) < 0.05) break;
    for (const i of relevant) skills[i] = clamp(skills[i] + diff, 1, 99);
  }
  return skills;
}

export interface PersonSpec {
  id: string; role: Role; age: number; target: number; ceiling: number; day: number;
  curve?: Person['curve']; nat?: string;
  /** What the random draws are keyed by, when that is not the id. */
  key?: string;
  /** Name lists to use instead of the shared ones for this nationality. */
  names?: { first: string[]; last: string[] };
}

export function makePerson(seed: number, spec: PersonSpec, taken: Set<string>): Person {
  const key = spec.key ?? spec.id;
  const rng = new Rng(seed, 'person', key);
  const nat = spec.nat ?? rng.weighted(Object.keys(NAMES), (n) => NAT_WEIGHT[n]);
  const pool = spec.names ?? NAMES[nat];
  // Keyed players draw names apart, so a clash with someone else's name changes nothing but the name.
  const naming = spec.key === undefined ? rng : new Rng(seed, 'name', spec.key);
  let first = naming.pick(pool.first), last = naming.pick(pool.last);
  for (let i = 0; i < 30 && taken.has(`${first} ${last}`); i++) { first = naming.pick(pool.first); last = naming.pick(pool.last); }
  // Luck can miss the last free names, so look for one before accepting a repeat.
  if (taken.has(`${first} ${last}`)) {
    const free = pool.first.flatMap((f) => pool.last.map((l) => [f, l])).find(([f, l]) => !taken.has(`${f} ${l}`));
    if (free) [first, last] = free;
  }
  taken.add(`${first} ${last}`);
  const skills = makeSkills(new Rng(seed, 'skills', key), spec.role, spec.target);
  const ceiling = Math.max(spec.ceiling, Math.ceil(roleScore(skills, spec.role)));
  const trait = () => Math.round(((rng.next() + rng.next()) / 2) * 100);
  const person: Person = {
    id: spec.id, first, last, nat,
    born: spec.day - spec.age * YEAR - rng.int(0, YEAR - 1),
    appearance: rng.int(0, 2 ** 30),
    foot: rng.chance(0.75) ? 'Right' : 'Left',
    role: spec.role, secondary: [], skills, ceiling,
    curve: spec.curve ?? rng.weighted(['early', 'standard', 'late'] as const, (c) => (c === 'standard' ? 60 : 20)),
    traits: { professionalism: trait(), impulsiveness: trait(), outspokenness: trait(), media: trait(), empathy: trait(), resilience: trait() },
    clubId: null, squad: 'pool', contract: null,
    fitness: 100, injuredUntil: 0, confidence: 50, frustration: 0, trust: 50, focus: null,
    reputation: clamp(Math.round(spec.target - 30), 5, 60), standing: 60, attention: 0,
    reach: { home: 10, neutral: 5, foreign: 3 }, approval: { home: 50, neutral: 50, foreign: 50 },
    attachment: {}, trainingDays: {}, seasons: [], recent: { form: [], minutes: [] },
    discoveredBy: null, debut: {}, unattachedSeasons: 0, attnSum: 0, attnWeeks: 0,
  };
  const options = SECONDARY_ROLES[spec.role].filter((r) => roleScore(skills, r) <= ceiling);
  if (options.length && rng.chance(0.55)) person.secondary = [rng.pick(options)];
  return person;
}

export function drawPeak(rng: Rng): number {
  const band = rng.weighted(PEAK_BANDS, (b) => b[2]);
  return rng.int(band[0], band[1]);
}

/** Youth intake: ceiling first, then a gap determined by maturation timing. */
export function makeProspect(seed: number, id: string, role: Role, years: number, day: number, taken: Set<string>, key?: string, nat?: string, names?: PersonSpec['names']): Person {
  const rng = new Rng(seed, 'prospect', key ?? id);
  const ceiling = drawPeak(rng);
  const curve = rng.weighted(['early', 'standard', 'late'] as const, (c) => (c === 'standard' ? 60 : 20));
  const [lo, hi] = curve === 'early' ? [5, 13] : curve === 'standard' ? [10, 22] : [16, 28];
  const gap = rng.uniform(lo, hi) + 3 * Math.max(0, 18 - years);
  return makePerson(seed, { id, role, age: years, target: Math.max(20, ceiling - gap), ceiling, day, curve, key, nat, names }, taken);
}

export const wageFor = (rating: number): number =>
  Math.round((2200 * 1.08 ** (rating - 64)) / 50) * 50 * POUND;

const SENIOR_ROLES: Role[] = ['GK', 'GK', 'CB', 'CB', 'CB', 'CB', 'FB', 'FB', 'FB', 'FB',
  'DM', 'DM', 'CM', 'CM', 'CM', 'AM', 'AM', 'W', 'W', 'W', 'ST', 'ST'];
const ACADEMY_ROLES: Role[] = ['GK', 'CB', 'CB', 'FB', 'DM', 'CM', 'CM', 'AM', 'W', 'ST', 'ST'];
export const INTAKE_ROLES: Role[] = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'];

/** Where a player made for a club abroad comes from, and the league they belong to. */
interface Abroad { league: string; spec: (id: string) => { nat: string; names: PersonSpec['names'] } }

/** A club with its opening senior squad and academy. */
function openClub(seed: number, c: (typeof CLUB_SEEDS)[number], clubs: Record<string, Club>, people: Record<string, Person>, taken: Set<string>, nextId: () => string, abroad?: Abroad): void {
  const rng = new Rng(seed, 'club', c.id);
  const local = 20 + (c.capacity - 10000) / 400;
  const reach = { home: Math.round(local + 20), neutral: Math.round(local), foreign: Math.round(local / 2) };
  clubs[c.id] = {
    ...c,
    riskWeight: c.policy === 'veteran' || c.policy === 'academy' ? 0.003 : 0.001,
    minStanding: c.policy === 'veteran' ? 45 : 0,
    coaching: rng.int(60, 80),
    cash: MONEY.openingCash, board: MONEY.boardCeiling, sponsor: 1, priorSurplus: 0, seasonNet: 0,
    reach: { ...reach }, establishedReach: { ...reach }, reachGain: { home: 0, neutral: 0, foreign: 0 },
    formation: '4-3-3', approach: 'balanced', captainId: null,
  };
  // 30/45/25 age mix across 22 players, shuffled so it does not follow positions.
  const ages = rng.shuffle([...Array<number>(22)].map((_, i) => (i < 7 ? rng.int(19, 23) : i < 17 ? rng.int(24, 29) : rng.int(30, 35))));
  const offsets = SENIOR_ROLES.map(() => rng.uniform(-6, 6));
  const shift = offsets.reduce((a, b) => a + b, 0) / offsets.length;
  SENIOR_ROLES.forEach((role, i) => {
    const target = c.strength + offsets[i] - shift;
    const years = ages[i];
    const headroom = years <= 23 ? rng.uniform(2, 12) : years <= 29 ? rng.uniform(0, 5) : rng.uniform(0, 2);
    const id = nextId();
    const p = makePerson(seed, { id, role, age: years, target, ceiling: Math.min(99, Math.ceil(target + headroom)), day: 0, ...abroad?.spec(id) }, taken);
    p.clubId = c.id;
    p.squad = 'senior';
    if (abroad) p.league = abroad.league;
    p.contract = { wage: wageFor(ovr(p)), until: rng.int(0, 3) };
    p.reach = { home: 25, neutral: 12, foreign: 6 };
    p.debut[c.id] = -1; // already had a career here: never invent a debut later
    people[p.id] = p;
  });
  ACADEMY_ROLES.forEach((role) => {
    const id = nextId(), years = rng.int(16, 18), from = abroad?.spec(id);
    const p = makeProspect(seed, id, role, years, 0, taken, undefined, from?.nat, from?.names);
    p.clubId = c.id;
    p.squad = 'academy';
    if (abroad) p.league = abroad.league;
    p.discoveredBy = c.id;
    people[p.id] = p;
  });
  // Affordable initialisation: scale opening wages under the cap rather than cut them later.
  const squad = Object.values(people).filter((p) => p.clubId === c.id && p.squad === 'senior');
  const bill = squad.reduce((s, p) => s + p.contract!.wage, 0);
  const limit = Math.min(MONEY.wageCap * 0.9, 68_000 * POUND);
  if (bill > limit) for (const p of squad) p.contract!.wage = Math.floor((p.contract!.wage * limit) / bill / 5000) * 5000;
  clubs[c.id].captainId = [...squad].sort((a, b) => a.born - b.born || a.id.localeCompare(b.id))[0].id;
}

export function newGame(seed: number, userClub = 'westbridge'): GameState {
  const taken = new Set<string>();
  const clubs: Record<string, Club> = {};
  const people: Record<string, Person> = {};
  let serial = 0;
  const nextId = () => `p${++serial}`;
  for (const c of CLUB_SEEDS) openClub(seed, c, clubs, people, taken, nextId);
  const state: GameState = {
    schema: SCHEMA, rules: RULES_VERSION, seed, rev: 0, season: 0, day: 0, userClub,
    fixtureClubs: CLUB_SEEDS.map((c) => c.id), clubs, people, scouts: SCOUTS,
    dossiers: {}, assignments: [], fixtures: [], lots: {}, lineup: [],
    delegation: { lineup: true, interviews: false, contracts: true, training: true, squad: true },
    txns: [], ledgerCarry: {}, bids: [], transfers: [], promises: [], stories: [], cooldowns: {},
    awards: [], milestones: [], nominations: [], inductions: [], history: [], done: {}, inbox: [],
    emergencies: [], serial,
  };
  fillPool(state, 0, taken, () => `p${++state.serial}`);
  return state;
}

export function takenNames(s: GameState): Set<string> {
  return new Set(Object.values(s.people).map((p) => `${p.first} ${p.last}`));
}

/**
 * Fill each region's vacancies in the shared pool. Scouts discover people; they never create them.
 * A player's make-up depends only on season, intake, region and slot, so nothing a manager does
 * elsewhere can reroll them. Nobody is removed to make room.
 */
export function fillPool(s: GameState, intake: 0 | 1, taken: Set<string>, nextId?: () => string): void {
  REGIONS.forEach((region, r) => {
    const want = r === 0 ? POOL.home : POOL.away;
    const have = Object.values(s.people).filter((p) => p.squad === 'pool' && marketOf(p) === DOMESTIC && NAMES[p.nat].region === region).length;
    for (let slot = 0; slot < want - have; slot++) {
      const key = `${s.season}.${intake}.${r}.${slot}`;
      const rng = new Rng(s.seed, 'pool', key);
      const role = INTAKE_ROLES[(s.season + intake + r + slot) % INTAKE_ROLES.length];
      const nat = rng.weighted(Object.keys(NAMES).filter((n) => NAMES[n].region === region), (n) => NAT_WEIGHT[n]);
      // A new world starts with enough academy-age players abroad to be worth the trip.
      const oldest = s.day === 0 && r > 0 && slot < POOL.youngAway ? 18 : 19;
      const p = makeProspect(s.seed, nextId?.() ?? `y${key}`, role, rng.int(16, oldest), s.day, taken, `pool.${key}`, nat);
      p.cost = rng.pick(MONEY.trialFees);
      s.people[p.id] = p;
    }
  });
}

export function lineCounts(people: Person[]): Record<Line, number> {
  const out: Record<Line, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of people) out[ROLE_LINE[p.role]]++;
  return out;
}
export const coverageGaps = (people: Person[]): Line[] => {
  const c = lineCounts(people);
  return (Object.keys(COVERAGE) as Line[]).filter((l) => c[l] < COVERAGE[l]);
};

const IBERIAN_NATS: IberianNat[] = ['Spain', 'Portugal'];
/** A nationality and its name list for someone made abroad: mostly the club's own country. */
export function iberian(seed: number, key: string, home?: IberianNat): { nat: IberianNat; names: PersonSpec['names'] } {
  const nat = new Rng(seed, 'iberia-nat', key).weighted(IBERIAN_NATS, (n) => (!home ? 1 : n === home ? 85 : 15));
  return { nat, names: IBERIAN_NAMES[nat] };
}

/** The extra spec for anyone made for this club: nothing in the manager's own league. */
export function fromClub(s: GameState, clubId: string, key: string): { nat: IberianNat; names: PersonSpec['names'] } | undefined {
  if (leagueOf(s, clubId) === DOMESTIC) return undefined;
  return iberian(s.seed, key, IBERIA_CLUBS.find((c) => c.id === clubId)!.nat);
}

/** Append the second league's clubs, squads and academies to a new world. */
export function openIberia(s: GameState, taken: Set<string>): void {
  const nextId = () => `p${++s.serial}`;
  s.leagues = [{ ...IBERIA, clubIds: IBERIA_CLUBS.map((c) => c.id), history: [] }];
  for (const { nat, ...c } of IBERIA_CLUBS) {
    openClub(s.seed, c, s.clubs, s.people, taken, nextId, { league: IBERIA.id, spec: (id) => iberian(s.seed, id, nat) });
  }
}

const LOCAL_POOL = 12;
/** A league abroad has its own young trialists, out of sight of the manager's searches. */
export function fillLocalPool(s: GameState, league: string, intake: 0 | 1, taken: Set<string>): void {
  const have = Object.values(s.people).filter((p) => p.squad === 'pool' && marketOf(p) === league).length;
  for (let slot = 0; slot < LOCAL_POOL - have; slot++) {
    const key = [s.season, intake, ...keyTail(league), slot].join('.');
    const rng = new Rng(s.seed, 'pool', key);
    const role = INTAKE_ROLES[(s.season + intake + slot) % INTAKE_ROLES.length];
    const { nat, names } = iberian(s.seed, `pool.${key}`);
    const p = makeProspect(s.seed, `y${key}`, role, rng.int(16, 19), s.day, taken, `pool.${key}`, nat, names);
    p.cost = rng.pick(MONEY.trialFees);
    p.league = league;
    s.people[p.id] = p;
  }
}
