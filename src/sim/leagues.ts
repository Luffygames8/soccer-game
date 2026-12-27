/**
 * Which league a club or a player belongs to. An ordinary career has one, never written down: the clubs in
 * `fixtureClubs`. A two-league test world adds `leagues`; players abroad carry a `league` tag, and there is no
 * movement between the two.
 */
import type { GameState, Person } from './types';

export const DOMESTIC = 'domestic';

export const leagueIds = (s: GameState): string[] => [DOMESTIC, ...(s.leagues ?? []).map((l) => l.id)];
export const clubsIn = (s: GameState, league: string): string[] =>
  league === DOMESTIC ? s.fixtureClubs : s.leagues!.find((l) => l.id === league)!.clubIds;
/** Every club in every league, the player's league first. */
export const allClubs = (s: GameState): string[] => (s.leagues ? [...s.fixtureClubs, ...s.leagues.flatMap((l) => l.clubIds)] : s.fixtureClubs);
export const leagueOf = (s: GameState, clubId: string): string => s.leagues?.find((l) => l.clubIds.includes(clubId))?.id ?? DOMESTIC;
export const marketOf = (p: Person): string => p.league ?? DOMESTIC;
/** Whether this club could ever register this player. Always true in an ordinary career. */
export const sameMarket = (s: GameState, clubId: string, p: Person): boolean => marketOf(p) === leagueOf(s, clubId);
/** Extra parts for a random key or an id, so the player's own league keeps the ones it has always had. */
export const keyTail = (league: string): string[] => (league === DOMESTIC ? [] : [league]);
