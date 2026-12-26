// Measured, not asserted: what a desk is worth at each price. The same worlds with no desk, a £25k desk
// and a £500k desk (tips on for owners), searching one region with the same rules for acting. Only names
// first found by a regional search or a tip count; a control with neither must show nothing.
// REGION=Iberia SEEDS=201,202 ARM=cheap,quick npm run longrun -- desk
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
const ARMS = { control: null, none: null, cheap: 25_000, dear: 500_000 } as const; // desk price in pounds

function arm(price: number | null, active: boolean, search: boolean) {
  const listed = PROJECTS.desk.price;
  if (price !== null) PROJECTS.desk.price = price * 100;
  const t = { searches: 0, refunds: 0, leads: 0, followUps: 0, reportsInTime: 0, lostToRivalFirst: 0, signings: 0, turnedPro: 0, resultStops: 0, scoutingCost: 0, seasonsWithReport: 0, firstReportDay: 0, openingSignings: 0, openingCost: 0, tips: 0, debuts: 0, seasonsWithLead: 0, firstLeadDay: 0, offerStops: 0, upfront: 0, scoutDays: 0, trips: 0, seasonsWithoutTip: 0, seasonsWithoutUsableTip: 0, cashAtEnd: 0, devFees: 0, openingDevFees: 0, tipsReported: 0, academyFull: 0 };
  const rows: Record<string, number>[] = [];
  const found: string[] = [];
  for (const seed of SEEDS) {
    let s: GameState = createCareer(seed);
    const before = { signings: t.signings, devFees: t.devFees, openingDevFees: t.openingDevFees, openingFees: t.openingCost, fees: t.scoutingCost, upfront: t.upfront, refunds: t.refunds, reports: t.reportsInTime, days: t.scoutDays };
    const reportedSeasons = new Set<number>(), tips = new Set<string>();
    if (price !== null) { s = must(s, { type: 'project', kind: 'desk', region: REGION }); t.upfront += price; }
    const tipped = new Set<number>(), usable = new Set<number>();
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
      for (const d of Object.values(s.dossiers)) if (d.observations[0]?.scout === LOCAL_CONTACT && lead(d.personId, d.observations[0].day)) {
        t.tips++;
        tips.add(d.personId);
        const season = Math.floor(d.observations[0].day / YEAR);
        tipped.add(season);
        // Usable: young enough for the academy, which is where this manager signs.
        if (age(s.people[d.personId], d.observations[0].day) <= 18) usable.add(season);
      }
      for (const [id, { personId, due }] of out) {
        if (s.assignments.some((x) => x.id === id)) continue;
        out.delete(id);
        if (!personId) { t.refunds += +!!s.txns.some((x) => x.key === `scoutrefund:${id}`); continue; }
        if (!mine.has(personId) || due >= END) continue;
        if (s.transfers.some((x) => x.personId === personId && x.day <= due && x.to !== s.userClub)) { t.lostToRivalFirst++; continue; }
        t.reportsInTime++;
        // A tip that came to something: its full report landed while the player could still join the academy.
        if (tips.has(personId) && age(s.people[personId], due) <= 18) reportedSeasons.add(Math.floor(due / YEAR));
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
        const fee = (p.cost ?? 0) / 100;
        const r = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
        if (r.error) { if (r.error.startsWith('Academy is full')) t.academyFull++; continue; }
        s = r.state;
        // Regional and opening-trialist money are kept apart.
        if (mine.has(id)) t.devFees += fee; else t.openingDevFees += fee;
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
        if (!next || mine.has(next)) { t.trips++; t.scoutDays += s.assignments.at(-1)!.due - s.day; }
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
    t.seasonsWithoutTip += SEASONS - tipped.size;
    t.seasonsWithoutUsableTip += SEASONS - usable.size;
    t.cashAtEnd += s.clubs[s.userClub].cash / 100;
    t.tipsReported += reportedSeasons.size;
    // One row a career, so arms can be compared seed by seed.
    rows.push({ seed, signings: t.signings - before.signings, reports: t.reportsInTime - before.reports, scoutDays: t.scoutDays - before.days,
      cost: t.upfront - before.upfront + (t.scoutingCost - before.fees - (t.refunds - before.refunds) * MONEY.assignment) / 100 + t.devFees - before.devFees,
      openingCost: (t.openingCost - before.openingFees) / 100 + t.openingDevFees - before.openingDevFees,
      cash: s.clubs[s.userClub].cash / 100 });
    for (const day of led.values()) { t.seasonsWithLead++; t.firstLeadDay += day; }
    t.debuts += [...signed].filter((id) => s.people[id].seasons.some((l) => l.clubId === s.userClub && l.apps > 0)).length;
    t.turnedPro += s.milestones.filter((m) => m.clubId === s.userClub && m.type === 'professional' && signed.has(m.personId)).length;
  }
  PROJECTS.desk.price = listed;
  const costPerSigning = t.signings ? Math.round((t.scoutingCost - t.refunds * MONEY.assignment) / 100 / t.signings) : null;
  const totalCost = t.upfront + (t.scoutingCost - t.refunds * MONEY.assignment) / 100 + t.devFees;
  const careerCost = totalCost + t.openingCost / 100 + t.openingDevFees;
  return { ...t, rows, cashAtEnd: Math.round(t.cashAtEnd / SEEDS.length), regionalCost: totalCost, careerCost,
    ...(price === null ? { seasonsWithoutUsableTip: null, seasonsWithoutTip: null, tipsReported: null } : {}), costPerSigning, regionalPerSigning: t.signings ? Math.round(totalCost / t.signings) : null, firstLeadDay: Math.round((t.firstLeadDay / Math.max(1, t.seasonsWithLead)) * 10) / 10, firstReportDay: Math.round((t.firstReportDay / Math.max(1, t.seasonsWithReport)) * 10) / 10, scoutingCost: (t.scoutingCost - t.refunds * MONEY.assignment) / 100, openingCost: t.openingCost / 100, found };
}

test('what a desk is worth at each price', { timeout: 1_800_000 }, () => {
  // ARM=cheap,active runs one arm, so they can run side by side. ARM=control,quick never searches or buys.
  const wanted = process.env.ARM;
  const arms: Record<string, ReturnType<typeof arm>> = {};
  for (const name of Object.keys(ARMS) as (keyof typeof ARMS)[]) {
    for (const mode of ['quick', 'active']) {
      if (!wanted || wanted === `${name},${mode}`) arms[`${name} ${mode}`] = arm(ARMS[name], mode === 'active', name !== 'control');
    }
  }
  expect(Object.keys(arms).length).toBeGreaterThan(0);
  for (const x of Object.values(arms)) expect(x.seasonsWithLead).toBeLessThanOrEqual(SEEDS.length * SEASONS);
  for (const [name, x] of Object.entries(arms)) if (name.startsWith('control')) {
    expect([x.leads, x.reportsInTime, x.signings, x.turnedPro, x.debuts, x.regionalCost]).toEqual([0, 0, 0, 0, 0, 0]);
    // It still signs opening trialists, so their money had somewhere wrong to go.
    expect(x.careerCost).toBeGreaterThan(0);
    expect(x.openingSignings).toBeGreaterThan(0);
  }
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/desk-${REGION.replace(' ', '')}-${(wanted ?? 'all').replace(',', '-')}-${SEEDS[0]}.json`, JSON.stringify({ seeds: SEEDS, region: REGION, seasons: SEASONS, arms }));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(arms).map(([k, { found, rows, ...x }]) => [k, x]))));
});
