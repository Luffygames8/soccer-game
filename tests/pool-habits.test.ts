// The scouting comparison (watching.longrun.ts) is only worth reading if a manager could have done the same by hand.
import { describe, expect, test } from 'vitest';
import { createCareer, dispatch, must, settle } from './helpers';
import { HABITS, runHabit, visitsTo } from './pool-habits';
import { parseSave, serialize } from '../src/sim/save';
import { nextFixture } from '../src/sim/season';
import { WATCH } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const reload = (s: GameState) => parseSave(serialize(s));

describe('the scouting comparison is played through legal commands', () => {
  const base = createCareer(21), before = serialize(base);
  for (const room of ['one place', 'four cleared'] as const) for (const habit of HABITS) test(`${habit}, ${room}: the commands alone, saved and reloaded each time, give the same career`, () => {
    const run = runHabit(base, habit, room);
    let s = base;
    for (const c of run.log) s = reload(must(s, c));
    expect(serialize(s)).toBe(serialize(run.state));
    expect(serialize(base)).toBe(before);
    expect(s.assignments).toEqual([]);
    expect([...run.fate.values()].filter((f) => f === 'signed').length).toBeLessThanOrEqual(run.places);
  });

  test('a selective follow-up is one trip and then a whole watch: the same visits, dates and free scout as by hand', () => {
    const run = runHabit(base, 'follow up if close', 'four cleared');
    let checked = 0, longest = 0;
    for (const id of run.followed) {
      const mine = visitsTo(run.state, id);
      longest = Math.max(longest, mine.length);
      expect(mine.length).toBeLessThanOrEqual(1 + WATCH.visits);
      expect(new Set(mine.map((o) => o.scout)).size).toBe(1);
      if (!run.fate.has(id) || run.fate.get(id) === 'lost' || mine.length < 2) continue;

      // By hand: pick the career up on the day the first trip was set, and give this one player's commands alone.
      const at = run.log.findIndex((c) => c.type === 'scout' && c.personId === id);
      let s = base;
      for (const c of run.log.slice(0, at)) s = must(s, c);
      const scoutId = (run.log[at] as { scoutId: string }).scoutId;
      const out = () => s.assignments.find((a) => a.scoutId === scoutId);
      const wait = () => {
        const due = out()!.due, seen = visitsTo(s, id).length;
        for (let i = 0; i < 40 && visitsTo(s, id).length === seen; i++) s = reload(must(settle(s), nextFixture(s)!.day === s.day ? { type: 'play' } : { type: 'advance' }));
        expect(visitsTo(s, id).at(-1)!.day).toBe(due);
      };
      s = reload(must(s, { type: 'scout', scoutId, personId: id, region: null }));
      expect(out()!.visit).toBeUndefined();
      wait();
      expect(out()).toBeUndefined();
      s = reload(must(s, { type: 'scout', scoutId, personId: id, region: null, watch: true }));
      for (let visit = 1; out(); visit++) {
        expect(out()).toMatchObject({ personId: id, visit });
        expect(visit).toBeLessThanOrEqual(WATCH.visits);
        wait();
      }
      const hand = visitsTo(s, id);
      // A watch still going when the comparison's time ran out is compared as far as it got.
      const dates = (list: typeof hand) => list.filter((o) => o.day <= run.end).map((o) => [o.day, o.scout]);
      expect(dates(hand)).toEqual(dates(mine));
      // The scout is free the day the watch ends.
      const other = Object.values(s.people).find((p) => p.squad === 'pool' && p.id !== id)!;
      expect(dispatch(s, { type: 'scout', scoutId, personId: other.id, region: null }).error).toBeNull();
      checked++;
    }
    expect(checked).toBeGreaterThan(1);
    expect(longest).toBe(1 + WATCH.visits);
  });
});
