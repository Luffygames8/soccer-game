// Adds up test-output/keeper-trace-<seed>.json, written by tests/keeper-trace.longrun.ts. Prints tables only.
// `node scripts/keeper-trace.mjs outfield` does the same for the trial arm (vitest.keeper-trial.config.ts);
// scripts/keeper-trial.mjs sets the two side by side.
import { readFileSync, readdirSync } from 'node:fs';

const dir = 'test-output';
const runs = readdirSync(dir).filter((f) => new RegExp(`^keeper-trace-\\d+${process.argv[2] ? `-${process.argv[2]}` : ''}\\.json$`).test(f)).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))).sort((a, b) => a.seed - b.seed);
const YEARS = runs[0].years;
const all = (k) => runs.flatMap((r) => r[k].map((x) => ({ ...x, seed: r.seed })));
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}% (${a} of ${b})` : '-');
const tally = (v) => Object.entries(v.reduce((t, x) => ({ ...t, [x]: (t[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
const say = (...x) => console.log(...x);
const blocks = [[0, 4], [5, 9], [10, 19], [20, 29]].filter(([a]) => a < YEARS);

const rows = all('rows'), spells = all('spells'), fourth = all('fourth'), ends = all('ends'), grads = all('graduates');
const id = (x) => `${x.seed}:${x.club}`;
const clubs = [...new Set(rows.map(id))];
say(`seeds ${runs.map((r) => r.seed).join(', ')}, ${YEARS} seasons, rules ${runs[0].rules}, ${clubs.length} club careers`);

say('\n== First fourth permanent keeper');
say(`clubs that ever had four: ${fourth.length} of ${clubs.length}; season (0 = first) ${tally(fourth.map((x) => `${Math.floor(x.season / 5) * 5}-${Math.floor(x.season / 5) * 5 + 4}`))}; at rollover ${fourth.filter((x) => x.inSeason === 0).length}, in season ${fourth.filter((x) => x.inSeason > 0).length}`);
say('arrivals that made four:', tally(fourth.map((x) => x.arrived.map((a) => a.route + (a.want ? ` (${a.want})` : '')).sort().join(' + '))));
say('all four or more, by way in:', tally(fourth.flatMap((x) => x.keepers.map((k) => k.route))));
say('all four or more, by first origin:', tally(fourth.flatMap((x) => x.keepers.map((k) => k.origin))));
const four = fourth.flatMap((x) => x.keepers.map((k, i) => ({ ...k, rank: i + 1 })));
for (const r of [1, 2, 3, 4]) { const k = four.filter((x) => x.rank === r); say(`  keeper ${r}: age ${f(mean(k.map((x) => x.age)))}, ability ${f(mean(k.map((x) => x.ovr)))}, renewed at least once ${pct(k.filter((x) => x.renewals).length, k.length)}, seasons there ${f(mean(k.map((x) => x.here)))}, minutes last season ${f(mean(k.map((x) => x.lastSeason)), 0)}`); }
say(`clubs where at least one of the four had been renewed: ${fourth.filter((x) => x.keepers.some((k) => k.renewals)).length}; where one ranked third or lower had: ${fourth.filter((x) => x.keepers.slice(2).some((k) => k.renewals)).length}`);
say(`squad size at that moment ${f(mean(fourth.map((x) => x.squad)))}`);

say('\n== Every keeper arrival after the opening squads');
const came = spells.filter((x) => x.route !== 'opening squad');
for (const n of ['any', 2, 3]) {
  const v = n === 'any' ? came : came.filter((x) => (n === 3 ? x.before >= 3 : x.before === n));
  say(`${n === 'any' ? 'all' : n === 3 ? 'club already had three or more' : 'club already had two'}: ${v.length}: ${tally(v.map((x) => x.route + (x.want ? ` (${x.want})` : '')))}`);
}
const fill = came.filter((x) => x.filled);
say(`brought in to fill the squad: ${fill.length}, club then had keepers: ${tally(fill.map((x) => x.filled.keepers))}; ability ${f(mean(fill.map((x) => x.ovr)))}`);

say('\n== Contracts running out, by place among the club\'s keepers');
for (const r of [1, 2, 3, 4]) { const v = ends.filter((x) => (r === 4 ? x.rank >= 4 : x.rank === r)); say(`  ${r === 4 ? '4 or lower' : r}: renewed ${pct(v.filter((x) => x.kept).length, v.length)}, age ${f(mean(v.map((x) => x.age)))}`); }

say('\n== Keepers by season');
const at = (v, [a, b]) => v.filter((x) => x.season >= a && x.season <= b);
for (const b of blocks) {
  const v = at(rows, b), k = v.flatMap((x) => x.keepers.map((y, i) => ({ ...y, rank: i + 1 })));
  const by = (r) => k.filter((x) => (r === 4 ? x.rank >= 4 : x.rank === r));
  say(`seasons ${b[0] + 1}-${b[1] + 1}: ${f(mean(v.map((x) => x.keepers.length)), 2)} a club, four or more ${pct(v.filter((x) => x.keepers.length >= 4).length, v.length)}; minutes / age by place: ${[1, 2, 3, 4].map((r) => `${r}${r === 4 ? '+' : ''} ${f(mean(by(r).map((x) => x.minutes)), 0)} / ${f(mean(by(r).map((x) => x.age)))}`).join('; ')}; idle all season ${pct(k.filter((x) => !x.minutes).length, k.length)}`);
}

say('\n== Room and youth, all clubs');
for (const b of blocks) {
  const v = at(rows, b);
  say(`seasons ${b[0] + 1}-${b[1] + 1}: seniors ${f(mean(v.map((x) => x.squad)))}, empty places ${f(mean(v.map((x) => x.empty)), 2)}, full squads ${pct(v.filter((x) => x.empty <= 0).length, v.length)}, outfield seniors with no minutes ${f(mean(v.map((x) => x.idleOutfield)))}, outfield U21 minutes a club ${f(mean(v.map((x) => x.u21)), 0)} (opening cohort ${f(mean(v.map((x) => x.u21Opening)), 0)}, own academy ${f(mean(v.map((x) => x.u21Graduates)), 0)}), U21 used ${f(mean(v.map((x) => x.u21Players)))}`);
}

say('\n== Same season, clubs with four or more keepers against the rest');
/** Within one seed and season, so the world's age is held still. */
const compare = (key) => {
  const d = [];
  for (const r of runs) {
    const mine = [];
    for (let y = 5; y < YEARS; y++) {
      const v = r.rows.filter((x) => x.season === y), a = v.filter((x) => x.keepers.length >= 4), b = v.filter((x) => x.keepers.length < 4);
      if (a.length && b.length) mine.push(mean(a.map(key)) - mean(b.map(key)));
    }
    d.push(mean(mine));
  }
  return `${f(mean(d), 2)} (by seed ${d.map((x) => f(x, 1)).join(', ')})`;
};
say('outfield U21 minutes:', compare((x) => x.u21));
say('own academy U21 minutes:', compare((x) => x.u21Graduates));
say('empty places:', compare((x) => x.empty));
say('seniors:', compare((x) => x.squad));
say('outfield seniors with no minutes:', compare((x) => x.idleOutfield));

say('\n== Clubs that stay crowded against those that clear it');
/** An episode opens at the first season start with four or more. Cleared: three or fewer at some start within five seasons. */
const FOLLOW = 5, kinds = { cleared: [], crowded: [], untold: [] };
for (const c of clubs) {
  const v = rows.filter((x) => id(x) === c).sort((a, b) => a.season - b.season);
  const first = v.findIndex((x) => x.keepers.length >= 4);
  if (first < 0) continue;
  const next = v.slice(first + 1, first + 1 + FOLLOW), clear = next.findIndex((x) => x.keepers.length <= 3);
  (clear >= 0 ? kinds.cleared : next.length < FOLLOW ? kinds.untold : kinds.crowded).push({ c, start: v[first], next, clear: clear + 1, before: v.slice(Math.max(0, first - 3), first), later: v.slice(first) });
}
for (const [k, v] of Object.entries(kinds)) {
  say(`${k}: ${v.length}${v.length ? `, began season ${f(mean(v.map((x) => x.start.season + 1)))}, keepers' age by place ${[0, 1, 2, 3].map((i) => f(mean(v.map((x) => x.start.keepers[i].age)))).join(' / ')}, ability ${[0, 1, 2, 3].map((i) => f(mean(v.map((x) => x.start.keepers[i].ovr)))).join(' / ')}` : ''}`);
  if (!v.length) continue;
  if (k === 'cleared') say(`  seasons to clear ${f(mean(v.map((x) => x.clear)))}; four or more again later ${v.filter((x) => x.later.slice(x.clear).some((y) => y.keepers.length >= 4)).length}`);
  const span = v.flatMap((x) => x.next);
  if (!span.length) continue;
  say(`  next five seasons: keepers ${f(mean(span.map((x) => x.keepers.length)), 2)}, empty places ${f(mean(span.map((x) => x.empty)), 2)}, outfield U21 minutes ${f(mean(span.map((x) => x.u21)), 0)} (three seasons before ${f(mean(v.flatMap((x) => x.before.map((y) => y.u21))), 0)}; same seasons at that world's other clubs ${f(mean(v.flatMap((x) => x.next.flatMap((y) => rows.filter((z) => z.seed === y.seed && z.season === y.season && z.club !== y.club).map((z) => z.u21)))), 0)})`);
  const young = v.flatMap((x) => grads.filter((g) => id(g) === x.c && g.role !== 'GK' && g.season >= x.start.season && g.season < x.start.season + FOLLOW && g.season <= YEARS - 6));
  say(`  outfield academy players judged in those seasons: promoted ${pct(young.filter((g) => g.promoted).length, young.length)}, 900 league minutes within five ${pct(young.filter((g) => g.best5 >= 900).length, young.length)}, turned away by spare keepers ${pct(young.filter((g) => g.turnedAway).length, young.length)}`);
  const left = v.flatMap((x) => { const ids = new Set(x.start.keepers.map((y) => y.id)); return spells.filter((y) => id(y) === x.c && ids.has(y.id) && y.end !== null && y.end > x.start.season && y.end <= x.start.season + FOLLOW); });
  const joined = v.flatMap((x) => came.filter((y) => id(y) === x.c && y.season > x.start.season && y.season <= x.start.season + FOLLOW));
  say(`  per club over those five seasons: keepers who left ${f(left.length / v.length)} (${tally(left.map((y) => y.exit))}); who arrived ${f(joined.length / v.length)} (${tally(joined.map((y) => y.route))})`);
}

