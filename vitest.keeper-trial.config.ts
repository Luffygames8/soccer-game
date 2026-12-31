// One change to how computer clubs fill a squad, tried on a copy of the code in memory. src/ is not touched and no
// other config loads this. From issue #1, 8241646814: with two fit permanent keepers, the places up to 22 go to the
// thinnest outfield line instead of a third keeper. Everything else, cover for a short line included, is as in the game.
//   SEEDS=1,2 npx vitest run --config vitest.keeper-trial.config.ts
import { defineConfig } from 'vitest/config';

const WAS = `const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).sort(`;
const NOW = `const fitKeepers = squad().filter((p) => p.role === 'GK' && !p.temporary && p.injuredUntil <= s.day).length;
    const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).filter((l) => l !== 'GK' || clubId === s.userClub || fitKeepers < 2).sort(`;

export default defineConfig({
  plugins: [{
    name: 'keeper-trial', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/sim/season.ts')) return null;
      if (code.split(WAS).length !== 2) throw new Error('coverSquad has changed: the trial no longer fits it');
      return `globalThis.__keeperTrial = 'outfield';\n${code.replace(WAS, NOW)}`;
    },
  }],
  test: { include: ['tests/keeper-trace.longrun.ts'], testTimeout: 3_600_000 },
});
