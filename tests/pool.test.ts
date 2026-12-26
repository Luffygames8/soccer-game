import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { LOCAL_CONTACT, localTip } from '../src/sim/scout';
import { NAMES, REGIONS } from '../src/sim/data';
import { nextFixture } from '../src/sim/season';
import { NewerSaveError, parseSave, serialize } from '../src/sim/save';
import { POOL, ROLE_LINE } from '../src/sim/rules';
import { age, ovr } from '../src/sim/ratings';
import { members } from '../src/sim/squad';
import { payroll } from '../src/sim/money';
import { coverageGaps, makeProspect } from '../src/sim/generate';
import type { GameState, Person } from '../src/sim/types';

const pool = (s: GameState, region: string) => Object.values(s.people).filter((p) => p.squad === 'pool' && NAMES[p.nat].region === region);
const make = (p: Person) => JSON.stringify([p.nat, p.role, p.born, p.ceiling, p.skills, p.cost]);
const added = (s: GameState, prefix: string) => Object.values(s.people).filter((p) => p.id.startsWith(prefix));
const finish = (s: GameState) => { while (nextFixture(s)) s = playMatch(s); return fullSeasonEnd(s); };
/** Seed 1 up to just after the mid-season intake. */
const midSeason = (s: GameState) => { while (s.day < POOL.midSeasonDay) s = playMatch(s); return s; };

test('a new world fills every region, with academy-age players abroad', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = createCareer(seed);
    for (const region of REGIONS) {
      const there = pool(s, region);
      expect(there).toHaveLength(region === 'Home counties' ? POOL.home : POOL.away);
      if (region !== 'Home counties') expect(there.filter((p) => age(p, 0) <= 18).length).toBeGreaterThanOrEqual(POOL.youngAway);
    }
    const names = Object.values(s.people).map((p) => `${p.first} ${p.last}`);
    expect(new Set(names).size).toBe(names.length);
  }
});

test('two intakes a season fill gaps and remove nobody', () => {
  const s = createCareer(1);
  const gone = pool(s, 'Iberia').slice(0, 3);
  for (const p of gone) p.squad = 'free';
  const extra = pool(s, 'Nordics')[0];
  extra.nat = 'England';
  const mid = midSeason(s);
  expect(pool(mid, 'Iberia')).toHaveLength(POOL.away);
  expect(added(mid, 'y0.1.').filter((p) => NAMES[p.nat].region === 'Iberia')).toHaveLength(3);
  expect(mid.people[extra.id].squad).not.toBe('departed');
  expect(serialize(parseSave(serialize(mid)))).toBe(serialize(mid));
  const late = midSeason(createCareer(1));
  for (const p of pool(late, 'Iberia')) p.squad = 'free';
  const next = finish(late);
  // Clubs may sign from the pool straight afterwards, so count what arrived rather than what is left.
  expect(added(next, 'y1.0.').length).toBeGreaterThan(0);
});

test('scouting elsewhere cannot reroll an intake', () => {
  const thinned = () => { const s = createCareer(1); for (const p of pool(s, 'East Asia')) p.squad = 'free'; return s; };
  const quiet = midSeason(thinned());
  let busy = thinned();
  for (let i = 0; i < 3; i++) busy = playMatch(must(busy, { type: 'scout', scoutId: busy.scouts[0].id, personId: null, region: 'Iberia' }));
  busy = midSeason(busy);
  const east = (s: GameState) => added(s, 'y0.1.3.').map((p) => [p.id, make(p)]);
  expect(east(quiet)).toHaveLength(POOL.away);
  expect(east(busy)).toEqual(east(quiet));
  // Free places can differ between the two careers; a player in the same place may not.
  const academy = (s: GameState) => new Map(added(s, 'i1.').map((p) => [p.id, make(p)]));
  const [a, b] = [academy(finish(busy)), academy(finish(quiet))];
  const both = [...a.keys()].filter((id) => b.has(id));
  expect(both.length).toBeGreaterThan(20);
  for (const id of both) expect(a.get(id)).toBe(b.get(id));
});

test('an existing career keeps its people and takes the wider pool at its next season', () => {
  let s: GameState = { ...createCareer(1), rules: 3 };
  for (const p of pool(s, 'Iberia')) p.squad = 'free';
  const before = new Set(Object.keys(s.people));
  s = midSeason(s);
  expect(pool(s, 'Iberia')).toHaveLength(0);
  const next = finish(s);
  expect(next.rules).toBe(4);
  expect(added(next, 'y1.0.1.')).toHaveLength(POOL.away);
  for (const id of before) expect(next.people[id]).toBeDefined();
});

test('computer clubs short of money keep only who they must and cover cheaply', () => {
  let s = createCareer(1);
  while (nextFixture(s)) s = playMatch(s);
  const clubs = s.fixtureClubs.filter((c) => c !== s.userClub);
  for (const c of clubs) for (const p of members(s, c, 'senior')) p.contract!.until = s.season;
  const was = new Set(clubs.flatMap((c) => members(s, c, 'senior').map((p) => p.id)));
  const run = (cash: number) => {
    const copy = structuredClone(s);
    for (const c of clubs) copy.clubs[c].cash = cash;
    const next = fullSeasonEnd(copy);
    const squads = clubs.map((c) => members(next, c, 'senior'));
    return { squads, wages: clubs.reduce((t, c) => t + payroll(next, c), 0), kept: squads.flat().filter((p) => was.has(p.id)).length };
  };
  const rich = run(2_000_000_000), poor = run(30_000_000);
  expect(poor.wages).toBeLessThan(rich.wages);
  expect(poor.kept).toBeLessThan(rich.kept);
  for (const squad of poor.squads) expect(coverageGaps(squad)).toEqual([]);
});

