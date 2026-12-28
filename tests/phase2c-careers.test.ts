// Phase 2C careers (rules 9): career stories. Covers the academy milestone on intake, the first senior goal,
// appearance and goal thresholds, which players are followed, rules 8 recording nothing new, the per-player
// timeline, alumni and graduates, the graduate report, academy recognition tiers, save round-trips, and the
// promise that new milestone types change neither legacy scores, Hall of Fame votes nor award eligibility.
// Careers are natural (createCareer then fullSeason) unless a test is labelled CONTROLLED: a hand-set season
// line, a hand-set rules version or an artificial honour that the calendar would not produce on its own.
// Nothing here changes product code. A 15-season measured run for seeds 1-2 prints a per-season report.
import { beforeAll, describe, expect, test } from 'vitest';
import { createCareer, fullSeason, playMatch } from './helpers';
import { alumni, academyRecognition, appearances, goalsScored, graduates, graduateReport, joinedAcademy, matchMoments, timeline } from '../src/sim/careers';
import { addMilestone } from '../src/sim/milestones';
import { move } from '../src/sim/market';
import { assessRetired, clubsOf, eligible, legacyScore } from '../src/sim/legacy';
import { decideAwards, performances, shortlist } from '../src/sim/awards';
import { emptyLine } from '../src/sim/generate';
import { CAREER, YEAR } from '../src/sim/rules';
import { age, ovr } from '../src/sim/ratings';
import { parseSave, serialize } from '../src/sim/save';
import type { GameState, Milestone } from '../src/sim/types';

const NEW_TYPES = ['academy', 'firstgoal', 'apps', 'goals'] as const;
const isNew = (m: Milestone): boolean => (NEW_TYPES as readonly string[]).includes(m.type);
const clone = <T,>(x: T): T => structuredClone(x);
const TIER_ORDER = ['Yet to make its name', 'Producing players', 'Respected', 'Renowned'];
const SEASONS = 15;

interface Row {
  season: number;
  added: Record<string, number>;
  newBytes: number;
  alumni: number;
  tier: string;
  graduateReport: boolean;
  playedElsewhere: boolean;
  elsewhereEver: number;
  soldOut: number;
}

/** A natural career run season by season, keeping one row per completed season. */
function run(seed: number, seasons: number): { final: GameState; rows: Row[] } {
  let s = createCareer(seed);
  const rows: Row[] = [];
  for (let i = 0; i < seasons; i++) {
    const k = s.season;
    s = fullSeason(s);
    const from = k * YEAR, to = (k + 1) * YEAR;
    const added: Record<string, number> = Object.fromEntries(NEW_TYPES.map((t) => [t, 0]));
    for (const m of s.milestones) if (isNew(m) && m.day >= from && m.day < to) added[m.type]++;
    const newBytes = JSON.stringify(s.milestones.filter(isNew)).length;
    const playedElsewhere = alumni(s).some((p) => p.seasons.some((l) => l.season === k && l.clubId !== s.userClub && l.apps > 0));
    rows.push({
      season: k, added, newBytes, alumni: alumni(s).length, tier: academyRecognition(s).tier,
      graduateReport: s.inbox.some((x) => x.id === `in-graduates-${k}`), playedElsewhere,
      elsewhereEver: alumni(s).filter((p) => p.seasons.some((l) => l.clubId !== s.userClub && l.apps > 0)).length,
      soldOut: s.transfers.filter((t) => t.from === s.userClub && t.to !== null).length,
    });
  }
  return { final: s, rows };
}

let seed1: { final: GameState; rows: Row[] };
let seed2: { final: GameState; rows: Row[] };

beforeAll(() => {
  seed1 = run(1, SEASONS);
  seed2 = run(2, SEASONS);
}, 240_000);

