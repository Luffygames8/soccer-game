// Tables for the misreading trial, from the files tests/misread.longrun.ts writes.
//   node scripts/misread.mjs calibrate 11,12,..    |    node scripts/misread.mjs compare 1,2,..
import { readFileSync } from 'node:fs';
const [mode, list] = process.argv.slice(2), seeds = list.split(',').map(Number);
const read = (name) => seeds.map((x) => JSON.parse(readFileSync(`test-output/${name}-${x}.json`, 'utf8')));
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN), f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const sd = (v) => { const m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))); };
const corr = (a, b) => { const x = mean(a), y = mean(b); return mean(a.map((v, i) => (v - x) * (b[i] - y))) / (sd(a) * sd(b)); };
const line = (name, ...v) => console.log(String(name).padEnd(44), ...v.map((x) => String(x).padStart(13)));
const graduate = (r) => r.clubs.length && r.senior === 0 && r.academyApps >= 8;
const STAFF = { 'weaker staff (under 0.53)': [0, 0.53], 'middling': [0.53, 0.72], 'better staff (0.72 and over)': [0.72, 1] };
/** How the clubs judged these men just after release. `view` is which way of judging, in the order the run asked. */
function quality(men, view) {
  const k = 2 + 2 * view, looks = men.flatMap((m) => m.clubs.map((c) => ({ q: c[0], est: c[k], real: m.real })));
  const of = (v) => { const weak = v.filter((x) => x.real < 50), good = v.filter((x) => x.real >= 58), rated = v.filter((x) => x.est >= 50);
    return { corr: corr(v.map((x) => x.est), v.map((x) => x.real)), miss: mean(v.map((x) => Math.abs(x.est - x.real))), weak: 100 * mean(weak.map((x) => +(x.est >= 50))), disappoint: 100 * mean(rated.map((x) => +(x.real < 50))), missed: 100 * mean(good.map((x) => +(x.est < 50))) }; };
  return { disagree: mean(men.map((m) => sd(m.clubs.map((c) => c[k])))), all: of(looks), staff: Object.values(STAFF).map(([a, b]) => of(looks.filter((x) => x.q >= a && x.q < b))) };
}
const show = (q) => [f(q.corr, 2), f(q.miss), `${f(q.weak)}%`, `${f(q.disappoint)}%`, `${f(q.missed)}%`];
const HEAD = ['correlation', 'average miss', 'weak rated 50+', 'rated, <50', 'good missed'];

if (mode === 'calibrate') {
  const runs = read('misread-calibrate'), men = runs.flatMap((r) => r.rows.filter(graduate));
  console.log(`${men.length} released graduates, judged at each strength`);
  line('strength', 'disagreement', ...HEAD);
  runs[0].ladder.forEach((k, i) => { const q = quality(men, i); line(k, f(q.disagree, 2), ...show(q.all)); Object.keys(STAFF).forEach((n, j) => line(`  ${n}`, '', ...show(q.staff[j]))); });
} else {
  const runs = read('misread'), ARMS = ['game', 'trial'];
  console.log(`== Judgement, on the same men in the game's own worlds. Strength ${runs[0].strength}`);
  const men = runs.flatMap((r) => r.game.rows.filter(graduate));
  line('', 'disagreement', ...HEAD);
  ARMS.forEach((a, i) => { const q = quality(men, i); line(a, f(q.disagree, 2), ...show(q.all)); Object.keys(STAFF).forEach((n, j) => line(`  ${n}`, '', ...show(q.staff[j]))); });
  const by = (name, get, d = 1) => { const v = runs.map((r) => ARMS.map((a) => get(r[a], a))), diff = v.map(([a, b]) => b - a); line(name, f(mean(v.map((x) => x[0])), d), f(mean(v.map((x) => x[1])), d), f(mean(diff), d), `+/- ${f((2 * Math.sqrt(diff.reduce((t, x) => t + (x - mean(diff)) ** 2, 0) / (diff.length - 1))) / Math.sqrt(diff.length), d)}`, `  ${diff.map((x) => f(x, d)).join(' ')}`); };
  console.log('\n== Per career: game, trial, difference, twice its standard error, and each seed');
  by('disagreement about one man', (r, a) => quality(r.rows.filter(graduate), a === 'game' ? 0 : 1).disagree, 2);
  const G = { 'graduates 58+': (x) => graduate(x) && x.real >= 58, 'graduates 50-58': (x) => graduate(x) && x.real >= 50 && x.real < 58, 'graduates under 50': (x) => graduate(x) && x.real < 50, 'played senior football': (x) => x.clubs.length && x.senior > 0, 'neither': (x) => x.clubs.length && !graduate(x) && !x.senior };
  for (const [n, g] of Object.entries(G)) {
    const pick = (r) => r.rows.filter((x) => x.complete && g(x)), pc = (v, t) => (v.length ? (100 * v.filter(t).length) / v.length : 0);
    by(`${n}: released`, (r) => pick(r).length);
    by('  found a club, %', (r) => pc(pick(r), (x) => x.within));
    by('  signed by computer clubs', (r) => pick(r).filter((x) => x.within && x.to === 'computer').length);
    by('  900 minutes in a season, %', (r) => pc(pick(r), (x) => x.best >= 900));
  }
  const signed = (r) => r.rows.filter((x) => x.complete && graduate(x) && x.within && x.to === 'computer');
  by('graduates signed who were under 50, %', (r) => 100 * mean(signed(r).map((x) => +(x.real < 50))));
  by('real level of graduates signed', (r) => mean(signed(r).map((x) => x.real)));
  for (const [k, d] of [['squad', 2], ['crowded', 2], ['best14', 2], ['youthMinutes', 0], ['debt', 2]]) by(k, (r) => mean(r.world.map((x) => x[k])), d);
  by('emergency signings', (r) => r.world.at(-1).cover);
}
