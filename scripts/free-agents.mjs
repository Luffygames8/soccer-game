// Tables from the files tests/free-agents.longrun.ts writes.  node scripts/free-agents.mjs 1,2,3,4,5,6,7,8
import { readFileSync } from 'node:fs';
const seeds = (process.argv[2] ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const runs = seeds.map((x) => JSON.parse(readFileSync(`test-output/free-agents-${x}.json`, 'utf8')));
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN), f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const sd = (v) => { const m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))); };
const corr = (a, b) => { const x = mean(a), y = mean(b); return mean(a.map((v, i) => (v - x) * (b[i] - y))) / (sd(a) * sd(b)); };
const line = (name, ...v) => console.log(name.padEnd(46), ...v.map((x) => String(x).padStart(14)));
const ARMS = ['rules13', 'rules14'];
const graduate = (r) => r.senior === 0 && r.academyApps >= 8;
const GROUPS = { 'graduates, 58 or better': (r) => graduate(r) && r.real >= 58, 'graduates, 50 to 58': (r) => graduate(r) && r.real >= 50 && r.real < 58, 'graduates, under 50': (r) => graduate(r) && r.real < 50, 'had played senior football': (r) => r.senior > 0, 'neither': (r) => !graduate(r) && !r.senior };

console.log('== What became of each release, all followed for three seasons. rules13 / rules14');
for (const [name, g] of Object.entries(GROUPS)) {
  const of = ARMS.map((a) => runs.flatMap((r) => r[a].rows.filter((x) => x.clubs.length && g(x)))), full = of.map((v) => v.filter((x) => x.complete));
  const n = (t) => full.map((v) => `${v.filter(t).length} (${f((100 * v.filter(t).length) / v.length)}%)`);
  console.log(`-- ${name}`);
  line('followed for three seasons', ...full.map((v) => v.length));
  line('released too late to follow, set apart', ...of.map((v, i) => v.length - full[i].length));
  line('found a club within three seasons', ...n((x) => x.within));
  line('  the same summer', ...n((x) => x.within && x.sameTurn));
  line('  the manager\'s club', ...n((x) => x.within && x.to === 'manager'));
  line('played', ...n((x) => x.total > 0));
  line('900 minutes over the three seasons', ...n((x) => x.total >= 900));
  line('900 minutes in one season', ...n((x) => x.best >= 900));
}
console.log('\n== Graduates of 58 or better, seed by seed: found a club of followed, rules13 then rules14');
for (const r of runs) line(`seed ${r.rules13.seed}`, ...ARMS.map((a) => { const v = r[a].rows.filter((x) => x.complete && GROUPS['graduates, 58 or better'](x)); return `${v.filter((x) => x.within).length} of ${v.length}`; }), ...ARMS.map((a) => `900: ${r[a].rows.filter((x) => x.complete && GROUPS['graduates, 58 or better'](x) && x.best >= 900).length}`));

// One judgement is one club looking at one man. Taken in the rules 13 worlds, so both rules judge the same men.
const men = runs.flatMap((r) => r.rules13.rows.filter((x) => x.clubs.length && graduate(x)));
const looks = men.flatMap((m) => m.clubs.map(([q, h13, r13, h14, r14]) => ({ m, q, h13, r13, h14, r14 })));
console.log(`\n== One club's judgement of a released graduate: ${looks.length} by single clubs, ${men.length} men`);
const table = (name, v) => { for (const [a, k] of [['13', 'r13'], ['14', 'r14']]) {
  const e = v.map((x) => x[k] - x.m.real), weak = v.filter((x) => x.m.real < 50), good = v.filter((x) => x.m.real >= 58), rated = v.filter((x) => x[k] >= 50);
  line(`${name} | rules ${a}`, v.length, `bias ${f(mean(e))}`, `miss ${f(mean(e.map(Math.abs)))}`, `corr ${f(corr(v.map((x) => x[k]), v.map((x) => x.m.real)), 2)}`, `weak>=50 ${f((100 * weak.filter((x) => x[k] >= 50).length) / weak.length)}%`, `of rated ${f((100 * rated.filter((x) => x.m.real < 50).length) / rated.length)}%`, `good<50 ${f((100 * good.filter((x) => x[k] < 50).length) / good.length)}%`);
} };
console.log('weak>=50: of men really under 50, rated 50 or more. of rated: of those rated 50 or more, really under 50. good<50: of men really 58 or better, rated under 50.');
table('all', looks);
for (const [n, lo, hi] of [['8-14 academy matches', 8, 14], ['15-28', 15, 28], ['29-42', 29, 99]]) table(n, looks.filter((x) => x.m.academyApps >= lo && x.m.academyApps <= hi));
for (const role of ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST']) table(role, looks.filter((x) => x.m.role === role));
for (const [n, lo, hi] of [['weaker recruiters (under 0.53)', 0, 0.53], ['middling (0.53-0.72)', 0.53, 0.72], ['better (0.72 and over)', 0.72, 1]]) table(n, looks.filter((x) => x.q >= lo && x.q < hi));
line('clubs disagree about one man by (sd)', ...[2, 4].map((i) => f(mean(men.map((m) => sd(m.clubs.map((c) => c[i])))))));
line('mean of the clubs: correlation', ...[2, 4].map((i) => f(corr(men.map((m) => mean(m.clubs.map((c) => c[i]))), men.map((m) => m.real)), 2)));

console.log('\n== The same man, evidence and day, with his club and without it: points lost by the release alone');
for (const [name, g] of Object.entries(GROUPS)) { const v = runs.flatMap((r) => r.rules13.rows.filter((x) => x.clubs.length && g(x))).flatMap((m) => m.clubs); line(name, `13: ${f(mean(v.map((c) => c[1] - c[2])))}`, `14: ${f(mean(v.map((c) => c[3] - c[4])))}`); }

console.log('\n== The world: rules 14 less rules 13, by seed');
for (const k of ['squad', 'crowded', 'best14', 'youthMinutes']) { const v = runs.map((r) => mean(r.rules14.world.map((x) => x[k])) - mean(r.rules13.world.map((x) => x[k]))); line(k, f(mean(v), 2), `+/- ${f((2 * Math.sqrt(v.reduce((t, x) => t + (x - mean(v)) ** 2, 0) / (v.length - 1))) / Math.sqrt(v.length), 2)}`); }
for (const a of ARMS) line(a, `club-seasons in debt ${runs.reduce((t, r) => t + r[a].world.reduce((n, x) => n + x.debt, 0), 0)}`, `emergencies ${runs.reduce((t, r) => t + r[a].world.at(-1).cover, 0)}`, `manager debt ${runs.reduce((t, r) => t + r[a].world.filter((x) => x.managerCash < 0).length, 0)}`);
const lost = ARMS.map((a) => runs.reduce((t, r) => t + r[a].rows.filter((x) => !x.clubs.length).length, 0));
line('let go without a state to judge him in', ...lost);
