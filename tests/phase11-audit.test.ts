// Defects found by the independent audit of the correction pass.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, test } from 'vitest';
import { createCareer, dispatch, firstRulesCareer, fullSeasonEnd, must, playSeason, settle } from './helpers';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { loadCareer, writeCareer } from '../src/storage/db';
import { performances } from '../src/sim/awards';
import { stampScores } from '../src/sim/legacy';
import { sellerFloor } from '../src/sim/market';
import { members } from '../src/sim/squad';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

/** Seed 1 on the first match rules: the season's award winner, p13, is released after the last match. */
function releasedWinner() {
  let s = settle(playSeason(firstRulesCareer(1)));
  s = must(s, { type: 'release', personId: 'p13' });
  return fullSeasonEnd(s);
}

test('an award winner released before season end keeps the club they won it for', () => {
  const s = releasedWinner();
  const milestone = s.milestones.find((m) => m.personId === 'p13' && m.type.startsWith('award'));
  expect(milestone?.clubId).toBe(s.userClub);
  expect(() => parseSave(serialize(s))).not.toThrow();
});

test('a career where the reviewed build filed that award under no club is repaired on load', () => {
  const s = releasedWinner();
  const broken = JSON.parse(serialize(s));
  broken.milestones.find((m: any) => m.personId === 'p13' && m.type.startsWith('award')).clubId = null;
  expect(serialize(parseSave(JSON.stringify(broken)))).toBe(serialize(s));
});

test('a state a reload would refuse is never written over a good save', async () => {
  const good = createCareer(2);
  await writeCareer(good);
  await writeCareer(must(good, { type: 'play' }));
  const bad = structuredClone(good);
  bad.milestones.push({ id: 'x', day: 0, personId: 'p1', clubId: 'nowhere', type: 'debut', text: 't' });
  await expect(writeCareer(bad)).rejects.toBeInstanceOf(SaveError);
  expect((await loadCareer()).state!.day).toBeGreaterThan(0);
  expect((await loadCareer()).warning).toBeNull();
});

test('legacy seasons are archived on the composite scale the thresholds were written for', () => {
  const s = playSeason(createCareer(3));
  const all = performances(s);
  stampScores(s);
  const share = (values: number[]) => values.filter((v) => v >= 70).length / values.length;
  const qualified = all.filter((x) => x.minutes >= 504);
  const stamped = qualified.map((x) => s.people[x.personId].seasons.find((l) => l.season === 0 && l.clubId === x.clubId)!.score!);
  stamped.forEach((v, i) => expect(v).toBeCloseTo(qualified[i].composite, 0));
  expect(share(stamped)).toBeLessThan(0.25);
});

test('a token bid cannot manufacture a transfer plea', () => {
  for (const seed of [1, 2, 3]) {
    let s = createCareer(seed);
    for (const p of Object.values(s.people).filter((x) => x.squad === 'senior' && x.clubId !== s.userClub)) {
      const floor = sellerFloor(s, p);
      s = dispatch(s, { type: 'bid', personId: p.id, fee: 100_000_00 }).state;
      if (100_000_00 < floor * 0.75) expect(sellerFloor(s, s.people[p.id])).toBe(floor);
    }
    expect(s.stories.filter((x) => x.type === 'plea')).toHaveLength(0);
    expect(members(s, s.userClub, 'senior').length).toBeGreaterThan(17);
  }
});
