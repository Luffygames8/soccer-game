// What became of the keepers a trial let go, over five seasons: who considered them, and why clubs passed. Reads the
// files tests/keeper-trace.longrun.ts writes. Prints tables only.
//   node scripts/keeper-follow.mjs promotion | renewal
import { readFileSync } from 'node:fs';

const arm = process.argv[2] ?? 'promotion', seeds = [1, 2, 3, 4, 5, 6, 7, 8];
const read = (seed, a) => JSON.parse(readFileSync(`test-output/keeper-trace-${seed}${a}.json`, 'utf8'));
const game = seeds.map((x) => read(x, '')), trial = seeds.map((x) => read(x, `-${arm}`)), YEARS = trial[0].years;
const sum = (v) => v.reduce((a, b) => a + b, 0), mean = (v) => (v.length ? sum(v) / v.length : NaN), f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const tally = (v) => Object.entries(v.reduce((t, x) => ({ ...t, [x]: (t[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
const say = (...x) => console.log(...x), share = (n, of) => `${n} of ${of} (${f((100 * n) / of, 0)}%)`;

if (arm === 'promotion') {
  const all = [...game, ...trial].map((r) => r.graduates.filter((g) => g.role === 'GK' && !g.before.length));
  for (const [name, v] of [['game', all.slice(0, 8).flat()], ['trial', all.slice(8).flat()]]) say(`${name}: passed the game's tests ${v.length}; refused by the rule as first run ${v.filter((g) => g.atFirst).length}, as corrected ${v.filter((g) => g.noRoute).length}; decisions changed ${v.filter((g) => g.atFirst !== g.noRoute).length}`);
}

const men = trial.flatMap((r) => r.followed.map((x) => ({ ...x, seed: r.seed })));
const full = men.filter((x) => x.observed >= 5);
say(`\n== ${men.length} let go; ${full.length} with five full seasons to follow. The rest were seen for ${tally(men.filter((x) => x.observed < 5).map((x) => x.observed))} (seasons, men)`);
const stops = (x) => Object.entries(x.stops).map(([k, n]) => [...k.split('|'), n]);
const count = (x, ...names) => sum(stops(x).filter(([, s]) => names.includes(s)).map(([, , n]) => n));
const LISTED = ['on the shortlist, not approached', 'approached'], RATED = (s) => s.startsWith('rated') || s.startsWith('not younger') || s === 'outside the top five' || LISTED.includes(s);
const step = (name, g) => say(`${name}: ${share(full.filter(g).length, full.length)}`);
step('could legally have been signed by some club on some day of business', (x) => x.eligible);
step('some club wanted a keeper while he was free', (x) => stops(x).some(([r]) => r !== '-'));
step('some club rated him against that need', (x) => stops(x).some(([, s]) => RATED(s)));
step('  passed every filter for one', (x) => count(x, 'outside the top five', ...LISTED));
step('  on a shortlist of five', (x) => count(x, ...LISTED));
step('  approached', (x) => count(x, 'approached'));
step('in the running when a club filled a place with a keeper at the turn of a season', (x) => x.cover.some((c) => c.rank));
step('  first choice there', (x) => x.cover.some((c) => c.rank === 1));
step('signed by a club within five seasons', (x) => x.next?.within5);
step('  signed later than that', (x) => x.next && !x.next.within5);
step('played league minutes within five seasons', (x) => x.minutes5);
step('the manager had a file on him when his club let him go', (x) => x.file);
for (let y = 0; y < 5; y++) step(`  at the start of season +${y + 1}`, (x) => x.fileLater[y]);
if (arm === 'promotion') { const lead = new Map(trial.flatMap((r) => r.graduates.map((g) => [`${r.seed}:${g.season}:${g.id}`, g.leader]))); step("named on the academy league's page in his last season", (x) => lead.get(`${x.seed}:${x.season}:${x.id}`)); }
for (let y = 0; y < 5; y++) say(`  at the start of season +${y + 1}: ${tally(full.map((x) => x.status[y]))}`);

say(`\n== Every meeting of one of them with a club on its day of business: ${sum(men.map((x) => x.visits))}, ${sum(men.map((x) => x.eligible))} of them legal`);
const meetings = men.flatMap((x) => stops(x)), total = {};
for (const [reason, stop, n] of meetings) { const k = `${stop}${reason === '-' ? '' : ` [${reason}]`}`; total[k] = (total[k] ?? 0) + n; }
for (const [k, n] of Object.entries(total).sort((a, b) => b[1] - a[1])) say(`  ${n}  ${k}`);
const judged = men.flatMap((x) => x.judged), real = men.flatMap((x) => x.real);
say(`club's estimate of him ${f(mean(judged))}, his ability ${f(mean(real))}, over ${judged.length} ratings; rated 50 or more ${share(judged.filter((x) => x >= 50).length, judged.length)}; his real ability would have met that need ${share(sum(men.map((x) => x.truly)), judged.length)}, at some point for ${share(full.filter((x) => x.truly).length, full.length)} men`);

const vac = trial.flatMap((r) => r.vacancies), open = vac.filter((v) => v.open);
say('\n== Places for keepers while at least one of them was free');
for (const how of ['window', 'cover', 'rebuild']) {
  const v = open.filter((x) => x.how === how), got = v.filter((x) => x.got);
  say(`${how}: ${v.length}, filled ${got.length}: from ${tally(got.map((x) => x.got.from))}; age ${f(mean(got.map((x) => x.got.age)))}, ability ${f(mean(got.map((x) => x.got.ovr)))}${how === 'window' ? `; wanted for ${tally(v.map((x) => x.reason))}` : ''}`);
}
const cover = men.flatMap((x) => x.cover);
say(`filling a place: ${cover.length} comparisons, in the running ${cover.filter((c) => c.rank).length}, first ${cover.filter((c) => c.rank === 1).length}, place on average ${f(mean(cover.filter((c) => c.rank).map((c) => c.rank)))} of ${f(mean(cover.filter((c) => c.rank).map((c) => c.of)))}; estimate ${f(mean(cover.map((c) => c.judged)))}; really better than the man chosen ${share(cover.filter((c) => c.real > c.chosen).length, cover.length)}`);

say('\n== The same man in both arms');
/** `kept` in the game against let go in the trial. `whole`: the two worlds were identical up to that day. */
const pairs = [];
game.forEach((g, i) => {
  const t = trial[i];
  const list = (r) => (arm === 'promotion' ? r.graduates.filter((x) => x.role === 'GK') : r.expiring);
  const then = new Map(list(g).map((x) => [`${x.season}:${x.id}`, x]));
  for (const x of list(t)) {
    if (!t.followed.some((y) => y.id === x.id && y.season === x.season)) continue;
    const y = then.get(`${x.season}:${x.id}`);
    if (!y || y.club !== x.club) continue;
    pairs.push({ seed: t.seed, whole: g.digest[x.season] === t.digest[x.season], same: y.ovr === x.ovr && JSON.stringify(y.ahead) === JSON.stringify(x.ahead), kept: arm === 'promotion' ? y.promoted : y.stayed, observed: x.observed, game: y, trial: x });
  }
});
const row = (name, v) => { const w = v.filter((p) => p.observed >= 5 && p.kept); say(`${name}: ${v.length}; kept in the game with five seasons to follow ${w.length}${w.length ? `; minutes over five seasons ${f(mean(w.map((p) => p.game.minutes5)), 0)} in the game, ${f(mean(w.map((p) => p.trial.minutes5)), 0)} in the trial; any minutes ${w.filter((p) => p.game.minutes5).length} and ${w.filter((p) => p.trial.minutes5).length}; a 900-minute season ${w.filter((p) => (p.game.best5 ?? 0) >= 900).length} and ${w.filter((p) => (p.trial.best5 ?? 0) >= 900).length}; each man's minutes in the game ${w.map((p) => p.game.minutes5).sort((a, b) => b - a).join(' ')}` : ''}`); };
row('identical worlds up to that day', pairs.filter((p) => p.whole));
row('same man, ability and keepers ahead, worlds already apart', pairs.filter((p) => !p.whole && p.same));
say(`let go in the trial, in some other position or not there in the game: ${men.length - pairs.filter((p) => p.whole || p.same).length}`);

if (arm === 'promotion') {
  const plain = game.flatMap((r) => r.graduates.filter((g) => g.role === 'GK' && !g.promoted && g.observed >= 5));
  say(`\nfor scale, 19-year-old keepers the unchanged game turns away: ${plain.length}, ability ${f(mean(plain.map((g) => g.ovr)))}; signed within five seasons ${plain.filter((g) => g.next?.within5).length}; any minutes ${plain.filter((g) => g.minutes5).length}`);
}
