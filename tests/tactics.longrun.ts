// What the approach and the last-half-hour plan are worth, on real squads: each of a club's 14 fixtures replayed
// many times with everything else the same. Measured and printed, not tuned.
// The figures in docs/MATCH_AND_CLUB_PROPOSALS.md used SEEDS=6 REPLAYS=300 (13 minutes); the defaults are a quick look.
//   npx vitest run --config vitest.longrun.config.ts tests/tactics.longrun.ts --disableConsoleIntercept
import { expect, test } from 'vitest';
import { createCareer, fullSeason } from './helpers';
import { autoLineup } from '../src/sim/squad';
import { simulate } from '../src/sim/match';
import type { Approach } from '../src/sim/rules';
import type { GameState, MatchPlan } from '../src/sim/types';

const SEEDS = Array.from({ length: Number(process.env.SEEDS ?? 2) }, (_, i) => 41 + i);
const REPLAYS = Number(process.env.REPLAYS ?? 100);
type Arm = { name: string; approach: Approach; plan?: MatchPlan };
const ARMS: Arm[] = [
  { name: 'balanced', approach: 'balanced' }, { name: 'attack', approach: 'attack' }, { name: 'defend', approach: 'defend' },
  { name: 'balanced, chase and protect', approach: 'balanced', plan: { behind: 'attack', ahead: 'defend' } },
  { name: 'balanced, chase only', approach: 'balanced', plan: { behind: 'attack' } },
  { name: 'attack, protect a lead', approach: 'attack', plan: { ahead: 'defend' } },
  { name: 'balanced, the wrong way round', approach: 'balanced', plan: { behind: 'defend', ahead: 'attack' } },
];

test('approach and match plan', () => {
  const total: Record<string, Record<string, { points: number; squares: number; n: number; gf: number; ga: number }>> = {};
  for (const seed of SEEDS) {
    // An opening season and one a few years in, so squads are not all freshly made.
    let s: GameState = createCareer(seed);
    for (const years of [0, 2]) {
      for (let i = 0; i < years; i++) s = fullSeason(s);
      const xis = Object.fromEntries(s.fixtureClubs.map((c) => [c, autoLineup(s, c) as string[]]));
      if (Object.values(xis).some((x) => x.includes(null as never))) continue;
      const strong = [...s.fixtureClubs].sort((a, b) => s.clubs[b].strength - s.clubs[a].strength || a.localeCompare(b));
      for (const [group, club] of [['strongest club', strong[0]], ['middle club', strong[3]], ['weakest club', strong[7]]] as const) {
        for (const arm of ARMS) {
          const t = ((total[group] ??= {})[arm.name] ??= { points: 0, squares: 0, n: 0, gf: 0, ga: 0 });
          const world = { ...s, clubs: { ...s.clubs, [club]: { ...s.clubs[club], approach: arm.approach, plan: arm.plan } } };
          for (const f of s.fixtures.filter((x) => x.season === s.season && !x.result && (x.home === club || x.away === club))) for (let k = 0; k < REPLAYS; k++) {
            const r = simulate(world, { ...f, id: `${f.id}#${k}` }, xis);
            const [us, them] = f.home === club ? [r.home.goals, r.away.goals] : [r.away.goals, r.home.goals];
            const p = us > them ? 3 : us === them ? 1 : 0;
            t.points += p; t.squares += p * p; t.n++; t.gf += us; t.ga += them;
          }
        }
      }
    }
  }
  const out: string[] = [`points per 14-match season; seeds ${SEEDS[0]}-${SEEDS.at(-1)}, ${REPLAYS} replays a fixture, rivals balanced`];
  for (const [group, arms] of Object.entries(total)) {
    out.push(group);
    for (const [name, t] of Object.entries(arms)) {
      const mean = t.points / t.n, se = Math.sqrt((t.squares / t.n - mean ** 2) / t.n);
      out.push(`  ${name.padEnd(32)} ${(14 * mean).toFixed(2)} ± ${(14 * se).toFixed(2)}   goals ${(t.gf / t.n).toFixed(2)}-${(t.ga / t.n).toFixed(2)}`);
      expect(t.n).toBeGreaterThan(0);
    }
  }
  console.log(out.join('\n'));
});
