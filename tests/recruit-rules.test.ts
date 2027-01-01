// Rules 11 recruitment: what a computer club can know, when it acts, and what its saved plans look like.
// Seed 1 unless a test says otherwise. Computer clubs are every club except the manager's.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, must, playMatch, playSeason } from './helpers';
import { judge } from '../src/sim/evidence';
import { needs, publicInterest, recruitDates, shortlist } from '../src/sim/recruit';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { emptyLine, SCHEMA } from '../src/sim/generate';
import { allClubs, sameMarket } from '../src/sim/leagues';
import { age } from '../src/sim/ratings';
import { advanceTo, nextFixture } from '../src/sim/season';
import { RECRUIT, SENIOR_MAX, SENIOR_MIN, WINDOWS, YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const computers = (s: GameState): string[] => allClubs(s).filter((c) => c !== s.userClub);
/**
 * On the way to `day`, play each of the manager's fixtures on its day. A save is only valid once the rounds before
 * it have results, so a window is reached this way, as it is in play. `advanceTo` returns nothing: it works in place.
 */
function runTo(s0: GameState, day: number): GameState {
  let s = s0;
  for (let guard = 0; guard < 40; guard++) {
    const next = nextFixture(s);
    if (!next || next.day > day) break;
    advanceTo(s, next.day);
    s = playMatch(s);
  }
  advanceTo(s, day);
  return s;
}
const afterRounds = (seed: number, rounds: number): GameState => {
  let s = createCareer(seed);
  for (let i = 0; i < rounds; i++) s = playMatch(s);
  return s;
};

/** Every player not at `keep` gets different hidden figures. Season lines, clubs and contracts are left alone. */
function scramble(s: GameState, keep: string): GameState {
  const c = structuredClone(s);
  for (const p of Object.values(c.people)) {
    if (p.clubId === keep) continue;
    p.ceiling = p.ceiling >= 60 ? 35 : 85;
    p.curve = p.curve === 'early' ? 'late' : p.curve === 'late' ? 'standard' : 'early';
    p.traits = Object.fromEntries(Object.entries(p.traits).map(([k, v]) => [k, (v + 50) % 100])) as unknown as Person['traits'];
    p.spell = p.spell ? { ...p.spell, k: p.spell.k === 1 ? -1 : 1 } : { k: -1, season: c.season, half: 0, start: c.day };
    p.trust = (p.trust + 37) % 101;
    p.skills = p.skills.map((x) => (x + 37) % 100);
  }
  return c;
}

test('1. hidden information: outsiders\' ceilings, curves, traits, spells, trust and skills leave a computer club\'s judgement, needs and shortlist unchanged', () => {
  const s0 = afterRounds(1, 3);
  let compared = 0;
  for (const club of computers(s0)) {
    const s1 = scramble(s0, club);
    // The scramble must really have moved every outsider's hidden figures, or the comparison proves nothing.
    for (const p of Object.values(s0.people).filter((x) => x.clubId !== club)) {
      expect(s1.people[p.id].ceiling, `${club} ceiling ${p.id}`).not.toBe(p.ceiling);
      expect(s1.people[p.id].trust, `${club} trust ${p.id}`).not.toBe(p.trust);
    }
    expect(needs(s1, club), `needs at ${club}`).toEqual(needs(s0, club));
    for (const p of Object.values(s0.people).filter((x) => x.clubId !== club)) {
      expect(judge(s1, club, s1.people[p.id]), `judge ${club} on ${p.id}`).toEqual(judge(s0, club, p));
    }
    for (const need of needs(s0, club)) {
      const view = (s: GameState) => shortlist(s, club, need, new Set()).map((t) => ({ id: t.person.id, score: t.score, judgement: t.judgement }));
      const before = view(s0);
      expect(view(s1), `shortlist ${club} ${need.role} ${need.reason}`).toEqual(before);
      compared += before.length;
    }
  }
  // Non-vacuous: the shortlists compared actually contain players.
  expect(compared).toBeGreaterThan(0);
});

/** One season as the rivals live it: their plans and every transfer that does not involve the manager's club. */
function rivalsSeason(s: GameState) {
  const played = playSeason(s);
  const interest = structuredClone(played.interest ?? []);
  const next = fullSeasonEnd(played);
  const rest = next.transfers.filter((t) => t.from !== next.userClub && t.to !== next.userClub);
  return { interest, rest };
}

test('2. the manager\'s shortlist and scouting do not change rival recruitment or transfers', () => {
  const plain = createCareer(1);
  let managed = createCareer(1);
  const top = Object.values(managed.people)
    .filter((p) => p.squad === 'pool' && sameMarket(managed, managed.userClub, p))
    .sort((a, b) => b.skills.reduce((t, x) => t + x, 0) - a.skills.reduce((t, x) => t + x, 0) || a.id.localeCompare(b.id))
    .slice(0, 6);
  expect(top.length).toBe(6);
  for (const p of top) managed = must(managed, { type: 'shortlist', personId: p.id });
  // Each scout takes one player: a scout already out on an assignment cannot take another.
  top.slice(0, 2).forEach((p, i) => { managed = must(managed, { type: 'scout', scoutId: managed.scouts[i].id, personId: p.id, region: null }); });
  expect(managed.dossiers[top[0].id].shortlisted).toBe(true);

  const a = rivalsSeason(plain);
  const b = rivalsSeason(managed);
  expect(a.interest.length, 'rival plans in the season').toBeGreaterThan(0);
  expect(b.interest).toEqual(a.interest);
  expect(b.rest).toEqual(a.rest);
}, 300_000);

/** A computer club's player re-aged and given a season line of `minutes`, judged by another computer club. */
function spreadOf(s: GameState, observer: string, target: string, years: number, minutes: number): number {
  const c = structuredClone(s);
  const q = c.people[target];
  q.born = c.day - years * YEAR;
  expect(age(q, c.day)).toBe(years);
  const line = emptyLine(c.season, q.clubId!);
  const apps = minutes ? Math.max(1, Math.round(minutes / 90)) : 0;
  line.apps = apps; line.starts = apps; line.minutes = minutes; line.ratingSum = apps * 6.8;
  q.seasons = apps ? [line] : [];
  return judge(c, observer, q).spread;
}

test('3. judge().spread shrinks as senior minutes rise', () => {
  const s = afterRounds(1, 0);
  const observer = computers(s)[0];
  const target = members(s, computers(s)[1], 'senior')[0].id;
  const minutes = [0, 90, 450, 900, 1800, 3600];
  const spreads = minutes.map((m) => spreadOf(s, observer, target, 24, m));
  for (let i = 1; i < spreads.length; i++) expect(spreads[i], `minutes ${minutes[i]}`).toBeLessThan(spreads[i - 1]);
});

test('3. judge().spread is wider at 21 or under than over, at every level of minutes', () => {
  const s = afterRounds(1, 0);
  const observer = computers(s)[0];
  const target = members(s, computers(s)[1], 'senior')[0].id;
  for (const m of [0, 450, 1800]) {
    for (const young of [18, 20, 21]) for (const old of [22, 25, 30]) {
      expect(spreadOf(s, observer, target, young, m), `${m} minutes, ${young} against ${old}`).toBeGreaterThan(spreadOf(s, observer, target, old, m));
    }
  }
});

test.each([0, 1] as const)('4. window %i: saving and reloading on each recruit day gives the same result as continuing', (w) => {
  const [open, last] = WINDOWS[w];
  const base = runTo(createCareer(1), open);
  const days = [...new Set(computers(base).flatMap((c) => recruitDates(base, c, w)))].sort((x, y) => x - y);
  expect(days.length).toBeGreaterThan(0);
  const continued = runTo(parseSave(serialize(base)), last + 1);
  expect((continued.interest ?? []).filter((x) => x.window === w).length, 'window has rival plans').toBeGreaterThan(0);
  const reference = serialize(continued);
  for (const d of days) {
    const paused = parseSave(serialize(runTo(parseSave(serialize(base)), d)));
    expect(serialize(runTo(paused, last + 1)), `reload on day ${d}`).toBe(reference);
  }
}, 300_000);

test('5. publicInterest never names a player for a club still looking or for a failed talk, and carries no walk reasons or tried lists', () => {
  const s = runTo(createCareer(1), WINDOWS[1][1] + 1);
  const rows = publicInterest(s);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.some((x) => x.status === 'no agreement'), 'a failed talk is in view').toBe(true);
  expect(rows.some((x) => x.status === 'looking'), 'a club still looking is in view').toBe(true);
  for (const x of rows) {
    expect(Object.keys(x).sort(), x.id).toEqual(['clubId', 'day', 'id', 'personId', 'reason', 'role', 'status']);
    if (x.status === 'looking' || x.status === 'no agreement') expect(x.personId, x.id).toBeNull();
  }
  // Failed talks really do hold a player, a walk reason and a tried list privately, so the public view is hiding them.
  const hidden = (s.interest ?? []).filter((x) => x.status === 'walked');
  expect(hidden.length).toBeGreaterThan(0);
  expect(hidden.every((x) => typeof x.walk === 'string' && Array.isArray(x.tried))).toBe(true);
  expect(JSON.stringify(rows)).not.toMatch(/"walk"|"tried"/);
});