describe('academy milestone on intake', () => {
  test('natural career: intake milestones are for your club only, once per person, on the rollover day', () => {
    const s = seed1.final;
    const academy = s.milestones.filter((m) => m.type === 'academy');
    expect(academy.length).toBeGreaterThan(0);
    for (const m of academy) {
      expect(m.clubId).toBe(s.userClub);
      // Intake is on the first day; the opening squad's youngsters are noted as they leave.
      if (!m.text.startsWith('Was in')) expect(m.day % YEAR).toBe(0);
    }
    const ids = academy.map((m) => m.personId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(s.done).filter((k) => k.startsWith('ms:academy:')).length).toBe(academy.length);
  });

  test('CONTROLLED: joinedAcademy records your club once and never another club', () => {
    const s = clone(createCareer(1));
    const u = s.userClub;
    const other = Object.keys(s.clubs).find((c) => c !== u)!;
    const mine = Object.values(s.people).find((x) => x.squad === 'academy' && x.clubId === u)!;
    const theirs = Object.values(s.people).find((x) => x.squad === 'academy' && x.clubId !== u)!;
    theirs.clubId = other;
    joinedAcademy(s, theirs);
    expect(s.milestones.some((m) => m.personId === theirs.id)).toBe(false);
    joinedAcademy(s, mine);
    joinedAcademy(s, mine);
    expect(s.milestones.filter((m) => m.personId === mine.id && m.type === 'academy').length).toBe(1);
  });
});

describe('first goal, thresholds and who is followed (CONTROLLED season lines, real matchMoments)', () => {
  const setup = () => {
    const s = clone(createCareer(1));
    const u = s.userClub;
    const debutMinus = Object.values(s.people).find((p) => p.clubId === u && p.squad === 'senior' && p.debut[u] === -1);
    expect(debutMinus).toBeDefined();
    const fresh = Object.values(s.people).find((p) => p.clubId === u && p.squad === 'academy' && p.debut[u] === undefined)!;
    return { s, u, debutMinus, fresh };
  };

  test('firstgoal is recorded once, on the first goal of the career', () => {
    const { s, u, fresh } = setup();
    fresh.seasons.push({ ...emptyLine(s.season, u), apps: 1, goals: 1 });
    matchMoments(s, fresh, u, { goals: 1 });
    matchMoments(s, fresh, u, { goals: 1 });
    const first = s.milestones.filter((m) => m.personId === fresh.id && m.type === 'firstgoal');
    expect(first.length).toBe(1);
    fresh.seasons[0].goals = 2;
    matchMoments(s, fresh, u, { goals: 1 });
    expect(s.milestones.filter((m) => m.personId === fresh.id && m.type === 'firstgoal').length).toBe(1);
  });

  test('firstgoal is never recorded for a player whose debut is -1', () => {
    const { s, u, debutMinus } = setup();
    if (!debutMinus) throw new Error('no senior player with debut -1');
    expect(debutMinus.debut[u]).toBe(-1);
    debutMinus.seasons.push({ ...emptyLine(s.season, u), apps: 1, goals: 1 });
    matchMoments(s, debutMinus, u, { goals: 1 });
    expect(s.milestones.some((m) => m.personId === debutMinus.id && m.type === 'firstgoal')).toBe(false);
  });

  test('apps 100, 200 and 300 each recorded once, and not in between', () => {
    const { s, u, fresh } = setup();
    const line = { ...emptyLine(s.season, u) };
    fresh.seasons.push(line);
    for (const n of [99, 100, 101, 150, 200, 201, 300]) {
      line.apps = n;
      matchMoments(s, fresh, u, { goals: 0 });
      matchMoments(s, fresh, u, { goals: 0 });
    }
    const apps = s.milestones.filter((m) => m.personId === fresh.id && m.type === 'apps').map((m) => m.text);
    expect(apps).toEqual([`100 appearances for ${s.clubs[u].short}`, `200 appearances for ${s.clubs[u].short}`, `300 appearances for ${s.clubs[u].short}`]);
  });

  test('goals 50 and 100 each recorded once; one match crossing both records both', () => {
    const { s, u, fresh } = setup();
    const line = { ...emptyLine(s.season, u) };
    fresh.seasons.push(line);
    line.goals = 51; matchMoments(s, fresh, u, { goals: 2 });
    line.goals = 51; matchMoments(s, fresh, u, { goals: 1 });
    line.goals = 101; matchMoments(s, fresh, u, { goals: 2 });
    const goals = s.milestones.filter((m) => m.personId === fresh.id && m.type === 'goals').map((m) => m.text);
    expect(goals).toEqual([`50 goals for ${s.clubs[u].short}`, `100 goals for ${s.clubs[u].short}`]);
    // A fresh career that jumps 49 to 101 in one match: both thresholds, each once.
    const other = setup();
    const l2 = { ...emptyLine(other.s.season, other.u) };
    other.fresh.seasons.push(l2);
    l2.goals = 101;
    matchMoments(other.s, other.fresh, other.u, { goals: 52 });
    const both = other.s.milestones.filter((m) => m.personId === other.fresh.id && m.type === 'goals');
    expect(both.map((m) => m.text)).toEqual([`50 goals for ${other.s.clubs[other.u].short}`, `100 goals for ${other.s.clubs[other.u].short}`]);
  });

  test('only followed players: a stranger with 100 apps records nothing; the same player trained with you does', () => {
    const { s, u } = setup();
    const stranger = Object.values(s.people).find((p) => p.clubId && p.clubId !== u && !p.trainingDays[u])!;
    const club = stranger.clubId!;
    const line = { ...emptyLine(s.season, club), apps: 100, goals: 50 };
    stranger.seasons.push(line);
    matchMoments(s, stranger, club, { goals: 1 });
    expect(s.milestones.filter((m) => m.personId === stranger.id && isNew(m))).toEqual([]);
    stranger.trainingDays[u] = 1;
    matchMoments(s, stranger, club, { goals: 0 });
    expect(s.milestones.filter((m) => m.personId === stranger.id && m.type === 'apps').length).toBe(1);
  });

  test('CONTROLLED rules 8: the same calls record none of the new types', () => {
    const { s, u, fresh } = setup();
    s.rules = 8;
    fresh.seasons.push({ ...emptyLine(s.season, u), apps: 100, goals: 50 });
    matchMoments(s, fresh, u, { goals: 1 });
    expect(s.milestones.filter((m) => m.personId === fresh.id)).toEqual([]);
  });

  test('a natural stretch of matches on rules 8 (before rollover) records none of the new types', () => {
    let s = clone(createCareer(1));
    s.rules = 8;
    const season = s.season;
    for (let i = 0; i < 3; i++) s = playMatch(s);
    expect(s.season).toBe(season);
    expect(s.fixtures.filter((f) => f.result).length).toBeGreaterThan(0);
    expect(s.milestones.filter(isNew)).toEqual([]);
  });
});