test('a stretched club keeps its best in each line, and the manager is left alone', () => {
  let s = createCareer(1);
  while (nextFixture(s)) s = playMatch(s);
  for (const p of Object.values(s.people)) if (p.squad === 'senior') p.contract!.until = s.season;
  for (const c of s.fixtureClubs) s.clubs[c].cash = 30_000_000;
  const next = fullSeasonEnd(structuredClone(s));
  for (const c of s.fixtureClubs.filter((c) => c !== s.userClub)) {
    const expiring = members(s, c, 'senior').map((p) => next.people[p.id]).filter((p) => p.squad !== 'retired');
    for (const line of ['GK', 'DEF', 'MID', 'FWD'] as const) {
      const here = expiring.filter((p) => ROLE_LINE[p.role] === line);
      // Released means let go at rollover, even if cover later brought the player back.
      const released = new Set(next.transfers.filter((t) => t.from === c && !t.to).map((t) => t.personId));
      const kept = here.filter((p) => !released.has(p.id)).map((p) => ovr(p));
      const gone = here.filter((p) => released.has(p.id)).map((p) => ovr(p));
      if (kept.length && gone.length) expect(Math.min(...kept)).toBeGreaterThanOrEqual(Math.max(...gone));
    }
  }
  const rich = structuredClone(s);
  rich.clubs[rich.userClub].cash = 2_000_000_000;
  const mine = (x: GameState) => members(x, x.userClub, 'senior').filter((p) => s.people[p.id]?.clubId === s.userClub).map((p) => p.id);
  expect(mine(next)).toEqual(mine(fullSeasonEnd(rich)));
});

test('a name already taken changes only the name', () => {
  const taken = new Set<string>();
  const a = makeProspect(1, 'x1', 'CM', 17, 0, taken, 'k');
  const b = makeProspect(1, 'x1', 'CM', 17, 0, taken, 'k');
  expect(`${b.first} ${b.last}`).not.toBe(`${a.first} ${a.last}`);
  expect({ ...b, first: '', last: '' }).toEqual({ ...a, first: '', last: '' });
});

test('a save with newer match rules is called newer, not damaged', () => {
  const s = createCareer(1);
  expect(() => parseSave(JSON.stringify({ ...s, rules: s.rules + 1 }))).toThrow(NewerSaveError);
});

const withDesk = (seed = 1) => must(createCareer(seed), { type: 'project', kind: 'desk', region: 'Iberia' });
const tips = (s: GameState) => Object.values(s.dossiers).filter((d) => d.observations[0]?.scout === LOCAL_CONTACT);

test('a desk hears of one local player at each intake, and nothing is spent or sent', () => {
  let s = midSeason(withDesk());
  expect(tips(s)).toHaveLength(1);
  const [d] = tips(s), p = s.people[d.personId];
  expect([NAMES[p.nat].region, d.observations.length, p.discoveredBy]).toEqual(['Iberia', 1, s.userClub]);
  expect(p.poolDeadline! - d.observations[0].day).toBeGreaterThanOrEqual(20);
  expect(p.poolDeadline! - d.observations[0].day).toBeLessThanOrEqual(45);
  expect([s.assignments, s.finds ?? [], s.txns.filter((t) => t.kind === 'scouting')]).toEqual([[], [], []]);
  expect(s.inbox.some((m) => m.title === `Local tip: ${p.first} ${p.last}`)).toBe(true);
  s = parseSave(serialize(s));
  localTip(s, 1);
  expect(tips(s)).toHaveLength(1);
  expect(tips(finish(s))).toHaveLength(2);
});

test('the tip is chosen without reading ability, and needs a desk and a lead', () => {
  const a = midSeason(withDesk());
  const changed = withDesk();
  for (const p of Object.values(changed.people)) if (p.squad === 'pool') { p.ceiling = 99; p.skills = p.skills.map(() => 90); }
  expect(tips(midSeason(changed)).map((d) => d.personId)).toEqual(tips(a).map((d) => d.personId));
  expect(tips(midSeason(createCareer(1)))).toHaveLength(0);
  const none = withDesk();
  for (const p of pool(none, 'Iberia')) p.nat = 'England';
  localTip(none, 1);
  expect(tips(none)).toHaveLength(0);
});

test('a tip does not end the wait for a report, and old-rules careers get none', () => {
  let s = withDesk();
  while (s.day < 165) s = playMatch(s);
  s = must(settle(s), { type: 'scout', scoutId: s.scouts[0].id, personId: pool(s, 'Nordics')[0].id, region: null });
  const due = s.assignments[0].due;
  s = must(settle(s), { type: 'advance' });
  expect([tips(s).length, s.day]).toEqual([1, due]);
  const old = { ...withDesk(), rules: 3 };
  expect(tips(midSeason(old))).toHaveLength(0);
});
