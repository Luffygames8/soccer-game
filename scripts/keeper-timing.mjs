/**
 * Seasons each computer club completed before it first had four permanent keepers, stopped at the length of the career.
 * A club that never had four counts the whole career, so no club drops out of a comparison.
 */
export function seasonsBeforeFour(run) {
  const first = new Map(run.fourth.map((x) => [x.club, x.season]));
  return Object.fromEntries([...new Set(run.rows.map((x) => x.club))].sort().map((c) => [c, Math.min(first.get(c) ?? run.years, run.years)]));
}

/** The same clubs in both arms, each with its difference: trial minus game. */
export function matchedTiming(game, trial) {
  const a = seasonsBeforeFour(game), b = seasonsBeforeFour(trial);
  if (Object.keys(a).join() !== Object.keys(b).join()) throw new Error('the arms do not have the same clubs');
  return Object.keys(a).map((club) => ({ club, game: a[club], trial: b[club], gap: b[club] - a[club] }));
}
