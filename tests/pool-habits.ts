// Four scouting habits played out on copies of one world, for tests/watching.longrun.ts. Everything that changes the
// world is a command the manager could give, and `log` keeps them, so tests/pool-habits.test.ts can replay a run by hand.
import { dispatch, type Command } from '../src/sim/commands';
import { pendingDecisions } from '../src/sim/decisions';
import { bar, lean, ownPotential, settled } from '../src/sim/scout';
import { nextFixture } from '../src/sim/season';
import { members } from '../src/sim/squad';
import { age } from '../src/sim/ratings';
import { ACADEMY_PLACES } from '../src/sim/rules';
import type { GameState, Observation } from '../src/sim/types';

export const HABITS = ['one look', 'follow up if close', 'watch each', 'shortlist'] as const;
/**
 * The shortlist manager, written down before it was first run (issue #1, 8198645096):
 * - Every scout takes one ordinary trip to each name in turn, as with one look. No second visits.
 * - A report that leans "pass" is a pass. One that leans "sign" goes on the shortlist and nothing is signed yet.
 * - Once SHORTLIST reports have come in since the last decision, the manager signs the best one still available and counts
 *   again from nothing. Those not chosen stay on the shortlist. If nobody leans "sign", the decision is to sign nobody.
 * - The last decision is the last stop before the deadline: no scout out is due by then and no match falls before it. It
 *   also comes when no names are left and no scout is out. It fills every place still open, best first.
 * - Best means the higher midpoint of the reported future range, then the higher reported estimate today, then id.
 */
export const SHORTLIST = 4;
const middle = (o: Observation): number => (o.potential[0] + o.potential[1]) / 2;
export const byReport = (a: { id: string; last: Observation }, b: { id: string; last: Observation }): number =>
  middle(b.last) - middle(a.last) || b.last.currentMid - a.last.currentMid || (a.id < b.id ? -1 : 1);
export type Habit = (typeof HABITS)[number];
export type Fate = 'signed' | 'passed' | 'lost' | 'no place' | 'refused';
export interface Run {
  state: GameState; log: Command[]; names: string[]; good: Set<string>; fate: Map<string, Fate>;
  /** Those whose scout was still undecided when the choice was made. */
  undecided: Set<string>;
  /** Players given a second trip by the selective habit. */
  followed: string[];
  /** Shortlisted on a report that leaned "sign", then taken by a rival before the manager chose. */
  waitedAndLost: Set<string>;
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
  const waiting = new Map<string, Observation>(), waitedAndLost = new Set<string>();
  let fresh = 0;
  const reported = () => names.filter((id) => visitsTo(s, id).some((o) => o.day <= end)).length;
  let scoutDays = 0, signed = 0, open: Run['open'] | null = null;
  const snapshot = () => ({ scoutDays, reported: reported(), decided: new Set(fate.keys()) });

  const sign = (id: string) => {
    if (give({ type: 'signTrial', personId: id, to: 'academy' })) { fate.set(id, 'refused'); return false; }
    fate.set(id, 'signed'); waiting.delete(id);
    if (++signed === places) open = snapshot();
    return true;
  };
  /** The shortlist manager's choice: up to this many of the best still available. */
  const choose = (most: number) => {
    fresh = 0;
    for (const { id } of [...waiting].map(([id, last]) => ({ id, last })).sort(byReport)) {
      if (most < 1 || signed >= places) break;
      if (sign(id)) most--; else waiting.delete(id);
    }
    if (signed >= places) { for (const id of waiting.keys()) fate.set(id, 'no place'); waiting.clear(); }
  };

  const act = () => {
    for (const id of names) {
      const seen = visitsTo(s, id).filter((o) => o.day <= end), out = s.assignments.some((a) => a.personId === id);
      if (fate.has(id) || !(seen.length || out)) continue;
      if (s.people[id].squad !== 'pool') { fate.set(id, 'lost'); if (waiting.delete(id)) waitedAndLost.add(id); continue; }
      if (out || waiting.has(id)) continue;
      fresh++;
      const last = seen.at(-1)!;
      if (habit === 'follow up if close' && !followed.includes(id) && s.day < end && close(s, id, last)) {
        const scout = s.scouts.find((x) => x.name === last.scout && !s.assignments.some((a) => a.scoutId === x.id));
        if (scout) { must({ type: 'scout', scoutId: scout.id, personId: id, region: null, watch: true }); followed.push(id); continue; }
      }
      if (last.call === 'again') undecided.add(id);
      if (lean(last) === 'pass') { fate.set(id, 'passed'); continue; }
      if (signed >= places) { fate.set(id, 'no place'); continue; }
      if (habit === 'shortlist') waiting.set(id, last); else sign(id);
    }
    if (s.day >= end) { if (habit === 'shortlist') choose(places); return; }
    if (habit === 'shortlist' && fresh >= SHORTLIST) choose(1);
    for (const sc of s.scouts) {
      if (s.assignments.some((a) => a.scoutId === sc.id)) continue;
      const next = names.find((id) => s.people[id].squad === 'pool' && !fate.has(id) && !visitsTo(s, id).length && !s.assignments.some((a) => a.personId === id));
      if (next) must({ type: 'scout', scoutId: sc.id, personId: next, region: null, watch: habit === 'watch each' });
    }
    if (habit !== 'shortlist') return;
    // Due dates and the fixture list are on screen, so the manager can see that nothing more will arrive in time.
    const next = nextFixture(s);
    if (!s.assignments.length || (s.assignments.every((a) => a.due > end) && (!next || next.day > end))) choose(places);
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
  return { state: s, log, names, good, fate, undecided, followed, waitedAndLost, places, scoutDays, open: open ?? snapshot(), end };
}