type Raw = { userClub: string; interest: Record<string, unknown>[] };

test('6. saves: malformed rival plans are refused by parseSave', () => {
  const base = runTo(createCareer(1), WINDOWS[0][1] + 1);
  expect(() => parseSave(serialize(base))).not.toThrow();
  const fresh = () => JSON.parse(serialize(base)) as Raw;
  const cases: [string, (r: Raw) => void][] = [
    ['unknown club', (r) => { r.interest[0].clubId = 'no-such-club'; }],
    ['the manager\'s club', (r) => { r.interest[0].clubId = r.userClub; }],
    ['bad status', (r) => { r.interest[0].status = 'bogus'; }],
    ['walk on a signed row', (r) => {
      const walked = r.interest.find((x) => x.status === 'walked');
      expect(walked, 'a walked plan to corrupt').toBeDefined();
      walked!.status = 'signed';
    }],
    ['wrong id', (r) => { r.interest[0].id = 'wrong:id'; }],
    ['duplicate id', (r) => { r.interest.push({ ...r.interest[0] }); }],
  ];
  for (const [label, corrupt] of cases) {
    const raw = fresh();
    corrupt(raw);
    expect(() => parseSave(JSON.stringify(raw)), label).toThrow(SaveError);
    expect(() => parseSave(JSON.stringify(raw)), label).toThrow(/Save is damaged/);
  }
});

