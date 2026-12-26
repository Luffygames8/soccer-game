// Measured, not asserted for balance: run with `npm run longrun`. SEASONS and SEEDS are fixed for comparison.
import { expect, test } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import { createCareer, dispatch, fullSeason, fullSeasonEnd, playMatch, settle } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { coverageGaps } from '../src/sim/generate';
import { members } from '../src/sim/squad';
import { ovr, age } from '../src/sim/ratings';

const SEEDS = [1, 2, 3];
const HORIZON = 25;

test('10 and 25 season careers', () => {
  const report: unknown[] = [];
  for (const seed of SEEDS) {
    let s = createCareer(seed), twin = createCareer(seed);
    const started = performance.now();
    const champions: Record<string, number> = {};
    let shortages = 0;
    for (let season = 1; season <= HORIZON; season++) {
      // Every state along the way must pass the same validation a reload applies.
      for (let round = 0; round < 14; round++) { s = playMatch(s); parseSave(serialize(s)); }
      s = fullSeasonEnd(s);
      parseSave(serialize(s));
      // The twin reloads from disk every season and must stay identical.
      if (season <= 10) twin = fullSeason(parseSave(serialize(twin)));
      if (season === 10) expect(serialize(twin)).toBe(serialize(s));
      const h = s.history.at(-1)!;
      champions[h.champion] = (champions[h.champion] ?? 0) + 1;
      for (const c of s.fixtureClubs) {
        shortages += coverageGaps(members(s, c, 'senior')).length;
        expect(members(s, c, 'senior').length).toBeLessThanOrEqual(26);
        expect(members(s, c, 'academy').length).toBeLessThanOrEqual(12);
        expect(Number.isFinite(s.clubs[c].cash)).toBe(true);
      }
      expect(s.history).toHaveLength(season);
      expect(new Set(s.inductions.map((i) => `${i.personId}:${i.clubId}`)).size).toBe(s.inductions.length);
      expect(new Set(s.awards.map((a) => a.id)).size).toBe(s.awards.length);
      if (season === 10 || season === HORIZON) {
        const seniors = s.fixtureClubs.flatMap((c) => members(s, c, 'senior'));
        const levels = seniors.map(ovr).sort((a, b) => a - b);
        const pct = (q: number) => Math.round(levels[Math.floor(q * (levels.length - 1))] * 10) / 10;
        report.push({
          seed, seasons: season, runtimeSeconds: Math.round((performance.now() - started) / 100) / 10,
          saveBytes: serialize(s).length, people: Object.keys(s.people).length, seniorAbility: { p10: pct(0.1), median: pct(0.5), p90: pct(0.9), max: pct(1) },
          meanSeniorAge: Math.round((seniors.reduce((t, p) => t + age(p, s.day), 0) / seniors.length) * 10) / 10,
          cashMillions: s.fixtureClubs.map((c) => Math.round(s.clubs[c].cash / 1e7) / 10), champions: { ...champions },
          awardWinnerRoles: s.awards.filter((a) => a.kind === 'player').flatMap((a) => a.winners.map((w) => s.people[w].role)).reduce<Record<string, number>>((m, r) => ({ ...m, [r]: (m[r] ?? 0) + 1 }), {}),
          seasonsWithoutAward: season - s.awards.filter((a) => a.kind === 'player' && a.winners.length).length,
          inductions: s.inductions.length, userInductions: s.inductions.filter((i) => i.clubId === s.userClub).length,
          emergencySignings: s.emergencies.length, rosterShortages: shortages,
        });
      }
    }
    expect(dispatch(settle(s), { type: 'play' }).error).toBeNull();
  }
  mkdirSync('test-output', { recursive: true });
  const env = { node: process.version, cpu: os.cpus()[0].model, cores: os.cpus().length, platform: `${os.platform()} ${os.arch()}` };
  writeFileSync('test-output/longrun.json', JSON.stringify({ env, report }, null, 2));
  console.log(JSON.stringify({ env, report }));
});
