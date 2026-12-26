// Award design item: within-role composites share one scale, with no positional quota.
import { expect, test } from 'vitest';
import { createCareer, playSeason } from './helpers';
import { groupOf, normalCdf, performances, shortlist } from '../src/sim/awards';
import { parseSave, serialize } from '../src/sim/save';

test('the normal curve used to put roles on one scale', () => {
  expect(normalCdf(0)).toBeCloseTo(0.5, 6);
  expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
  expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
});

const season = playSeason(createCareer(3));

test('a keeper who saves everything still reaches the top of the shortlist', () => {
  const s = parseSave(serialize(season));
  const keeper = performances(s).filter((x) => x.group === 'keeper' && x.minutes >= 1000).sort((a, b) => a.personId.localeCompare(b.personId))[0];
  for (const f of s.fixtures) for (const m of f.result?.players ?? []) {
    if (m.personId !== keeper.personId) continue;
    m.faced = 6; m.saves = 6; m.xgFaced = 2; m.conceded = 0; m.cleanSheet = true;
  }
  const after = performances(s);
  // With percentile-ranked measures the most a role can offer is about the mid-90s.
  const keepers = after.filter((x) => x.group === 'keeper' && x.minutes >= 504).sort((a, b) => b.p - a.p);
  expect(keepers[0].personId).toBe(keeper.personId);
  expect(keepers[0].p).toBeGreaterThan(90);
  expect(shortlist(after).map((x) => x.personId)).toContain(keeper.personId);
});

test('saves alone no longer count twice: facing more shots at the same rate changes little', () => {
  const s = parseSave(serialize(season));
  const keeper = performances(s).find((x) => x.group === 'keeper' && x.minutes >= 1000)!;
  const before = keeper.p;
  for (const f of s.fixtures) for (const m of f.result?.players ?? []) {
    if (m.personId !== keeper.personId) continue;
    m.faced *= 2; m.saves *= 2; m.xgFaced *= 2; m.conceded *= 2;
  }
  // Goals prevented per shot is unchanged; only the small-sample shrinkage moves.
  expect(Math.abs(performances(s).find((x) => x.personId === keeper.personId)!.p - before)).toBeLessThan(12);
});

test('no role is guaranteed or barred a place', () => {
  const groups = new Set(shortlist(performances(season)).map((x) => groupOf(season.people[x.personId])));
  expect(groups.size).toBeGreaterThan(1);
});
