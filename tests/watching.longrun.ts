// Measured, not asserted: what a watching brief and a second opinion are worth. "Right" compares the advice with
// the hidden ceiling, which only this file may do; no screen shows it.
//   npm run longrun -- watching          (HABIT=staff SEASONS=10 -t careers runs one habit, so four can go side by side)
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { HABITS, runHabit, visitsTo } from './pool-habits';
import { bar, judgmentOf, lean, wasRegular } from '../src/sim/scout';
import { nextFixture, tick } from '../src/sim/season';
import { serialize } from '../src/sim/save';
import { age } from '../src/sim/ratings';
import type { Call, GameState, Person } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26,27,28').split(',').map(Number);
const SEASONS = Number(process.env.SEASONS ?? 15);
const save = (name: string, rows: unknown) => { mkdirSync('test-output', { recursive: true }); writeFileSync(`test-output/watching-${name}.json`, JSON.stringify(rows, null, 1)); };
const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}% (${n}/${of})` : '-');

test('advice: how often it changes, how often two scouts differ, how often it is right', () => {
  const results: Record<string, unknown> = {};
  for (const kind of ['prospect', 'senior'] as const) {
    const t = { players: 0, visits: 0, days: 0, leaned: 0, turned: 0, moved: 0, both: 0, differ: 0, undecided: 0 };
    const right: Record<string, [number, number]> = {};
    const mark = (k: string, call: Call | undefined, good: boolean) => { if (!call || call === 'again') return; const r = (right[k] ??= [0, 0]); r[1]++; if ((call === 'sign') === good) r[0]++; };
    for (const seed of SEEDS) {
      let base = createCareer(seed);
      if (kind === 'senior') for (let i = 0; i < 2; i++) base = playMatch(base);
      const near = Object.values(base.people).filter((p) => (kind === 'senior' ? p.squad === 'senior' && p.clubId !== base.userClub : p.squad === 'pool'))
        // Obvious cases teach nothing: only players whose real future is within ten of the bar.
        .filter((p) => Math.abs(p.ceiling - bar(base, p)) <= 10).sort((a, b) => a.id.localeCompare(b.id)).slice(0, kind === 'senior' ? 6 : 30);
      for (const { id } of near) {
        const finish = (scout: number): GameState => {
          let s = structuredClone(base);
          s.people[id].poolDeadline = 99999;
          s = must(s, { type: 'scout', scoutId: s.scouts[scout].id, personId: id, region: null, watch: true });
          for (let g = 0; g < 200 && s.assignments.length; g++) { if (kind === 'senior' && nextFixture(s)?.day === s.day) s = playMatch(s); else tick(s); }
          return s;
        };
        const [a, b] = [finish(0), finish(1)];
        const good = a.people[id].ceiling >= bar(base, a.people[id]);
        const seen = (s: GameState) => s.dossiers[id].observations.filter((o) => o.call);
        const A = seen(a), B = seen(b);
        if (!A.length || !B.length) continue;
        t.players++; t.visits += A.length; t.days += A.at(-1)!.day - base.day;
        const verdicts = A.map((o) => o.call).filter((c) => c !== 'again');
        t.leaned += +(lean(A[0]) !== lean(A.at(-1)!));
        t.turned += +(new Set(verdicts).size > 1);
        t.moved += +(Math.abs(A.at(-1)!.currentMid - A[0].currentMid) >= 2);
        const [x, y] = [A.at(-1)!.call!, B.at(-1)!.call!];
        if (x === 'again' || y === 'again') t.undecided++; else { t.both++; t.differ += +(x !== y); }
        // What a manager going by the likely figure would have been told after one visit.
        mark('first visit, best guess', (A[0].potential[0] + A[0].potential[1]) / 2 >= A[0].bar! ? 'sign' : 'pass', good);
        const suits = judgmentOf(base, base.scouts[0], a.people[id]) >= judgmentOf(base, base.scouts[1], a.people[id]);
        mark(`end of watch, ${a.scouts[0].name}`, x, good); mark(`end of watch, ${a.scouts[1].name}`, y, good);
        mark('end of watch, scout suited to them', suits ? x : y, good); mark('end of watch, the other scout', suits ? y : x, good);
        if (x === y) mark('both agree', x, good);
      }
    }
    results[kind] = { players: t.players, visitsEach: +(t.visits / t.players).toFixed(2), daysEach: +(t.days / t.players).toFixed(1), leaningChanged: pct(t.leaned, t.players), verdictTurned: pct(t.turned, t.players), estimateMoved2: pct(t.moved, t.players), scoutsDiffer: pct(t.differ, t.both), oneUndecided: pct(t.undecided, t.players), right: Object.fromEntries(Object.entries(right).map(([k, [n, of]]) => [k, pct(n, of)])) };
  }
  save('advice', results);
  expect(Object.keys(results)).toHaveLength(2);
});

test('careers: one look at each prospect, watching them, or leaving it to the staff', () => {
  const rows: Record<string, unknown>[] = [];
  for (const habit of ['none', 'one look', 'watch', 'staff'].filter((x) => !process.env.HABIT || x === process.env.HABIT)) {
    const watch = habit === 'watch';
    const t = { trips: 0, signed: 0, ceiling: 0, minutes: 0, played: 0, bytes: 0, reports: 0 };
    for (const seed of SEEDS) {
      let s = createCareer(seed);
      if (habit === 'staff') s = must(s, { type: 'delegate', key: 'scouting', value: true });
      const signed = new Set<string>();
      const act = () => {
        if (habit === 'none') return;
        const young = (p: Person) => p.squad === 'pool' && age(p, s.day) <= 18;
        for (const id of Object.keys(s.dossiers).sort()) {
          const o = s.dossiers[id].observations.at(-1);
          const ready = o && !o.source.startsWith('first:') && !s.assignments.some((a) => a.personId === id);
          if (!ready || !young(s.people[id]) || (o.potential[0] + o.potential[1]) / 2 < o.bar! || o.call === undefined) continue;
          const r = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
          if (!r.error) { s = r.state; signed.add(id); }
        }
        if (habit === 'staff') return;
        for (const sc of s.scouts) {
          if (s.assignments.some((a) => a.scoutId === sc.id)) continue;
          const next = Object.values(s.people).filter((p) => young(p) && !s.assignments.some((a) => a.personId === p.id) && !s.dossiers[p.id]?.observations.some((o) => !o.source.startsWith('first:'))).sort((a, b) => a.id.localeCompare(b.id))[0];
          if (!next) continue;
          const r = dispatch(s, { type: 'scout', scoutId: sc.id, personId: next.id, region: null, watch });
          if (!r.error) { s = r.state; t.trips++; }
        }
      };
      while (s.season < SEASONS) {
        act();
        if (nextFixture(s)) {
          s = settle(s);
          const day = nextFixture(s)!.day;
          s = s.day < day ? must(s, { type: 'advance' }) : playMatch(s);
        } else s = fullSeasonEnd(s);
      }
      t.signed += signed.size; t.bytes += serialize(s).length;
      t.reports += Object.values(s.dossiers).reduce((n, d) => n + d.observations.length, 0);
      for (const id of signed) { const p = s.people[id]; t.ceiling += p.ceiling; t.minutes += p.seasons.reduce((n, l) => n + l.minutes, 0); t.played += +wasRegular(p, 0); }
    }
    const n = SEEDS.length;
    rows.push({ habit, tripsPerSeason: +(t.trips / n / SEASONS).toFixed(1), signedPerSeason: +(t.signed / n / SEASONS).toFixed(2), meanFuture: +(t.ceiling / t.signed).toFixed(1), reached900: pct(t.played, t.signed), minutesEach: Math.round(t.minutes / t.signed), reports: Math.round(t.reports / n), saveMB: +(t.bytes / n / 1e6).toFixed(2) });
  }
  save(`careers-${process.env.HABIT ?? 'all'}`, rows);
  expect(rows.length).toBeGreaterThan(0);
});

/**
 * The same names, the same two scouts and the same number of days, decided four ways, with one academy place to give or
 * with four cleared. Each world is copied from one career, so only the habit differs. Followed for four more seasons.
 *   HABIT='watch each' ROOM='one place' npm run longrun -- watching -t pools
 */
test('pools: identical prospects and scout days', () => {
  const FOLLOW = 4, rows: Record<string, unknown>[] = [];
  const habits = HABITS.filter((x) => !process.env.HABIT || x === process.env.HABIT);
  const rooms = (['one place', 'four cleared'] as const).filter((x) => !process.env.ROOM || x === process.env.ROOM);
  for (const seed of SEEDS) {
    let s = createCareer(seed);
    for (let year = 0; year < 5; year++) {
      if (year % 2 === 0) for (const room of rooms) for (const habit of habits) rows.push({ seed, year, room, habit, ...measure(s, room, habit) });
      while (nextFixture(s)) s = playMatch(s);
      s = fullSeasonEnd(s);
    }
  }
  function measure(base: GameState, room: (typeof rooms)[number], habit: (typeof habits)[number]) {
    const run = runHabit(base, habit, room);
    let s = run.state;
    const { fate, good, names, open } = run;
    const seen = (id: string) => visitsTo(s, id).some((o) => o.day <= run.end);
    const ids = (how: string) => names.filter((id) => fate.get(id) === how);
    const fine = (list: string[]) => list.filter((id) => good.has(id)).length;
    const signed = ids('signed'), passed = ids('passed'), lost = ids('lost'), rest = names.filter((id) => !fate.has(id));
    const before = (list: string[]) => list.filter((id) => open.decided.has(id));
    const t = {
      pool: names.length, good: good.size, places: run.places, signed: signed.length, signedGood: fine(signed), unfilled: run.places - signed.length,
      // While a place was still open.
      openReported: open.reported, openFalsePass: fine(before(passed)), openLost: before(lost).length, openLostGood: fine(before(lost)), openDays: open.scoutDays,
      // Over the whole twelve weeks.
      reported: names.filter(seen).length, falsePass: fine(passed), lost: lost.length, lostGood: fine(lost),
      waitedAndLost: run.waitedAndLost.size, waitedAndLostGood: fine([...run.waitedAndLost]), openWaitedAndLost: before([...run.waitedAndLost]).length,
      noPlace: ids('no place').length, noPlaceGood: fine(ids('no place')), refused: ids('refused').length, refusedGood: fine(ids('refused')),
      // Unknowns, kept apart from mistakes.
      undecided: run.undecided.size, undecidedSigned: signed.filter((id) => run.undecided.has(id)).length, undecidedFalsePass: fine(passed.filter((id) => run.undecided.has(id))),
      unseen: rest.filter((id) => !seen(id)).length, unseenGood: fine(rest.filter((id) => !seen(id))), unfinished: rest.filter(seen).length, unfinishedGood: fine(rest.filter(seen)),
      takenUnseen: rest.filter((id) => !seen(id) && s.people[id].squad !== 'pool').length,
      followed: run.followed.length, scoutDays: run.scoutDays, regulars: 0, minutes: 0,
    };
    expect(t.signedGood + t.falsePass + t.lostGood + t.noPlaceGood + t.refusedGood + t.unseenGood + t.unfinishedGood).toBe(t.good);
    const season = s.season;
    while (s.season < season + FOLLOW) { while (nextFixture(s)) s = playMatch(s); s = fullSeasonEnd(s); }
    for (const id of signed) { t.regulars += +wasRegular(s.people[id], season); t.minutes += s.people[id].seasons.reduce((n, l) => n + l.minutes, 0); }
    return t;
  }
  save(`pools-${[process.env.ROOM, process.env.HABIT, process.env.SEEDS].filter(Boolean).join('-').replace(/[ ,]/g, '_') || 'all'}`, rows);
  expect(rows.length).toBeGreaterThan(0);
});
