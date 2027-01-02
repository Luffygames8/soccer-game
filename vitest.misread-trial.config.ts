// Clubs misreading academy records, tried on a copy of evidence.ts in memory. src/ is not touched and nothing else loads
// this. Asked for in issue #1 (8288898528): no second independent opinion, so it scales the one each club already holds
// of each man. In full, at strength K, the estimate moves by
//   K x staff x matches x (how much the record counts) x (how little senior football he has played) x that opinion (-1 to 1)
// where staff runs from 1 for the weakest department to 0.15 for the best, and matches is 1 up to 14, then falls with the
// square root of their number.
// Two things move with matches, and they pull apart. How unsure a club is of what the record says (staff x matches) never
// grows with more of them. How far the whole estimate moves also depends on how much the record counts, because a record
// that is hardly used can hardly mislead. So the move grows up to 14 matches and shrinks after: for the weakest staff with
// the strongest opinion at strength 12 it is 4.8 points at 8 matches, 6.5 at 14 and 5.4 at 42.
import { defineConfig } from 'vitest/config';

const WAS = `return { level: base + 0.5 * spread * (1.3 - 0.6 * y.quality) * (0.6 * bias + 0.4 * noise), spread, confidence };`;
const NOW = `const apps = f.academy?.apps ?? 0;
  const counts = apps / (apps + ACADEMY_RECORD.apps * (1.4 - 0.6 * y.quality));
  const senior = 1 - Math.min(1, f.minutes / 900);
  const misread = ((globalThis as { __misread?: number }).__misread ?? 0) * ((1 - y.quality) / 0.65) * Math.sqrt(14 / Math.max(14, apps)) * counts * senior * bias;
  return { level: base + 0.5 * spread * (1.3 - 0.6 * y.quality) * (0.6 * bias + 0.4 * noise) + misread, spread, confidence };`;

export default defineConfig({
  plugins: [{
    name: 'misread-trial', enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/src/sim/evidence.ts')) return null;
      if (code.split(WAS).length !== 2) throw new Error('evidence.ts has changed: the trial no longer fits it');
      return code.replace(WAS, NOW);
    },
  }],
  // Vitest keeps transformed files between runs.
  test: { include: ['tests/misread.longrun.ts'], testTimeout: 3_600_000, fsModuleCache: false },
});
