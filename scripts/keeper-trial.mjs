// The game's own way of filling a squad beside the trial's, seed by seed, from the files tests/keeper-trace.longrun.ts
// writes under each config. Differences are trial minus game. Prints tables only.
import { readFileSync, readdirSync } from 'node:fs';

const seeds = readdirSync('test-output').map((f) => /^keeper-trace-(\d+)-outfield\.json$/.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const read = (seed, arm) => JSON.parse(readFileSync(`test-output/keeper-trace-${seed}${arm}.json`, 'utf8'));
const pairs = seeds.map((seed) => [read(seed, ''), read(seed, '-outfield')]);
const YEARS = pairs[0][0].years;
const sum = (v) => v.reduce((a, b) => a + b, 0), mean = (v) => (v.length ? sum(v) / v.length : NaN);
const f = (v, d) => (Object.is(Math.round(v * 10 ** d), -0) ? 0 : v).toFixed(d);
/** Both arms averaged over seeds, and the difference in each world. */
const line = (name, of, d = 0) => {
  const v = pairs.map(([a, b]) => [of(a), of(b)]);
  const gap = v.map(([a, b]) => b - a), sd = Math.sqrt(sum(gap.map((g) => (g - mean(gap)) ** 2)) / (gap.length - 1));
  console.log(`${name}: ${f(mean(v.map((x) => x[0])), d)} -> ${f(mean(v.map((x) => x[1])), d)}, difference ${f(mean(gap), d)} (give or take ${f((2.36 * sd) / Math.sqrt(gap.length), d)}); by seed ${gap.map((g) => f(g, d)).join(', ')}`);
};
const from = (r, a, b = YEARS - 1) => r.rows.filter((x) => x.season >= a && x.season <= b);
const clubs = (r) => [...new Set(r.rows.map((x) => x.club))];
/** Times a club went from three or fewer to four or more between one season start and the next. */
const episodes = (r) => clubs(r).map((c) => r.rows.filter((x) => x.club === c).sort((a, b) => a.season - b.season)).map((v) => v.filter((x, i) => i && x.keepers.length >= 4 && v[i - 1].keepers.length < 4).length);
const grown = (r, role = false) => r.graduates.filter((g) => (g.role === 'GK') === role);
const told = (r) => grown(r).filter((g) => g.season <= YEARS - 6);
const world = (k) => (r) => sum(r.world.map((w) => w[k]));

console.log(`seeds ${seeds.join(', ')}, ${YEARS} seasons, rules ${pairs[0][0].rules}: the game -> the trial, per career unless it says otherwise. "Give or take" is a 95% interval over ${seeds.length} seeds.`);
console.log('\n== Keepers');
for (const [a, b] of [[0, 4], [5, 9], [10, 19], [20, 29]].filter(([x]) => x < YEARS)) {
  line(`keepers a club, seasons ${a + 1}-${b + 1}`, (r) => mean(from(r, a, b).map((x) => x.keepers.length)), 2);
  line(`  clubs with four or more, %`, (r) => 100 * mean(from(r, a, b).map((x) => +(x.keepers.length >= 4))), 1);
}
line('clubs that ever had four, of 7', (r) => r.fourth.length, 2);
line('season the first fourth came', (r) => mean(r.fourth.map((x) => x.season + 1)), 1);
line('times a club climbed to four or more', (r) => sum(episodes(r)), 1);
line('clubs that did so more than once', (r) => episodes(r).filter((n) => n > 1).length, 1);
const came = (r) => r.spells.filter((x) => x.route !== 'opening squad');
line('keeper arrivals', (r) => came(r).length, 1);
line('  to fill the squad', (r) => came(r).filter((x) => x.filled).length, 1);
line('    where the club had two already', (r) => came(r).filter((x) => x.filled?.keepers === 2).length, 1);
line('  promoted on ability at 19', (r) => came(r).filter((x) => x.route.startsWith('promoted on')).length, 1);
line('  bought from a club', (r) => came(r).filter((x) => x.route === 'bought from a club').length, 1);

console.log('\n== Cover');
line('club-seasons starting short of a legal squad', world('below'), 1);
line('club-seasons starting with fewer than 22', world('under22'), 1);
line('emergency signings by computer clubs', world('cover'), 1);
line('  of them goalkeepers', world('coverKeepers'), 1);
for (const l of ['DEF', 'MID', 'FWD']) line(`${l} seniors a club at the season start`, (r) => mean(r.world.map((w) => w.lines[l])), 2);
line('seniors a club', (r) => mean(r.rows.map((x) => x.squad)), 2);

console.log('\n== Young outfield players');
line('U21 minutes a club, all, seasons 6 on', (r) => mean(from(r, 5).map((x) => x.u21)));
line('  later cohorts only', (r) => mean(from(r, 5).map((x) => x.u21 - x.u21Opening)));
line('  later cohorts, seasons 6-10', (r) => mean(from(r, 5, 9).map((x) => x.u21 - x.u21Opening)));
line('  later cohorts, seasons 11-20', (r) => mean(from(r, 10, 19).map((x) => x.u21 - x.u21Opening)));
line('  later cohorts, seasons 21-30', (r) => mean(from(r, 20, 29).map((x) => x.u21 - x.u21Opening)));
line('own academy U21 minutes a club, seasons 6 on', (r) => mean(from(r, 5).map((x) => x.u21Graduates)));
line('academy players judged', (r) => told(r).length);
line('  promoted', (r) => told(r).filter((g) => g.promoted).length, 1);
line('  reached 900 league minutes in a season within five', (r) => told(r).filter((g) => g.best5 >= 900).length, 1);
line('    of later intakes', (r) => told(r).filter((g) => g.best5 >= 900 && !g.origin.startsWith('opening')).length, 1);
line('    at the club that raised them', (r) => told(r).filter((g) => g.bestOwn5 >= 900).length, 1);
line('  turned away by spare keepers', (r) => told(r).filter((g) => g.turnedAway).length, 1);

console.log('\n== Market and money');
line('sales between clubs', world('sales'), 1);
line('fees between clubs, £m', (r) => world('fees')(r) / 1e8, 1);
line('unattached players signed by computer clubs', world('fromPool'), 1);
line('mean computer club cash at the season end, £m', (r) => mean(r.world.flatMap((w) => w.cash)) / 1e8, 2);
line('mean senior wages a club, £k a week', (r) => mean(r.rows.map((x) => x.wages)) / 1e5, 1);
line('lowest computer club cash, £m', (r) => Math.min(...r.world.flatMap((w) => w.cash)) / 1e8, 2);
line('season ends with a computer club in debt', (r) => r.world.filter((w) => w.cash.some((c) => c < 0)).length);
line("season ends with the manager in debt", (r) => r.world.filter((w) => w.userCash < 0).length);
line('save size, MB', (r) => r.saveBytes / 1e6, 2);

console.log('\n== What the manager can scout');
line('unsigned names of 18 or under at a season start', (r) => mean(r.world.map((w) => w.names)), 1);
line('  worth a place, by their hidden ceiling', (r) => mean(r.world.map((w) => w.good)), 2);
line('  names taken by other clubs by the season end', (r) => mean(r.world.map((w) => w.namesLost)), 2);
line('  of those worth a place', (r) => mean(r.world.map((w) => w.goodLost)), 2);