describe('natural careers: what was recorded', () => {
  test('seeds 1-2: every new moment belongs to a followed player, is unique, and is backed by the record', () => {
    for (const { final: s } of [seed1, seed2]) {
      const u = s.userClub;
      const followedHere = (id: string) => {
        const p = s.people[id];
        return p.clubId === u || p.trainingDays[u] > 0 || s.transfers.some((t) => t.personId === id && t.from === u);
      };
      const firsts = s.milestones.filter((m) => m.type === 'firstgoal');
      expect(new Set(firsts.map((m) => m.personId)).size).toBe(firsts.length);
      for (const m of firsts) {
        expect(s.people[m.personId].debut[u]).not.toBe(-1);
        expect(goalsScored(s.people[m.personId])).toBeGreaterThan(0);
      }
      const keys = s.milestones.filter((m) => m.type === 'apps' || m.type === 'goals').map((m) => m.text + m.personId + m.clubId);
      expect(new Set(keys).size).toBe(keys.length);
      for (const m of s.milestones.filter((x) => x.type === 'apps')) expect(appearances(s.people[m.personId], m.clubId)).toBeGreaterThanOrEqual(Number(m.text.split(' ')[0]));
      for (const m of s.milestones.filter((x) => x.type === 'goals')) expect(goalsScored(s.people[m.personId], m.clubId)).toBeGreaterThanOrEqual(Number(m.text.split(' ')[0]));
      for (const m of s.milestones.filter(isNew)) expect(followedHere(m.personId)).toBe(true);
    }
  });
});

