// Measured, not asserted: the effect of one season of coaching on the very same prospects. The career is
// forked at a season opening; one copy trains the named players as usual, the other with the bonus set to
// nothing. Both then run on with coaching's effect off, so only that season differs. npm run longrun -- cohort
import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, fullSeasonEnd, must, playMatch, playSeason } from './helpers';
import { placesOf } from '../src/sim/coaching';
import { COACHING } from '../src/sim/rules';
import { ovr } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '21,22,23,24,25,26,27,28').split(',').map(Number);
const FORKS = [1, 4, 7];
const FOLLOW = 4;

test('coaching cohorts, switched on and off', () => {
  const bonus = COACHING.bonus;
  const arm = () => ({ players: 0, ovrGain: 0, minutes: 0, debuts: 0, promotions: 0 });
  const total = { on: arm(), off: arm() };
  let differing = 0;
  for (const seed of SEEDS) {
    let s: GameState = must(createCareer(seed), { type: 'project', kind: 'coaching' });
    for (let season = 0; season <= Math.max(...FORKS); season++) {
      if (FORKS.includes(season)) {
        const opening = s;
        const run = (effect: number) => {
          let t = structuredClone(opening);
          const cohort = new Map<string, number>();
          COACHING.bonus = effect;
          t = playSeason(t);
          for (const c of t.fixtureClubs) for (const x of placesOf(t, c).filter((x) => x.started)) cohort.set(x.personId, ovr(opening.people[x.personId]));
          COACHING.bonus = 0;
          const gain = new Map([...cohort].map(([id, was]) => [id, ovr(t.people[id]) - was]));
          t = fullSeasonEnd(t);
          for (let i = 1; i < FOLLOW; i++) t = fullSeasonEnd(playSeason(t));
          COACHING.bonus = bonus;
          return new Map([...cohort.keys()].map((id) => {
            const lines = t.people[id].seasons.filter((l) => l.season >= season);
            return [id, { gain: gain.get(id)!, minutes: lines.reduce((n, l) => n + l.minutes, 0), debut: +lines.some((l) => l.apps > 0),
              pro: +t.milestones.some((m) => m.personId === id && m.type === 'professional') }];
          }));
        };
        const on = run(bonus), off = run(0);
        for (const [name, result] of [['on', on], ['off', off]] as const) {
          for (const [id, x] of result) {
            if (!on.has(id) || !off.has(id)) continue;
            const a = total[name];
            a.players++; a.ovrGain += x.gain; a.minutes += x.minutes; a.debuts += x.debut; a.promotions += x.pro;
          }
        }
        for (const [id, x] of on) { const y = off.get(id); if (y && (x.minutes !== y.minutes || x.pro !== y.pro)) differing++; }
      }
      for (let i = 0; i < 14; i++) s = playMatch(s);
      s = fullSeasonEnd(s);
    }
  }
  mkdirSync('test-output', { recursive: true });
  const report = { seeds: SEEDS, forks: FORKS, followSeasons: FOLLOW, ...total, playersWhoseCareerDiffered: differing };
  writeFileSync('test-output/cohort.json', JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report));
});
