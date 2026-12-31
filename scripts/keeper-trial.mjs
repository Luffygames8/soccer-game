// The game's own way of filling a squad beside the trial's, seed by seed, from the files tests/keeper-trace.longrun.ts
// writes under each config. Differences are trial minus game. Prints tables only.
//   node scripts/keeper-trial.mjs outfield | promotion | renewal
import { readFileSync, readdirSync } from 'node:fs';
import { matchedTiming, seasonsBeforeFour } from './keeper-timing.mjs';

const arm = process.argv[2] ?? 'outfield';

const seeds = readdirSync('test-output').map((f) => new RegExp(`^keeper-trace-(\\d+)-${arm}\\.json$`).exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const read = (seed, arm) => JSON.parse(readFileSync(`test-output/keeper-trace-${seed}${arm}.json`, 'utf8'));
const pairs = seeds.map((seed) => [read(seed, ''), read(seed, `-${arm}`)]);
if (!pairs.length) throw new Error(`no files for the ${arm} trial`);
const YEARS = pairs[0][0].years;
if (pairs.flat().some((r) => r.years !== YEARS) || pairs.some(([a, b]) => a.arm !== 'control' || b.arm !== arm)) throw new Error('these files are not from the same length of career, or not from these arms');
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

console.log(`seeds ${seeds.join(', ')}, ${YEARS} seasons, rules ${pairs[0][0].rules}, trial "${arm}": the game -> the trial, per career unless it says otherwise. "Give or take" is a 95% interval over ${seeds.length} seeds.`);
console.log('\n== Keepers');
for (const [a, b] of [[0, 4], [5, 9], [10, 19], [20, 29]].filter(([x]) => x < YEARS)) {
  line(`keepers a club, seasons ${a + 1}-${b + 1}`, (r) => mean(from(r, a, b).map((x) => x.keepers.length)), 2);
  line(`  clubs with four or more, %`, (r) => 100 * mean(from(r, a, b).map((x) => +(x.keepers.length >= 4))), 1);
}
line('clubs that ever had four, of 7', (r) => r.fourth.length, 2);
line(`seasons before first having four, every club, never counted as ${YEARS}`, (r) => mean(Object.values(seasonsBeforeFour(r))), 1);
line('  only among clubs that got there, so not the same clubs in each arm', (r) => mean(r.fourth.map((x) => x.season)), 1);
{
  const all = pairs.flatMap(([a, b]) => matchedTiming(a, b)), n = (g) => all.filter(g).length;
  console.log(`  ${all.length} matched clubs: later in the trial ${n((x) => x.gap > 0)}, same ${n((x) => !x.gap)}, sooner ${n((x) => x.gap < 0)}; never had four: game ${n((x) => x.game === YEARS)}, trial ${n((x) => x.trial === YEARS)}, both ${n((x) => x.game === YEARS && x.trial === YEARS)}`);
}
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

console.log('\n== Young keepers judged at 19');
/** Passed every test the game sets, with two better keepers ahead and no route by the trial's rule: promoted in the game, refused in the promotion trial. */
const blocked = (r) => r.graduates.filter((g) => g.role === 'GK' && g.season <= YEARS - 6 && g.noRoute && !g.before.length);
const third = (r) => r.graduates.filter((g) => g.role === 'GK' && g.season <= YEARS - 6 && g.ahead.length >= 2);
const share = (of, ok) => (r) => (of(r).length ? (100 * of(r).filter(ok).length) / of(r).length : 0);
line('third or later keepers judged', (r) => third(r).length, 1);
line('  promoted', (r) => third(r).filter((g) => g.promoted).length, 1);
line('no route by the rule', (r) => blocked(r).length, 1);
line('  still unsigned at the season start, so open to the manager', (r) => blocked(r).filter((g) => g.unsigned).length, 1);
line('  signed by some club within five seasons, %', share(blocked, (g) => g.next?.within5), 1);
line('  minutes over five seasons, each', (r) => mean(blocked(r).map((g) => g.minutes5)));
line('  reached 900 league minutes in a season within five, %', share(blocked, (g) => g.best5 >= 900), 1);
line('all keepers judged who reached 900', (r) => r.graduates.filter((g) => g.role === 'GK' && g.season <= YEARS - 6 && g.best5 >= 900).length, 1);
for (const [name, i] of [['game', 0], ['trial', 1]]) {
  const v = pairs.flatMap((x) => blocked(x[i])), t = (k) => v.filter(k).length;
  console.log(`  ${name}, all seeds: ${v.length} without a route; promoted ${t((g) => g.promoted)}; reached 900 at that club ${t((g) => g.bestOwn5 >= 900)}, anywhere ${t((g) => g.best5 >= 900)}; back at the same club that summer ${t((g) => g.next?.own && g.next.summer)}, at another ${t((g) => g.next && !g.next.own && g.next.summer)}; signed by another club within five seasons ${t((g) => !g.promoted && g.next?.within5)}, later ${t((g) => !g.promoted && g.next && !g.next.within5)}, never in the ${mean(v.map((g) => g.observed)).toFixed(0)} seasons each was followed on average (least ${Math.min(...v.map((g) => g.observed))}) ${t((g) => !g.promoted && !g.next)}`);
}

if (pairs[0][0].expiring) {
  console.log('\n== Keepers whose contracts were up, the club having cover without them');
  const choice = (r) => r.expiring.filter((e) => !e.needed && e.overBar && !e.tight), named = (r) => choice(r).filter((e) => e.lapse);
  line('decided by choice', (r) => choice(r).length, 1);
  line('  kept', (r) => choice(r).filter((e) => e.stayed).length, 1);
  line('named by the renewal rule', (r) => named(r).length, 1);
  line('  kept', (r) => named(r).filter((e) => e.stayed).length, 1);
  for (const [name, i] of [['game', 0], ['trial', 1]]) {
    const v = pairs.flatMap((x) => named(x[i])).filter((e) => e.season <= YEARS - 6), t = (k) => v.filter(k).length;
    console.log(`  ${name}, all seeds, five seasons to follow: ${v.length} named; kept ${t((e) => e.stayed)}; age ${f(mean(v.map((e) => e.age)), 1)}, ability ${f(mean(v.map((e) => e.ovr)), 1)}; minutes over five seasons ${f(mean(v.map((e) => e.minutes5)), 0)} each, some ${t((e) => e.minutes5 > 0)}; next club within five seasons ${t((e) => e.next?.within5)}`);
  }
}

console.log('\n== By whether the club ever had four in the game');
for (const [name, ever] of [['never crowded', false], ['crowded at some point', true]]) {
  const d = pairs.flatMap(([a, b]) => matchedTiming(a, b).filter((x) => (x.game < YEARS) === ever).map(({ club }) => {
    const m = (r, key) => mean(r.rows.filter((x) => x.club === club && x.season >= 5).map(key));
    return [(x) => x.keepers.length, (x) => x.u21 - x.u21Opening, (x) => x.squad, (x) => x.wages / 1e5].flatMap((k) => [m(a, k), m(b, k)]);
  }));
  const c = (i) => mean(d.map((x) => x[i]));
  console.log(`${name}: ${d.length} clubs, seasons 6 on: keepers ${f(c(0), 2)} -> ${f(c(1), 2)}; later cohorts' outfield U21 minutes ${f(c(2), 0)} -> ${f(c(3), 0)}; seniors ${f(c(4), 1)} -> ${f(c(5), 1)}; wages £k a week ${f(c(6), 1)} -> ${f(c(7), 1)}`);
}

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
if (pairs[0][0].world[0].freeKeepers !== undefined) {
  line('free agents of 21 or under at a season start', (r) => mean(r.world.map((w) => w.freeYoung)), 1);
  line('  of them goalkeepers', (r) => mean(r.world.map((w) => w.freeKeepers)), 1);
}