test('6. a schema-15 save loads and round-trips', () => {
  const text = gunzipSync(readFileSync(new URL('./fixtures/schema15-rules10-save.json.gz', import.meta.url))).toString();
  const s = parseSave(text);
  expect(s.schema).toBe(SCHEMA);
  expect(s.rules).toBe(10);
  expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));
});

test('7. over three seasons on seeds 1-3: computer squads stay 18 to 26, no club files more than three plans and one backup a window, and academy and veteran clubs sign differently', () => {
  const hires: { policy: string; age: number; seed: number }[] = [];
  for (const seed of [1, 2, 3]) {
    let s = createCareer(seed);
    for (let season = 0; season < 3; season++) {
      const before = s.transfers.length;
      s = playSeason(s);
      const perWindow = new Map<string, number>(), backups: string[] = [];
      for (const x of s.interest ?? []) {
        expect(x.clubId).not.toBe(s.userClub);
        if (x.reason === 'depth') { backups.push(`${season}:${x.window}:${x.clubId}`); continue; }
        const key = `${x.clubId}:${x.window}`;
        perWindow.set(key, (perWindow.get(key) ?? 0) + 1);
      }
      expect(perWindow.size, `seed ${seed} season ${season} has plans`).toBeGreaterThan(0);
      for (const [key, n] of perWindow) expect(n, `seed ${seed} ${key}`).toBeLessThanOrEqual(RECRUIT.needs);
      expect(new Set(backups).size, `seed ${seed}: one backup a window`).toBe(backups.length);
      s = fullSeasonEnd(s);
      expect(s.season).toBe(season + 1);
      for (const c of computers(s)) {
        const n = members(s, c, 'senior').length;
        expect(n, `seed ${seed} ${c} at the start of season ${s.season}`).toBeGreaterThanOrEqual(SENIOR_MIN);
        expect(n, `seed ${seed} ${c} at the start of season ${s.season}`).toBeLessThanOrEqual(SENIOR_MAX);
      }
      for (const t of s.transfers.slice(before)) {
        if (!t.to || !computers(s).includes(t.to)) continue;
        hires.push({ policy: s.clubs[t.to].policy, age: age(s.people[t.personId], t.day), seed });
      }
    }
  }
  const mean = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
  const academy = hires.filter((h) => h.policy === 'academy').map((h) => h.age);
  const veteran = hires.filter((h) => h.policy === 'veteran').map((h) => h.age);
  expect(academy.length, 'academy clubs signed players').toBeGreaterThan(0);
  expect(veteran.length, 'veteran clubs signed players').toBeGreaterThan(0);
  expect(mean(veteran)).not.toBe(mean(academy));
  expect(mean(veteran)).toBeGreaterThan(mean(academy));
}, 900_000);

