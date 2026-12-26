// Measured, not asserted: one set of numbers to compare builds by. SEEDS=21,22 LABEL=x npm run longrun -- measure
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { groupOf, performances, shortlist, type Group } from '../src/sim/awards';
import { coverageGaps } from '../src/sim/generate';
import { NAMES, REGIONS } from '../src/sim/data';
import { members } from '../src/sim/squad';
import { age, ovr, roleScore } from '../src/sim/ratings';
import { advanceTo } from '../src/sim/season';

const SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26,27,28').split(',').map(Number);
const HORIZON = 25;
const GROUPS: Group[] = ['keeper', 'defender', 'midfielder', 'forward'];
const zero = () => Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

test('build comparison', () => {
  const t = { matches: 0, draws: 0, homeWins: 0, shots: 0, onTarget: 0, goals: 0, saves: 0 };
  const listed = zero(), won = zero();
  const keeper: [number, number][] = [];
  const money = { deficitClubSeasons: 0, debtClubSeasons: 0, clubSeasons: 0 };
  const cash: number[] = [], academyGain: number[] = [], youthMinutes: number[] = [], seniorLevel: number[] = [];
  let emergencies = 0, shortages = 0, failedDeals = 0;
  const projects: Record<string, number> = {};
  const homegrown = { graduates: 0, playedSeniorLeague: 0 };
  // The shared pool, sampled as each new season opens.
  const openings = { samples: 0, emptyRegions: 0, leads: 0, academyAgeLeads: 0 };
  let poolSigned = 0, saveKB = 0;
  let resigned = 0, undersized = 0, largest = 0;
  for (const seed of SEEDS) {
    let s = createCareer(seed);
    const inPool = new Set(Object.values(s.people).filter((p) => p.squad === 'pool').map((p) => p.id));
    for (let season = 0; season < HORIZON; season++) {
      const start = new Map(Object.values(s.people).filter((p) => p.squad === 'academy').map((p) => [p.id, ovr(p)]));
      for (let i = 0; i < 14; i++) s = playMatch(s);
      let youth = 0;
      for (const f of s.fixtures.filter((f) => f.season === season && f.result)) {
        const r = f.result!;
        t.matches++; t.draws += +(r.home.goals === r.away.goals); t.homeWins += +(r.home.goals > r.away.goals);
        for (const side of [r.home, r.away]) { t.shots += side.shots; t.onTarget += side.onTarget; t.goals += side.goals; }
        for (const p of r.players) { t.saves += p.saves; if (age(s.people[p.personId], f.day) <= 19) youth += p.minutes; }
      }
      youthMinutes.push(youth / s.fixtureClubs.length);
      // Agreed deals later cancelled because the money or wage room had gone.
      const broke = /fund|wage room|wage cap/;
      failedDeals += [...s.bids.filter((b) => b.status === 'withdrawn' && b.day >= season * 364), ...(s.signings ?? []).filter((x) => x.status === 'cancelled' && x.day >= season * 364)].filter((d) => broke.test(d.reason)).length;
      const all = performances(s);
      // Does a better keeper keep out more than the chances were worth?
      for (const x of all.filter((x) => x.group === 'keeper' && x.minutes >= 504)) {
        const ms = s.fixtures.filter((f) => f.season === season).flatMap((f) => f.result?.players.filter((m) => m.personId === x.personId) ?? []);
        const faced = ms.reduce((n, m) => n + m.faced, 0);
        if (faced) keeper.push([roleScore(s.people[x.personId].skills, 'GK'), ms.reduce((n, m) => n + m.xgFaced - m.conceded, 0) / faced]);
      }
      for (const x of shortlist(all)) listed[x.group]++;
      for (const [id, was] of start) if (s.people[id].squad === 'academy') academyGain.push(ovr(s.people[id]) - was);
      s = fullSeasonEnd(s);
      // Let go at rollover and signed back by the same club within that window, and squads below the minimum.
      const later = structuredClone(s);
      while (later.day % 364 <= 35) advanceTo(later, later.day + 1);
      const last = season * 364 + 363;
      resigned += later.transfers.filter((x) => (x.day === last || x.day === last + 1) && x.from && !x.to
        && later.transfers.some((y) => y.day >= x.day && y.day <= last + 36 && y.personId === x.personId && y.to === x.from)).length;
      largest = Math.max(largest, ...s.fixtureClubs.map((c) => members(s, c, 'senior').length));
      undersized += s.fixtureClubs.filter((c) => members(s, c, 'senior').length < 18).length;
      const unseen = Object.values(s.people).filter((p) => p.squad === 'pool' && !s.dossiers[p.id]);
      openings.samples++; openings.leads += unseen.length;
      openings.academyAgeLeads += unseen.filter((p) => age(p, s.day) <= 18).length;
      openings.emptyRegions += REGIONS.filter((r) => !unseen.some((p) => NAMES[p.nat].region === r)).length;
      for (const w of s.awards.find((a) => a.id === `player:${season}`)!.winners) won[groupOf(s.people[w])]++;
      for (const c of s.fixtureClubs) {
        const net = s.txns.filter((x) => x.clubId === c && x.day >= season * 364 && x.day < (season + 1) * 364 && !['transfer', 'prize', 'project'].includes(x.kind)).reduce((n, x) => n + x.amount, 0);
        money.clubSeasons++; money.deficitClubSeasons += +(net < 0); money.debtClubSeasons += +(s.clubs[c].cash < 0);
        shortages += coverageGaps(members(s, c, 'senior')).length;
      }
    }
    for (const c of s.fixtureClubs) { cash.push(s.clubs[c].cash / 1e8); seniorLevel.push(...members(s, c, 'senior').map(ovr)); }
    emergencies += s.emergencies.length;
    saveKB += JSON.stringify(s).length / 1024;
    // Pool players any club went on to register.
    // Those present at the start, and every later intake (ids beginning y).
    poolSigned += new Set(s.transfers.filter((x) => x.to && !x.from && (inPool.has(x.personId) || x.personId.startsWith('y'))).map((x) => x.personId)).size;
    // Graduates of clubs that built coaching, turning professional after it was built, and whether they played.
    for (const x of s.projects ?? []) {
      if (x.kind !== 'coaching') continue;
      for (const m of s.milestones.filter((m) => m.clubId === x.clubId && m.type === 'professional' && m.day >= x.day)) {
        homegrown.graduates++;
        homegrown.playedSeniorLeague += +s.people[m.personId].seasons.some((l) => l.clubId === x.clubId && l.apps > 0);
      }
    }
    for (const x of (s as { projects?: { kind: string; season: number }[] }).projects ?? []) { projects[x.kind] = (projects[x.kind] ?? 0) + 1; projects[`${x.kind}@${x.season < 2 ? '0-1' : x.season < 5 ? '2-4' : x.season < 10 ? '5-9' : '10+'}`] = (projects[`${x.kind}@${x.season < 2 ? '0-1' : x.season < 5 ? '2-4' : x.season < 10 ? '5-9' : '10+'}`] ?? 0) + 1; }
  }
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(keeper.map((k) => k[0])), my = mean(keeper.map((k) => k[1]));
  const cov = mean(keeper.map(([x, y]) => (x - mx) * (y - my)));
  const corr = cov / Math.sqrt(mean(keeper.map(([x]) => (x - mx) ** 2)) * mean(keeper.map(([, y]) => (y - my) ** 2)));
  const report = {
    label: process.env.LABEL ?? '', seeds: SEEDS, seasons: HORIZON,
    perMatch: { goals: round(t.goals / t.matches), shots: round(t.shots / t.matches), onTarget: round(t.onTarget / t.matches), saves: round(t.saves / t.matches) },
    conversion: round(t.goals / t.onTarget, 4), draws: round(t.draws / t.matches), homeWins: round(t.homeWins / t.matches),
    keeperSkillVsSaves: round(corr), listed, won, ...money, emergencies, shortages, failedDeals, resigned, undersized, largest,
    cashM: { min: round(Math.min(...cash), 1), median: round(median(cash), 1), max: round(Math.max(...cash), 1) },
    youthMinutesPerClubSeason: Math.round(mean(youthMinutes)), academyGainPerSeason: round(mean(academyGain)), seniorMedian: round(median(seniorLevel), 1), projects, homegrown,
    pool: { emptyRegionsPerOpening: round(openings.emptyRegions / openings.samples, 2), leadsPerOpening: round(openings.leads / openings.samples, 1), academyAgeLeadsPerOpening: round(openings.academyAgeLeads / openings.samples, 1), signedPerCareer: round(poolSigned / SEEDS.length, 1), saveKB: Math.round(saveKB / SEEDS.length) },
  };
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/measure-${report.label || 'run'}.json`, JSON.stringify(report, null, 1));
  expect(largest).toBeLessThanOrEqual(26);
  console.log(JSON.stringify(report));
});
