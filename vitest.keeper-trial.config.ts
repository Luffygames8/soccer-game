// One change at a time to how computer clubs come by goalkeepers, tried on a copy of the code in memory. src/ is not
// touched and no other config loads this. Asked for in issue #1.
//   TRIAL=outfield (8241646814): with two fit permanent keepers, squad places up to 22 go to the thinnest outfield line.
//   TRIAL=promotion (8245109956): a 19-year-old third or later keeper is promoted if he has a route to minutes, judged
//   by tests/keeper-route.ts. Squad filling, renewal and everything else are as in the game.
//   TRIAL=renewal (8256401827): a third or lower keeper's contract lapses where the club would renew it by choice and he
//   has no way to be even its second, by the same file. Squad filling and promotion are as in the game.
//   TRIAL=promotion SEEDS=1,2 npx vitest run --config vitest.keeper-trial.config.ts
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const route = fileURLToPath(new URL('./tests/keeper-route.ts', import.meta.url));
interface Change { file: string; was: string; now: string; head?: string }
const use = (name: string) => `import { ${name} } from ${JSON.stringify(route)};\n`;
const TRIALS: Record<string, Change[]> = {
  outfield: [{
    file: 'season',
    was: `const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).sort(`,
    now: `const fitKeepers = squad().filter((p) => p.role === 'GK' && !p.temporary && p.injuredUntil <= s.day).length;
    const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).filter((l) => l !== 'GK' || clubId === s.userClub || fitKeepers < 2).sort(`,
  }],
  promotion: [{
    file: 'season', head: use('noRoute'),
    was: `!promoteError(s, p) && seniorPlaces(s, c) + 1 + keep <= SENIOR_MAX;`,
    now: `!promoteError(s, p) && seniorPlaces(s, c) + 1 + keep <= SENIOR_MAX && !noRoute(s, c, p);`,
  }],
  renewal: [{
    file: 'season', head: use('lapses'),
    was: `(needed || (ovr(p) >= bar && room &&`,
    now: `(needed || (!lapses(s, c, p) && ovr(p) >= bar && room &&`,
  }, {
    // A club short of money decides after the turn of the season. What it must keep to be legal is decided further down, as in the game.
    file: 'planning', head: use('lapses'),
    was: `if (ovr(p) < bar || bill() + wage`,
    now: `if (lapses(s, clubId, p, true) || ovr(p) < bar || bill() + wage`,
  }],
};
const name = process.env.TRIAL ?? '', trial = TRIALS[name];
if (!trial) throw new Error(`TRIAL must be one of ${Object.keys(TRIALS).join(', ')}`);

export default defineConfig({
  plugins: [{
    name: 'keeper-trial', enforce: 'pre',
    transform(code, id) {
      const change = trial.find((x) => id.endsWith(`/src/sim/${x.file}.ts`));
      if (!change) return null;
      if (code.split(change.was).length !== 2) throw new Error(`${change.file}.ts has changed: the trial no longer fits it`);
      return `${change.head ?? ''}${change.file === 'season' ? `globalThis.__keeperTrial = '${name}';\n` : ''}${code.replace(change.was, change.now)}`;
    },
  }],
  // Vitest keeps transformed files between runs and does not notice that TRIAL has changed.
  test: { include: ['tests/keeper-trace.longrun.ts'], testTimeout: 3_600_000, env: { KEEPER_ARM: name }, fsModuleCache: false },
});
