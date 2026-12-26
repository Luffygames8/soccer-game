import { createCareer, dispatch, type Command } from '../src/sim/commands';
import { pendingDecisions } from '../src/sim/decisions';
import type { GameState } from '../src/sim/types';

export function must(s: GameState, c: Command): GameState {
  const out = dispatch(s, c);
  if (out.error) throw new Error(`${c.type}: ${out.error}`);
  return out.state;
}
/** Answer whatever is waiting the way a manager in a hurry would: no sale, staff handle the press. */
export function settle(s: GameState): GameState {
  if (pendingDecisions(s).some((d) => d.kind === 'offer')) s = must(s, { type: 'declineOffers' });
  for (const d of pendingDecisions(s)) s = must(s, { type: 'decide', storyId: d.id, choice: 'staff' });
  return s;
}
const played = (s: GameState) => s.fixtures.filter((f) => f.result && (f.home === s.userClub || f.away === s.userClub)).length;
/** Press Play until the next match has actually happened, answering anything that pauses it. */
export function playMatch(s: GameState): GameState {
  const before = played(s);
  for (let guard = 0; guard < 10 && played(s) === before; guard++) s = must(settle(s), { type: 'play' });
  if (played(s) === before) throw new Error('the match never happened');
  return s;
}
export const playSeason = (s: GameState): GameState => {
  for (let i = 0; i < 14; i++) s = playMatch(s);
  return s;
};
export const fullSeason = (s: GameState): GameState => fullSeasonEnd(playSeason(s));
export function fullSeasonEnd(s: GameState): GameState {
  const season = s.season;
  for (let guard = 0; guard < 10 && s.season === season; guard++) s = must(settle(s), { type: 'endSeason', letContractsLapse: true });
  return s;
}
export { createCareer, dispatch };
/** A career on the first match rules, for tests that pin what a particular seed produced under them. */
export const firstRulesCareer = (seed: number): GameState => ({ ...createCareer(seed), rules: 1 });