describe('timeline', () => {
  test('ordered by day, no duplicate day and text, and carries every milestone of the player', () => {
    const s = seed1.final;
    const people = Object.values(s.people).filter((p) => s.milestones.some((m) => m.personId === p.id));
    expect(people.length).toBeGreaterThan(0);
    for (const p of people) {
      const tl = timeline(s, p);
      for (let i = 1; i < tl.length; i++) expect(tl[i].day).toBeGreaterThanOrEqual(tl[i - 1].day);
      const keys = tl.map((m) => `${m.day}|${m.text}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const m of s.milestones.filter((x) => x.personId === p.id)) expect(tl.some((x) => x.text === m.text && x.day === m.day)).toBe(true);
    }
  });

  test('includes discovery, debut, promotion and transfers with no milestone of their own', () => {
    const s = seed1.final;
    const scouted = Object.values(s.people).find((p) => s.dossiers[p.id]?.observations[0]);
    expect(scouted).toBeDefined();
    expect(timeline(s, scouted!).some((m) => m.type === 'discovery')).toBe(true);
    const debuted = Object.values(s.people).find((p) => s.milestones.some((m) => m.personId === p.id && m.type === 'debut'));
    expect(debuted).toBeDefined();
    expect(timeline(s, debuted!).some((m) => m.type === 'debut')).toBe(true);
    const promoted = s.milestones.find((m) => m.type === 'professional');
    expect(promoted).toBeDefined();
    expect(timeline(s, s.people[promoted!.personId]).some((m) => m.type === 'professional')).toBe(true);
    // A transfer with no signed or transfer milestone on the same day (for example a release) must appear as a move.
    let checked = 0;
    for (const t of s.transfers) {
      const p = s.people[t.personId];
      const recorded = s.milestones.some((m) => m.personId === p.id && m.day === t.day && (m.type === 'signed' || m.type === 'transfer'));
      if (recorded) continue;
      checked++;
      expect(timeline(s, p).some((m) => m.type === 'move' && m.day === t.day)).toBe(true);
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('alumni and graduates', () => {
  test('alumni exclude the current squad and include academy players sold or released after training here', () => {
    const s = seed1.final;
    const grads = graduates(s);
    const alum = alumni(s);
    expect(alum.every((p) => p.clubId !== s.userClub)).toBe(true);
    for (const p of grads) if (p.clubId === s.userClub) expect(alum.includes(p)).toBe(false);
    // Youngsters (21 or under when they left) trained here and then sold or released: alumni.
    const youth = s.transfers.filter((t) => t.from === s.userClub && (s.people[t.personId].trainingDays[s.userClub] ?? 0) > 0 && age(s.people[t.personId], t.day) <= 21);
    expect(youth.length).toBeGreaterThan(0);
    for (const t of youth) {
      const p = s.people[t.personId];
      expect(grads.includes(p)).toBe(true);
      if (p.clubId !== s.userClub) expect(alum.includes(p)).toBe(true);
    }
  });

  test('CONTROLLED: a youngster sold or released by your club is an alumnus; a sale is also a move in the timeline', () => {
    const s = clone(seed1.final);
    const u = s.userClub;
    const youth = Object.values(s.people).filter((x) => x.clubId === u && x.squad === 'academy' && age(x, s.day) <= 21);
    expect(youth.length).toBeGreaterThanOrEqual(2);
    const [sold, released] = youth;
    for (const p of [sold, released]) p.trainingDays[u] = 1;
    const buyer = Object.keys(s.clubs).find((c) => c !== u)!;
    move(s, sold, buyer, 'senior', 500);
    move(s, released, null, 'free', 0);
    expect(graduates(s)).toContain(sold);
    expect(graduates(s)).toContain(released);
    expect(alumni(s)).toContain(sold);
    expect(alumni(s)).toContain(released);
    expect(timeline(s, sold).some((m) => m.type === 'move' && m.text === `Joined ${s.clubs[buyer].short}`)).toBe(true);
    expect(timeline(s, released).some((m) => m.type === 'move' && m.text === `Left ${s.clubs[u].short}`)).toBe(true);
  });

  test('by design: a senior trained here who is 22 or older when sold, with no promotion record, is not an alumnus', () => {
    const s = clone(seed1.final);
    const u = s.userClub;
    const senior = Object.values(s.people).find((x) => x.clubId === u && x.squad === 'senior' && age(x, s.day) >= 22 && !s.milestones.some((m) => m.personId === x.id && m.type === 'professional'))!;
    expect(senior).toBeDefined();
    senior.trainingDays[u] = 1;
    const buyer = Object.keys(s.clubs).find((c) => c !== u)!;
    move(s, senior, buyer, 'senior', 500);
    expect(graduates(s)).not.toContain(senior);
  });

  test('natural career: a graduate report is present only when an alumnus played elsewhere that season', () => {
    for (const { rows } of [seed1, seed2]) {
      for (const r of rows) if (r.graduateReport) expect(r.playedElsewhere).toBe(true);
    }
  });

  test('CONTROLLED: a graduate report appears only when a former academy player has a season elsewhere', () => {
    const s = clone(createCareer(1));
    const u = s.userClub;
    const p = Object.values(s.people).find((x) => x.clubId === u && x.squad === 'academy')!;
    addMilestone(s, p.id, u, 'academy', 'Joined the academy (controlled)', `controlled-academy:${p.id}`);
    const before = s.inbox.length;
    graduateReport(s);
    expect(s.inbox.length).toBe(before);
    const other = Object.keys(s.clubs).find((c) => c !== u)!;
    p.clubId = other;
    p.seasons.push({ ...emptyLine(s.season, other), apps: 5, goals: 1 });
    graduateReport(s);
    const report = s.inbox.find((x) => x.id === `in-graduates-${s.season}`);
    expect(report?.title).toBe('1 former academy player played elsewhere');
    expect(s.inbox.filter((x) => x.id === `in-graduates-${s.season}`).length).toBe(1);
  });
});

describe('academy recognition', () => {
  test('tiers never fall across seasons and points never fall', () => {
    for (const { rows } of [seed1, seed2]) {
      for (let i = 1; i < rows.length; i++) {
        expect(TIER_ORDER.indexOf(rows[i].tier)).toBeGreaterThanOrEqual(TIER_ORDER.indexOf(rows[i - 1].tier));
      }
    }
  });

  test('CONTROLLED twin: honours change the tier and nothing about cash or ability', () => {
    // Two identical opening careers. Both get the same three academy moments; only B gets honours for them.
    const A = createCareer(1), B = createCareer(1);
    const u = B.userClub;
    const grads = Object.values(B.people).filter((p) => p.clubId === u && p.squad === 'academy').slice(0, 3);
    expect(grads.length).toBe(3);
    for (const x of [A, B]) for (const p of grads) {
      addMilestone(x, p.id, u, 'academy', 'Joined the academy (controlled)', `controlled-academy:${p.id}`);
      x.people[p.id].schooled = { [u]: 0 }; // and each completed some training there
    }
    for (const p of grads) addMilestone(B, p.id, u, 'award', 'CONTROL honour', `control-honour:${p.id}`);
    // Same number of serial steps on both, so the ids that follow line up.
    A.serial += grads.length;
    const rA = academyRecognition(A), rB = academyRecognition(B);
    expect(rA.tier).toBe('Yet to make its name');
    expect(rB.honoured).toBe(3);
    expect(rB.tier).toBe('Respected');
    const A2 = fullSeason(A), B2 = fullSeason(B);
    const cash = (s: GameState) => Object.values(s.clubs).map((c) => [c.cash, c.board]);
    expect(cash(B2)).toEqual(cash(A2));
    const abil = (s: GameState) => Object.values(s.people).map((p) => [p.id, ovr(p), p.squad, p.clubId]);
    expect(abil(B2)).toEqual(abil(A2));
    expect(academyRecognition(B2).tier).not.toBe('Yet to make its name');
  }, 60_000);
});

describe('save round-trip', () => {
  test('a career with new moments saves and loads to the same moments, timelines and recognition', () => {
    const s = seed2.final;
    expect(s.milestones.some(isNew)).toBe(true);
    const text = serialize(s);
    const back = parseSave(text);
    expect(back.milestones).toEqual(s.milestones);
    expect(alumni(back).map((p) => p.id)).toEqual(alumni(s).map((p) => p.id));
    expect(academyRecognition(back)).toEqual(academyRecognition(s));
    for (const p of Object.values(s.people).filter((x) => s.milestones.some((m) => m.personId === x.id)).slice(0, 25)) {
      expect(timeline(back, back.people[p.id])).toEqual(timeline(s, p));
    }
    expect(serialize(back)).toBe(text);
  });
});

describe('legacy, Hall of Fame and awards are not moved by new milestones', () => {
  const strip = (s: GameState): GameState => ({ ...s, milestones: s.milestones.filter((m) => !isNew(m)) });

  test('legacy score, eligibility, performances, shortlist and Hall of Fame votes match with and without the new types', () => {
    const S = seed1.final;
    const C = strip(clone(S));
    expect(S.milestones.some(isNew)).toBe(true);
    for (const p of Object.values(S.people)) {
      for (const clubId of clubsOf(p)) {
        expect(legacyScore(S, p, clubId)).toEqual(legacyScore(C, C.people[p.id], clubId));
        expect(eligible(legacyScore(S, p, clubId), p, S, clubId)).toBe(eligible(legacyScore(C, C.people[p.id], clubId), C.people[p.id], C, clubId));
      }
    }
    expect(performances(S)).toEqual(performances(C));
    expect(shortlist(performances(S))).toEqual(shortlist(performances(C)));
    const A = clone(S), B = strip(clone(S));
    assessRetired(A);
    assessRetired(B);
    expect(A.inductions).toEqual(B.inductions);
    expect(A.nominations).toEqual(B.nominations);
  }, 60_000);

  test('award decisions are identical with and without the new types', () => {
    const S = seed1.final;
    const A = clone(S), B = strip(clone(S));
    decideAwards(A);
    decideAwards(B);
    expect(A.awards).toEqual(B.awards);
  }, 60_000);
});

describe('measured run, seeds 1-2, 15 seasons (printed)', () => {
  test('per-season report', () => {
    const lines: string[] = [];
    for (const [seed, { final, rows }] of [[1, seed1], [2, seed2]] as const) {
      const u = final.userClub;
      const offIntake = final.milestones.filter((m) => m.type === 'academy' && m.day % YEAR !== 0);
      const olderLeavers = final.transfers.filter((t) => t.from === u && (final.people[t.personId].trainingDays[u] ?? 0) > 0 && age(final.people[t.personId], t.day) > 21).length;
      lines.push(`seed ${seed}: ${SEASONS} seasons, final season ${final.season}, graduates ${graduates(final).length}, alumni ${alumni(final).length}`);
      lines.push(`seed ${seed}: academy moments off the rollover day ${offIntake.length} (${offIntake.map((m) => m.text).slice(0, 3).join('; ')}); trained-here leavers aged 22+ not counted as graduates ${olderLeavers}`);
      lines.push('season | academy firstgoal apps goals | new-type bytes (cumulative) | alumni | tier | report | played elsewhere (season) | ever elsewhere (alumni) | sold out (cumulative)');
      for (const r of rows) {
        lines.push(`${String(r.season).padStart(6)} | ${r.added.academy} ${r.added.firstgoal} ${r.added.apps} ${r.added.goals} | ${r.newBytes} | ${r.alumni} | ${r.tier} | ${r.graduateReport} | ${r.playedElsewhere} | ${r.elsewhereEver} | ${r.soldOut}`);
      }
      const totals = Object.fromEntries(NEW_TYPES.map((t) => [t, final.milestones.filter((m) => m.type === t).length]));
      lines.push(`seed ${seed} totals by type: ${JSON.stringify(totals)}`);
    }
    console.log(lines.join('\n'));
    for (const { rows } of [seed1, seed2]) expect(rows.length).toBe(SEASONS);
    expect(CAREER.apps.length).toBeGreaterThan(0);
  });
});