say('\n== Academy players judged at 19');
const told = grads.filter((x) => x.season <= YEARS - 6);
const cohort = (x) => (x.origin.startsWith('opening') ? 'opening academy' : 'later intakes');
for (const [name, pick] of [['outfield', (x) => x.role !== 'GK'], ['keepers', (x) => x.role === 'GK']]) for (const c of ['opening academy', 'later intakes']) {
  const v = told.filter((x) => pick(x) && cohort(x) === c);
  say(`${name}, ${c}: ${v.length}; reached the bar ${pct(v.filter((x) => x.reached).length, v.length)}; promoted ${pct(v.filter((x) => x.promoted).length, v.length)}; 900 league minutes in a season within five ${pct(v.filter((x) => x.best5 >= 900).length, v.length)}, at that club ${pct(v.filter((x) => x.bestOwn5 >= 900).length, v.length)}`);
}
for (const b of blocks) { const v = told.filter((x) => x.role !== 'GK' && x.season >= b[0] && x.season <= b[1]); say(`  outfield judged after seasons ${b[0] + 1}-${b[1] + 1}: promoted ${pct(v.filter((x) => x.promoted).length, v.length)}; 900 minutes ${pct(v.filter((x) => x.best5 >= 900).length, v.length)}; 900 minutes at that club ${pct(v.filter((x) => x.bestOwn5 >= 900).length, v.length)}`); }
for (const k of ['2 or fewer', 3, '4 or more']) { const v = told.filter((x) => x.role !== 'GK' && x.season >= 5 && (k === 3 ? x.keepers === 3 : k === '4 or more' ? x.keepers >= 4 : x.keepers <= 2)); say(`  outfield, club then had ${k} keepers: promoted ${pct(v.filter((x) => x.promoted).length, v.length)}; 900 minutes ${pct(v.filter((x) => x.best5 >= 900).length, v.length)}; spare keepers raise the bar by ${f(mean(v.filter((x) => x.barWithoutSpare > 0).map((x) => x.bar - x.barWithoutSpare)), 2)}, and hold it up at all ${pct(v.filter((x) => x.bar > 0 && x.barWithoutSpare === 0).length, v.length)}`); }
const out = grads.filter((x) => x.role !== 'GK' && !x.promoted);
const held = out.filter((x) => x.turnedAway);
const why = (v) => tally(v.map((x) => x.before.join(' + ')));
say(`outfield refused: ${out.length}, by every reason that applied: ${why(out)}`);
say(`  of them, would have been taken on a copy without the spare keepers: ${held.length}, refused for: ${why(held)}; no bar at all without the spares (17 or fewer left): ${held.filter((x) => x.barWithoutSpare === 0).length}; with those turned away before them taken too: ${out.filter((x) => x.turnedAwayTogether).length}`);
const was = out.filter((x) => (x.before.includes('threshold') && !x.after.includes('threshold')) || (x.reached && x.keepers >= 3));
say(`  the first version of this count: ${was.length}, of which still refused without the spares: ${was.filter((x) => x.after.length).length} (${tally(was.filter((x) => x.after.length).map((x) => x.after.join(' + ')))})`);
say(`  by season block: ${blocks.map((b) => `${b[0] + 1}-${b[1] + 1}: ${at(held, b).length}`).join(', ')}; their ability ${f(mean(held.map((x) => x.ovr)))}; reached 900 elsewhere within five ${pct(held.filter((x) => x.season <= YEARS - 6 && x.best5 >= 900).length, held.filter((x) => x.season <= YEARS - 6).length)}`);
/** What a place is worth to someone like them: players promoted from just above the bar. */
const near = told.filter((x) => x.role !== 'GK' && x.promoted && x.ovr + x.nudge < x.bar + 3);
const early = held.filter((x) => x.season <= YEARS - 6);
say(`  of ${told.filter((x) => x.role !== 'GK').length} judged with five seasons to follow, turned away by spare keepers ${early.length} (${why(early)}), taken together ${early.filter((x) => x.turnedAwayTogether).length}; players promoted within 3 of the bar reached 900 minutes ${pct(near.filter((x) => x.best5 >= 900).length, near.length)}`);
const u21 = (v) => mean(v.map((x) => x.u21));
say(`  crowded club-seasons from season 6: ${pct(rows.filter((x) => x.season >= 5 && x.keepers.length >= 4).length, rows.filter((x) => x.season >= 5).length)}; U21 outfield minutes there ${f(u21(rows.filter((x) => x.season >= 5 && x.keepers.length >= 4)), 0)}, elsewhere ${f(u21(rows.filter((x) => x.season >= 5 && x.keepers.length < 4)), 0)}`);
