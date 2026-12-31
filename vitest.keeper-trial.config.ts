// One change at a time to how computer clubs come by goalkeepers, tried on a copy of the code in memory. src/ is not
// touched and no other config loads this. Asked for in issue #1.
//   TRIAL=outfield (8241646814): with two fit permanent keepers, squad places up to 22 go to the thinnest outfield line.
//   TRIAL=promotion (8245109956): a 19-year-old third or later keeper is promoted if he has a route to minutes, judged
//   by tests/keeper-route.ts. Squad filling, renewal and everything else are as in the game.
//   TRIAL=promotion SEEDS=1,2 npx vitest run --config vitest.keeper-trial.config.ts
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const route = fileURLToPath(new URL('./tests/keeper-route.ts', import.meta.url));
const TRIALS: Record<string, { was: string; now: string; head?: string }> = {
  outfield: {
    was: `const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).sort(`,
    now: `const fitKeepers = squad().filter((p) => p.role === 'GK' && !p.temporary && p.injuredUntil <= s.day).length;
    const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).filter((l) => l !== 'GK' || clubId === s.userClub || fitKeepers < 2).sort(`,
  },
  promotion: {
    head: `import { noRoute } from ${JSON.stringify(route)};\n`,
    was: `!promoteError(s, p) && seniorPlaces(s, c) + 1 + keep <= SENIOR_MAX;`,
    now: `!promoteError(s, p) && seniorPlaces(s, c) + 1 + keep <= SENIOR_MAX && !noRoute(s, c, p);`,
  },
};
const name = process.env.TRIAL ?? '', trial = TRIALS[name];
if (!trial) throw new Error(`TRIAL must be one of ${Object.keys(TRIALS).join(', ')}`);

export default defineConfig({
  plugins: [{
    name: 'keeper-trial', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/sim/season.ts')) return null;
      if (code.split(trial.was).length !== 2) throw new Error('the rollover has changed: the trial no longer fits it');
      return `${trial.head ?? ''}globalThis.__keeperTrial = '${name}';\n${code.replace(trial.was, trial.now)}`;
    },
  }],
  // Vitest keeps transformed files between runs and does not notice that TRIAL has changed.
  test: { include: ['tests/keeper-trace.longrun.ts'], testTimeout: 3_600_000, env: { KEEPER_ARM: name }, fsModuleCache: false },
});
