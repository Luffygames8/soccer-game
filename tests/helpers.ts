import { createCareer, dispatch, type Command } from '../src/sim/commands';
import type { GameState } from '../src/sim/types';

export function must(s: GameState, c: Command): GameState {
  const out = dispatch(s, c);
  if (out.error) throw new Error(`${c.type}: ${out.error}`);
  return out.state;
}
export const playSeason = (s: GameState): GameState => {
  for (let i = 0; i < 14; i++) s = must(s, { type: 'play' });
  return s;
};
export const fullSeason = (s: GameState): GameState => must(playSeason(s), { type: 'endSeason' });
export { createCareer, dispatch };
