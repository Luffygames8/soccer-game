// Three scouting habits played out on copies of one world, for tests/watching.longrun.ts. Everything that changes the
// world is a command the manager could give, and `log` keeps them, so tests/pool-habits.test.ts can replay a run by hand.
import { dispatch, type Command } from '../src/sim/commands';
import { pendingDecisions } from '../src/sim/decisions';
import { bar, lean, ownPotential, settled } from '../src/sim/scout';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import { age } from '../src/sim/ratings';
import { ACADEMY_PLACES } from '../src/sim/rules';
import type { GameState, Observation } from '../src/sim/types';

export const HABITS = ['one look', 'follow up if close', 'watch each'] as const;
export type Habit = (typeof HABITS)[number];
export type Fate = 'signed' | 'passed' | 'lost' | 'no place' | 'refused';
export interface Run {
  state: GameState; log: Command[]; names: string[]; good: Set<string>; fate: Map<string, Fate>;
  /** Those whose scout was still undecided when the choice was made. */
  undecided: Set<string>;
  /** Players given a second trip by the selective habit. */
  followed: string[];
  /** Places the manager gave themselves to fill. */
  places: number;
  scoutDays: number;
  /** What had happened by the time the last place went, or by the end if one stayed open. */
  open: { scoutDays: number; reported: number; decided: Set<string> };
  end: number;
}

export const visitsTo = (s: GameState, id: string): Observation[] => (s.dossiers[id]?.observations ?? []).filter((o) => o.call);
export const openPlaces = (s: GameState): number => ACADEMY_PLACES - members(s, s.userClub, 'academy').length;

/** A range that still covers the bar: another look could change the answer. */
const close = (s: GameState, id: string, o: Observation): boolean => !settled(s, s.people[id]) && o.potential[0] < o.bar! && o.potential[1] >= o.bar!;

export function runHabit(base: GameState, habit: Habit, room: 'one place' | 'four cleared', length = 84): Run {
  let s = base;
  const log: Command[] = [];
  const give = (c: Command): string | null => {
    const out = dispatch(s, c);
    if (!out.error) { s = out.state; log.push(c); }
    return out.error;
  };
  const must = (c: Command) => { const why = give(c); if (why) throw new Error(`${c.type}: ${why}`); };
  /** No sale, and the staff handle the press: the same answers as `settle` in helpers.ts. */
  const calm = () => {
    if (pendingDecisions(s).some((d) => d.kind === 'offer')) must({ type: 'declineOffers' });
    for (const d of pendingDecisions(s)) must({ type: 'decide', storyId: d.id, choice: 'staff' });
  };

  // The weakest prospects make way, by what the manager can see. With one place to give, a club that already has more
  // open keeps the others empty, so nobody has to be signed just to fill them.
  const weakest = members(s, s.userClub, 'academy').sort((a, b) => ownPotential(base, a)[1] - ownPotential(base, b)[1] || a.id.localeCompare(b.id));
  if (room === 'four cleared') for (const p of weakest.slice(0, 4)) give({ type: 'release', personId: p.id });
  else for (const p of weakest) if (openPlaces(s) < 1) give({ type: 'release', personId: p.id });
  const places = room === 'one place' ? 1 : openPlaces(s);
  if (openPlaces(s) < places) throw new Error('no place could be opened');

  const names = Object.values(base.people).filter((p) => p.squad === 'pool' && age(p, base.day) <= 18).map((p) => p.id).sort();
  const good = new Set(names.filter((id) => base.people[id].ceiling >= bar(base, base.people[id])));
  const end = base.day + length;
  const fate = new Map<string, Fate>(), undecided = new Set<string>(), followed: string[] = [];
  const reported = () => names.filter((id) => visitsTo(s, id).some((o) => o.day <= end)).length;
  let scoutDays = 0, signed = 0, open: Run['open'] | null = null;
  const snapshot = () => ({ scoutDays, reported: reported(), decided: new Set(fate.keys()) });

  const act = () => {
    for (const id of names) {
      const seen = visitsTo(s, id).filter((o) => o.day <= end), out = s.assignments.some((a) => a.personId === id);
      if (fate.has(id) || !(seen.length || out)) continue;
      if (s.people[id].squad !== 'pool') { fate.set(id, 'lost'); continue; }
      if (out) continue;
      const last = seen.at(-1)!;
      if (habit === 'follow up if close' && !followed.includes(id) && s.day < end && close(s, id, last)) {
        const scout = s.scouts.find((x) => x.name === last.scout && !s.assignments.some((a) => a.scoutId === x.id));
        if (scout) { must({ type: 'scout', scoutId: scout.id, personId: id, region: null, watch: true }); followed.push(id); continue; }
      }
      if (last.call === 'again') undecided.add(id);
      if (lean(last) === 'pass') { fate.set(id, 'passed'); continue; }
      if (signed >= places) { fate.set(id, 'no place'); continue; }
      if (give({ type: 'signTrial', personId: id, to: 'academy' })) { fate.set(id, 'refused'); continue; }
      fate.set(id, 'signed');
      if (++signed === places) open = snapshot();
    }
    if (s.day >= end) return;
    for (const sc of s.scouts) {
      if (s.assignments.some((a) => a.scoutId === sc.id)) continue;
      const next = names.find((id) => s.people[id].squad === 'pool' && !fate.has(id) && !visitsTo(s, id).length && !s.assignments.some((a) => a.personId === id));
      if (next) must({ type: 'scout', scoutId: sc.id, personId: next, region: null, watch: habit === 'watch each' });
    }
  };

  act();
  for (let guard = 0; s.day < end; guard++) {
    if (guard > 500) throw new Error('the calendar stopped');
    calm();
    const from = s.day, out = s.assignments.length;
    // Waiting stops at the next report or match; a match due today is played.
    must(nextFixture(s)?.day === s.day ? { type: 'play' } : { type: 'advance' });
    scoutDays += out * (Math.min(s.day, end) - from);
    if (s.day <= end) act();
  }
  // Time is up. The calendar only stops for news or a match, so this can be a few days late: nothing filed after the
  // last day is used. Whoever is still out comes home, and anyone half watched is decided on the reports so far.
  for (const a of [...s.assignments]) must({ type: 'recall', scoutId: a.scoutId });
  act();
  return { state: s, log, names, good, fate, undecided, followed, places, scoutDays, open: open ?? snapshot(), end };
}
