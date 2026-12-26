// Measured, not asserted: what a scouting desk is worth for the players its searches turn up. Only names
// first found by a regional search count: the two opening trialists and anyone else are left out. A control
// that never searches must show nothing. ARM=none,quick npm run longrun -- desk
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { MONEY, YEAR } from '../src/sim/rules';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? Array.from({ length: 24 }, (_, i) => 21 + i).join()).split(',').map(Number);
const SEASONS = 8;
const REGION = 'Iberia';
const WANTED = 65;

function arm(desk: boolean, active: boolean, search: boolean) {
  const t = { searches: 0, refunds: 0, leads: 0, followUps: 0, reportsInTime: 0, lostToRivalFirst: 0, signings: 0, turnedPro: 0, resultStops: 0, scoutingCost: 0, seasonsWithReport: 0, firstReportDay: 0, openingSignings: 0, openingCost: 0 };
  const found: string[] = [];
  for (const seed of SEEDS) {
    let s: GameState = createCareer(seed);
    if (desk) s = must(s, { type: 'project', kind: 'desk', region: REGION });
    if (active) s = must(s, { type: 'pauseReports', value: true });
    const out = new Map<string, { personId: string | null; due: number }>();
    const mine = new Set<string>(), signed = new Set<string>(), seen = new Set<number>();
    // Scored by the day the report lands, not the day the manager next looks.
    const note = () => {
      for (const f of s.finds ?? []) for (const id of f.personIds) if (!mine.has(id)) { mine.add(id); t.leads++; found.push(`${seed}:${id}`); }
      for (const [id, { personId, due }] of out) {
        if (s.assignments.some((x) => x.id === id)) continue;
        out.delete(id);
        if (!personId) { t.refunds += +!!s.txns.some((x) => x.key === `scoutrefund:${id}`); continue; }
        if (!mine.has(personId)) continue;
        if (s.transfers.some((x) => x.personId === personId && x.day <= due && x.to !== s.userClub)) { t.lostToRivalFirst++; continue; }
        t.reportsInTime++;
        const season = Math.floor(due / YEAR);
        if (!seen.has(season)) { seen.add(season); t.seasonsWithReport++; t.firstReportDay += due - season * YEAR; }
      }
    };
    const manage = () => {
      note();
      for (const id of Object.keys(s.dossiers).sort()) {
        const p = s.people[id], d = s.dossiers[id];
        if (p.squad !== 'pool' || age(p, s.day) > 18 || d.observations.length < 2 || (d.estimate!.potLow + d.estimate!.potHigh) / 2 < WANTED) continue;
        const r = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
        if (r.error) continue;
        s = r.state;
        if (mine.has(id)) { t.signings++; signed.add(id); } else t.openingSignings++;
      }
      for (const scout of s.scouts) {
        if (s.assignments.some((a) => a.scoutId === scout.id)) continue;
        const next = Object.keys(s.dossiers).sort().find((id) => s.people[id].squad === 'pool' && s.people[id].discoveredBy === s.userClub
          && age(s.people[id], s.day) <= 18 && s.dossiers[id].observations.length === 1 && !s.assignments.some((a) => a.personId === id));
        if (!next && !search) continue;
        const r = dispatch(s, { type: 'scout', scoutId: scout.id, personId: next ?? null, region: next ? null : REGION });
        if (r.error) continue;
        s = r.state;
        out.set(s.assignments.at(-1)!.id, { personId: next ?? null, due: s.assignments.at(-1)!.due });
        if (next && !mine.has(next)) t.openingCost += MONEY.assignment;
        else { t.scoutingCost += MONEY.assignment; if (next) t.followUps++; else t.searches++; }
      }
    };
    for (let season = 0; season < SEASONS; season++) {
      manage();
      for (let round = 0; round < 14; round++) {
        const target = nextFixture(s)!;
        for (let guard = 0; guard < 40 && !s.fixtures.find((f) => f.id === target.id)!.result; guard++) {
          s = settle(s);
          const watching = s.assignments.some((a) => a.personId && a.due <= target.day && a.due > s.day);
          const before = new Set((s.finds ?? []).map((f) => f.id));
          s = must(s, { type: active && watching ? 'advance' : 'play' });
          note();
          if (active) {
            if ((s.finds ?? []).some((f) => !before.has(f.id))) t.resultStops++;
            manage();
          }
        }
        manage();
      }
      // Stop at each result here too, so a find is counted before rollover can drop it.
      if (!active) s = must(s, { type: 'pauseReports', value: true });
      for (let guard = 0; guard < 40 && s.season === season; guard++) {
        const before = new Set((s.finds ?? []).map((f) => f.id));
        s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
        note();
        if (active) {
          if (s.season === season && (s.finds ?? []).some((f) => !before.has(f.id))) t.resultStops++;
          manage();
        }
      }
      if (!active) s = must(s, { type: 'pauseReports', value: false });
    }
    t.turnedPro += s.milestones.filter((m) => m.clubId === s.userClub && m.type === 'professional' && signed.has(m.personId)).length;
  }
  return { ...t, firstReportDay: Math.round((t.firstReportDay / Math.max(1, t.seasonsWithReport)) * 10) / 10, scoutingCost: (t.scoutingCost - t.refunds * MONEY.assignment) / 100, openingCost: t.openingCost / 100, found };
}

test('what a scouting desk is worth', { timeout: 1_800_000 }, () => {
  // ARM=desk,active runs one arm, so they can run side by side. ARM=control,quick never searches.
  const wanted = process.env.ARM;
  const arms: Record<string, ReturnType<typeof arm>> = {};
  for (const [name, desk, search] of [['control', false, false], ['none', false, true], ['desk', true, true]] as const) {
    for (const mode of ['quick', 'active']) {
      if (!wanted || wanted === `${name},${mode}`) arms[`${name} ${mode}`] = arm(desk, mode === 'active', search);
    }
  }
  for (const [name, x] of Object.entries(arms)) if (name.startsWith('control')) expect([x.leads, x.reportsInTime, x.signings, x.turnedPro]).toEqual([0, 0, 0, 0]);
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/desk${wanted ? `-${wanted.replace(',', '-')}` : ''}.json`, JSON.stringify({ seeds: SEEDS, seasons: SEASONS, arms }));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(arms).map(([k, { found, ...x }]) => [k, x]))));
});
