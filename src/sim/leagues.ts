/**
 * Which league a club or a player belongs to. An ordinary career has one, never written down: the clubs in
 * `fixtureClubs`. A two-league test world adds `leagues`. A player's `league` tag is their current market: the
 * league of their club, or of their last club if they have none. Only `move` changes it. The one way across is
 * the manager buying a contracted senior from abroad.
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
/** Whether this club may bid for this player: within its market, or the manager buying a senior from abroad. */
export const canBuy = (s: GameState, buyer: string, p: Person): boolean =>
  sameMarket(s, buyer, p) || (s.fixtureMode === 'two-league' && buyer === s.userClub && p.squad === 'senior' && !!p.clubId);
/** Extra parts for a random key or an id, so the player's own league keeps the ones it has always had. */
export const keyTail = (league: string): string[] => (league === DOMESTIC ? [] : [league]);
