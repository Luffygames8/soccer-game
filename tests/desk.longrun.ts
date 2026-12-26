// Measured, not asserted: what the desk's local tips are worth. Both arms own the desk in the same world;
// one has tips switched off. Only names first found by a regional search or a tip count: the two opening
// trialists are left out, and a control with neither must show nothing.
// REGION=Iberia SEEDS=101,102 ARM=tips,quick npm run longrun -- desk
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { MONEY, PROJECTS, YEAR } from '../src/sim/rules';
import { LOCAL_CONTACT } from '../src/sim/scout';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? Array.from({ length: 12 }, (_, i) => 101 + i).join()).split(',').map(Number);
const SEASONS = 8;
const REGION = process.env.REGION ?? 'Iberia';
const WANTED = 65;

function arm(tips: boolean, active: boolean, search: boolean) {
  PROJECTS.desk.tips = tips ? 1 : 0;
  const t = { searches: 0, refunds: 0, leads: 0, followUps: 0, reportsInTime: 0, lostToRivalFirst: 0, signings: 0, turnedPro: 0, resultStops: 0, scoutingCost: 0, seasonsWithReport: 0, firstReportDay: 0, openingSignings: 0, openingCost: 0, tips: 0, debuts: 0, seasonsWithLead: 0, firstLeadDay: 0, offerStops: 0, tipStops: 0 };
  const found: string[] = [];
  for (const seed of SEEDS) {
    let s: GameState = createCareer(seed);
    s = must(s, { type: 'project', kind: 'desk', region: REGION });
    if (active) s = must(s, { type: 'pauseReports', value: true });
    const out = new Map<string, { personId: string | null; due: number }>();
    const mine = new Set<string>(), signed = new Set<string>(), seen = new Set<number>(), led = new Map<number, number>();
    const END = SEASONS * YEAR; // nothing after the eighth season is counted
    // Scored by the day the report lands, not the day the manager next looks.
    const note = () => {
      const lead = (id: string, day: number) => {
        if (mine.has(id) || day >= END) return false;
        mine.add(id); t.leads++; found.push(`${seed}:${id}`);
        const season = Math.floor(day / YEAR);
        led.set(season, Math.min(led.get(season) ?? Infinity, day - season * YEAR));
        return true;
      };
      for (const f of s.finds ?? []) for (const id of f.personIds) lead(id, f.day);
      for (const d of Object.values(s.dossiers)) if (d.observations[0]?.scout === LOCAL_CONTACT && lead(d.personId, d.observations[0].day)) t.tips++;
      for (const [id, { personId, due }] of out) {
        if (s.assignments.some((x) => x.id === id)) continue;
        out.delete(id);
        if (!personId) { t.refunds += +!!s.txns.some((x) => x.key === `scoutrefund:${id}`); continue; }
        if (!mine.has(personId) || due >= END) continue;
        if (s.transfers.some((x) => x.personId === personId && x.day <= due && x.to !== s.userClub)) { t.lostToRivalFirst++; continue; }
        t.reportsInTime++;
        const season = Math.floor(due / YEAR);
        if (!seen.has(season)) { seen.add(season); t.seasonsWithReport++; t.firstReportDay += due - season * YEAR; }
      }
    };
    const manage = () => {
      note();
      if (s.day >= END) return;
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
          const tipped = s.inbox.filter((m) => m.id.startsWith('in-tip-')).length;
          s = must(s, { type: active && watching ? 'advance' : 'play' });
          if (s.inbox.filter((m) => m.id.startsWith('in-tip-')).length > tipped && !s.fixtures.find((f) => f.id === target.id)!.result) t.tipStops++;
          note();
          if (!s.fixtures.find((f) => f.id === target.id)!.result && s.bids.some((b) => b.status === 'open' && b.seller === s.userClub)) t.offerStops++;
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
    for (const day of led.values()) { t.seasonsWithLead++; t.firstLeadDay += day; }
    t.debuts += [...signed].filter((id) => s.people[id].seasons.some((l) => l.clubId === s.userClub && l.apps > 0)).length;
    t.turnedPro += s.milestones.filter((m) => m.clubId === s.userClub && m.type === 'professional' && signed.has(m.personId)).length;
  }
  PROJECTS.desk.tips = 1;
  const costPerSigning = t.signings ? Math.round((t.scoutingCost - t.refunds * MONEY.assignment) / 100 / t.signings) : null;
  return { ...t, costPerSigning, firstLeadDay: Math.round((t.firstLeadDay / Math.max(1, t.seasonsWithLead)) * 10) / 10, firstReportDay: Math.round((t.firstReportDay / Math.max(1, t.seasonsWithReport)) * 10) / 10, scoutingCost: (t.scoutingCost - t.refunds * MONEY.assignment) / 100, openingCost: t.openingCost / 100, found };
}

test('what local tips are worth', { timeout: 1_800_000 }, () => {
  // ARM=tips,active runs one arm, so they can run side by side. ARM=control,quick never searches, tips off.
  const wanted = process.env.ARM;
  const arms: Record<string, ReturnType<typeof arm>> = {};
  for (const [name, tips, search] of [['control', false, false], ['plain', false, true], ['tips', true, true]] as const) {
    for (const mode of ['quick', 'active']) {
      if (!wanted || wanted === `${name},${mode}`) arms[`${name} ${mode}`] = arm(tips, mode === 'active', search);
    }
  }
  for (const x of Object.values(arms)) expect(x.seasonsWithLead).toBeLessThanOrEqual(SEEDS.length * SEASONS);
  for (const [name, x] of Object.entries(arms)) if (name.startsWith('control')) expect([x.leads, x.reportsInTime, x.signings, x.turnedPro, x.debuts]).toEqual([0, 0, 0, 0, 0]);
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/desk-${REGION.replace(' ', '')}-${(wanted ?? 'all').replace(',', '-')}.json`, JSON.stringify({ seeds: SEEDS, region: REGION, seasons: SEASONS, arms }));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(arms).map(([k, { found, ...x }]) => [k, x]))));
});
