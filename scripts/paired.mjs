// Two arms of one career compared seed by seed. A rate over nobody is undefined, not nought, so that seed has no pair.
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
/** Percentage of `v` passing `test`; null when there is nobody to ask. */
export const rate = (v, test) => (v.length ? (100 * v.filter(test).length) / v.length : null);
/** Mean of `v`; null when it is empty. */
export const average = (v) => (v.length ? mean(v) : null);
/** `pairs` holds [game, trial] for each seed. Only seeds with both count, and `n` says how many did. */
export function paired(pairs) {
  const differences = pairs.map(([a, b]) => (a === null || b === null ? null : b - a)), diff = differences.filter((x) => x !== null), full = pairs.filter((_, i) => differences[i] !== null);
  const d = average(diff);
  return { game: average(full.map((x) => x[0])), trial: average(full.map((x) => x[1])), difference: d, n: diff.length, of: pairs.length, differences,
    twiceError: diff.length > 1 ? (2 * Math.sqrt(diff.reduce((t, x) => t + (x - d) ** 2, 0) / (diff.length - 1))) / Math.sqrt(diff.length) : null };
}
