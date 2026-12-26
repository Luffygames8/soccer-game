// Measured, not asserted: what a scouting desk is worth. The same seeds, the same choices; a manager either
// only acts on match days (quick) or stops for results and reports (active). "wide" adds the proposed third
// name per desk search, which is not in the game. npm run longrun -- desk
import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, fullSeasonEnd, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { MONEY, PROJECTS, YEAR } from '../src/sim/rules';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? Array.from({ length: 24 }, (_, i) => 21 + i).join()).split(',').map(Number);
const SEASONS = 8;
const REGION = 'Iberia';
const WANTED = 65;

function arm(desk: boolean, active: boolean, extra: number) {
  PROJECTS.desk.extraFinds = extra;
  const t = { searches: 0, emptySearches: 0, followUps: 0, reportsInTime: 0, lostToRivalFirst: 0, signings: 0, resultStops: 0, scoutingCost: 0, seasonsWithReport: 0, firstReportDay: 0, graduates: 0 };
  for (const seed of SEEDS) {
    let s: GameState = createCareer(seed);
    if (desk) s = must(s, { type: 'project', kind: 'desk', region: REGION });
    if (active) s = must(s, { type: 'pauseReports', value: true });
    // assignment id to the player watched (null for a search) and the day it is due
    const out = new Map<string, { personId: string | null; due: number }>();
    const signed = new Set<string>();
    const seen = new Set<number>(); // seasons with a report in time
    let dry = false; // an empty search: the region is used up until next season's arrivals
    // Scored by the day the report lands, not the day the manager next looks.
    const note = () => {
      for (const [id, { personId, due }] of out) {
        if (s.assignments.some((x) => x.id === id)) continue;
        out.delete(id);
        if (!personId) { if (s.inbox.some((m) => m.id === `in-${id}` && m.title.includes('nobody new'))) { t.emptySearches++; dry = true; } continue; }
        if (s.transfers.some((x) => x.personId === personId && x.day <= due && x.to !== s.userClub)) { t.lostToRivalFirst++; continue; }
        t.reportsInTime++;
        const season = Math.floor(due / YEAR);
        if (!seen.has(season)) { seen.add(season); t.seasonsWithReport++; t.firstReportDay += due - season * YEAR; }
      }
    };
    const manage = () => {
      note();
      // Sign anyone with a report on training or a match whose estimated ceiling is worth a place.
      for (const id of Object.keys(s.dossiers).sort()) {
        const p = s.people[id], d = s.dossiers[id];
        if (p.squad !== 'pool' || age(p, s.day) > 18 || d.observations.length < 2 || (d.estimate!.potLow + d.estimate!.potHigh) / 2 < WANTED) continue;
        const r = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
        if (!r.error) { s = r.state; t.signings++; signed.add(id); }
      }
      for (const scout of s.scouts) {
        if (s.assignments.some((a) => a.scoutId === scout.id)) continue;
        const next = Object.keys(s.dossiers).sort().find((id) => s.people[id].squad === 'pool' && s.people[id].discoveredBy === s.userClub
          && age(s.people[id], s.day) <= 18 && s.dossiers[id].observations.length === 1 && !s.assignments.some((a) => a.personId === id));
        if (!next && dry) continue;
        const r = dispatch(s, { type: 'scout', scoutId: scout.id, personId: next ?? null, region: next ? null : REGION });
        if (r.error) continue;
        s = r.state;
        out.set(s.assignments.at(-1)!.id, { personId: next ?? null, due: s.assignments.at(-1)!.due });
        t.scoutingCost += MONEY.assignment;
        next ? t.followUps++ : t.searches++;
      }
    };
    for (let season = 0; season < SEASONS; season++) {
      dry = false;
      manage();
      for (let round = 0; round < 14; round++) {
        const target = nextFixture(s)!;
        for (let guard = 0; guard < 40 && !s.fixtures.find((f) => f.id === target.id)!.result; guard++) {
          s = settle(s);
          const watching = s.assignments.some((a) => a.personId && a.due <= target.day && a.due > s.day);
          const found = new Set((s.finds ?? []).map((f) => f.id));
          s = must(s, { type: active && watching ? 'advance' : 'play' });
          if (active) {
            if ((s.finds ?? []).some((f) => !found.has(f.id))) t.resultStops++;
            manage();
          }
        }
        manage();
      }
      if (active) {
        for (let guard = 0; guard < 40 && s.season === season; guard++) {
          s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
          manage();
        }
      } else s = fullSeasonEnd(s);
      note();
    }
    // Only players this manager's scouting brought in.
    t.graduates += s.milestones.filter((m) => m.clubId === s.userClub && m.type === 'professional' && signed.has(m.personId)).length;
  }
  PROJECTS.desk.extraFinds = 0;
  return { ...t, firstReportDay: Math.round((t.firstReportDay / Math.max(1, t.seasonsWithReport)) * 10) / 10, scoutingCost: t.scoutingCost / 100 };
}

test('what a scouting desk is worth', { timeout: 1_800_000 }, () => {
  // ARM=desk,active runs one arm, so the six can run side by side.
  const wanted = process.env.ARM;
  const arms: Record<string, unknown> = {};
  for (const [name, desk, extra] of [['none', false, 0], ['desk', true, 0], ['wide', true, 1]] as const) {
    for (const mode of ['quick', 'active']) {
      if (!wanted || wanted === `${name},${mode}`) arms[`${name} ${mode}`] = arm(desk, mode === 'active', extra);
    }
  }
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/desk${wanted ? `-${wanted.replace(',', '-')}` : ''}.json`, JSON.stringify({ seeds: SEEDS, seasons: SEASONS, arms }, null, 1));
  console.log(JSON.stringify(arms));
});
