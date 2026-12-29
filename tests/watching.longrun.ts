// Measured, not asserted: what a watching brief and a second opinion are worth. "Right" compares the advice with
// the hidden ceiling, which only this file may do; no screen shows it.
//   npm run longrun -- watching          (HABIT=staff SEASONS=10 -t careers runs one habit, so four can go side by side)
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { bar, judgmentOf, lean, ownPotential, settled, wasRegular } from '../src/sim/scout';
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
 * The same names, the same two scouts and the same number of days, decided three ways. Each world is copied from one
 * career, with the same four academy places cleared, so only the habit differs. Followed for four more seasons.
 *   HABIT=watch npm run longrun -- watching -t pools
 */
test('pools: identical prospects and scout days', () => {
  const DAYS = 84, FOLLOW = 4, PLACES = 4;
  const rows: Record<string, unknown>[] = [];
  const habits = (['one look', 'watch', 'watch if close'] as const).filter((x) => !process.env.HABIT || x === process.env.HABIT);
  const bases: GameState[] = [];
  for (const seed of SEEDS) {
    let s = createCareer(seed);
    for (let year = 0; year < 5; year++) {
      if (year % 2 === 0) bases.push(s);
      while (nextFixture(s)) s = playMatch(s);
      s = fullSeasonEnd(s);
    }
  }
  for (const habit of habits) {
    const t = { worlds: 0, pool: 0, good: 0, reported: 0, signed: 0, signedGood: 0, falsePass: 0, missedUnseen: 0, lostFirst: 0, lostGood: 0, undecided: 0, refused: 0, refusedGood: 0, takenUnseen: 0, regulars: 0, minutes: 0, scoutDays: 0 };
    for (const base of bases) {
      let s = structuredClone(base);
      const weakest = Object.values(s.people).filter((p) => p.clubId === s.userClub && p.squad === 'academy').sort((a, b) => ownPotential(s, a)[1] - ownPotential(s, b)[1] || a.id.localeCompare(b.id));
      for (const p of weakest.slice(0, PLACES)) { const r = dispatch(s, { type: 'release', personId: p.id }); if (!r.error) s = r.state; }
      const names = Object.values(base.people).filter((p) => p.squad === 'pool' && age(p, base.day) <= 18).map((p) => p.id).sort();
      const good = new Set(names.filter((id) => base.people[id].ceiling >= bar(base, base.people[id])));
      const end = s.day + DAYS, done = new Map<string, 'signed' | 'passed' | 'lost' | 'blocked'>(), doubt = new Set<string>();
      const visits = (id: string) => (s.dossiers[id]?.observations ?? []).filter((o) => o.call);
      const act = () => {
        for (const id of names) {
          const seen = visits(id);
          if (done.has(id) || !(seen.length || s.assignments.some((a) => a.personId === id))) continue;
          if (s.people[id].squad !== 'pool') { done.set(id, 'lost'); continue; }
          if (!seen.length || s.assignments.some((a) => a.personId === id)) continue;
          // Close: the range still covers the bar, so another look could change the answer.
          if (habit === 'watch if close' && seen.length === 1 && s.day < end && !settled(s, s.people[id]) && seen[0].potential[0] < seen[0].bar! && seen[0].potential[1] >= seen[0].bar!) {
            const free = s.scouts.find((x) => x.name === seen[0].scout && !s.assignments.some((a) => a.scoutId === x.id));
            if (free) { s = must(s, { type: 'scout', scoutId: free.id, personId: id, region: null, watch: true }); s.assignments.at(-1)!.visit = 2; continue; } // three visits in all
          }
          const last = seen.at(-1)!;
          if (last.call === 'again') doubt.add(id);
          if (lean(last) === 'pass') { done.set(id, 'passed'); continue; }
          const r = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
          if (r.error) done.set(id, 'blocked'); else { s = r.state; done.set(id, 'signed'); }
        }
        if (s.day >= end) return;
        for (const sc of s.scouts) {
          if (s.assignments.some((a) => a.scoutId === sc.id)) continue;
          const next = names.find((id) => s.people[id].squad === 'pool' && !done.has(id) && !visits(id).length && !s.assignments.some((a) => a.personId === id));
          if (next) s = must(s, { type: 'scout', scoutId: sc.id, personId: next, region: null, watch: habit === 'watch' });
        }
      };
      for (act(); s.day < end || s.assignments.length; act()) {
        const out = s.assignments.length, from = s.day;
        // Time is up: whoever is still out comes home unheard.
        if (s.day >= end) { s = { ...s, assignments: [] }; continue; }
        if (nextFixture(s)?.day === s.day) s = playMatch(settle(s));
        else tick(s);
        t.scoutDays += out * (s.day - from);
      }
      t.worlds++; t.pool += names.length; t.good += good.size;
      const got = [...done].filter(([, how]) => how === 'signed').map(([id]) => id);
      for (const id of names) {
        const how = done.get(id), fine = good.has(id);
        t.reported += +(visits(id).length > 0);
        if (how === 'signed') { t.signed++; t.signedGood += +fine; }
        if (how === 'passed') t.falsePass += +fine;
        if (how === 'blocked') { t.refused++; t.refusedGood += +fine; }
        if (how === 'lost') { t.lostFirst++; t.lostGood += +fine; }
        if (!how && s.people[id].squad !== 'pool') t.takenUnseen++;
        if (!how && fine) t.missedUnseen++;
      }
      t.undecided += doubt.size;
      const season = s.season;
      while (s.season < season + FOLLOW) { while (nextFixture(s)) s = playMatch(s); s = fullSeasonEnd(s); }
      for (const id of got) { t.regulars += +wasRegular(s.people[id], season); t.minutes += s.people[id].seasons.reduce((n, l) => n + l.minutes, 0); }
    }
    expect(t.signedGood + t.falsePass + t.refusedGood + t.lostGood + t.missedUnseen).toBe(t.good);
    rows.push({ habit, ...t });
  }
  save(`pools-${process.env.HABIT ?? 'all'}`, rows);
  expect(rows.length).toBeGreaterThan(0);
});
