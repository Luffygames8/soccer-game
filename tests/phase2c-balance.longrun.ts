// Rules 10 refusals against rules 9 on the same seeds. Prints; the gates are only that squads stay legal.
//   npx vitest run --config vitest.longrun.config.ts phase2c-balance     (SEEDS=8 YEARS=20)
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, playSeason } from './helpers';
import { renewalRefusal, wishOf } from '../src/sim/personality';
import { members } from '../src/sim/squad';
import { lineCounts } from '../src/sim/generate';
import { allClubs } from '../src/sim/leagues';
import { COVERAGE, SENIOR_MIN, TALK, type Line } from '../src/sim/rules';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const SEEDS = Number(process.env.SEEDS ?? 8), YEARS = Number(process.env.YEARS ?? 20);

function run(seed: number, rules: 9 | 10) {
  let s: GameState = createCareer(seed);
  const out = { refusing: 0, leftRefusing: 0, stepDowns: 0, short: 0, emergencies: 0, inDebt: 0, debtM: 0 };
  const cover = new Set<string>();
  for (let year = 0; year < YEARS; year++) {
    s.rules = rules;
    const seen = s.transfers.length;
    s = playSeason(s);
    const refusing = allClubs(s).flatMap((c) => members(s, c, 'senior').filter((p) => p.contract!.until <= s.season && renewalRefusal(s, p)).map((p) => [p.id, c] as const));
    for (const t of s.transfers.slice(seen)) {
      const p = s.people[t.personId];
      if (t.from && t.to && t.fee > 0 && wishOf(s.seed, p) === 'stage' && age(p, t.day) <= 29 && s.clubs[t.to].strength <= s.clubs[t.from].strength - TALK.stepDown) out.stepDowns++;
    }
    s = fullSeasonEnd(s);
    out.refusing += refusing.length;
    out.leftRefusing += refusing.filter(([id, c]) => s.people[id].clubId !== c).length;
    for (const c of allClubs(s)) {
      const squad = members(s, c, 'senior'), counts = lineCounts(squad);
      if (squad.length < SENIOR_MIN || (Object.keys(COVERAGE) as Line[]).some((l) => counts[l] < COVERAGE[l])) out.short++;
      if (s.clubs[c].cash < 0) { out.inDebt++; out.debtM += -s.clubs[c].cash / 1e8; }
    }
    for (const e of s.emergencies) cover.add(e.personId);
  }
  out.emergencies = cover.size;
  return out;
}

test('refusals: rules 9 against rules 10', () => {
  const totals: Record<string, ReturnType<typeof run>> = {};
  for (const rules of [9, 10] as const) {
    for (let i = 0; i < SEEDS; i++) {
      const r = run(21 + i, rules);
      const t = (totals[rules] ??= { refusing: 0, leftRefusing: 0, stepDowns: 0, short: 0, emergencies: 0, inDebt: 0, debtM: 0 });
      for (const k of Object.keys(r) as (keyof typeof r)[]) t[k] += r[k];
    }
    process.stdout.write(`rules ${rules}, ${SEEDS} seeds x ${YEARS} seasons: ${JSON.stringify(totals[rules])}\n`);
  }
  expect(totals[10].short).toBe(0);
});
