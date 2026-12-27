// Each league judges its own matches. CONTROLLED: appearances are moved between the two leagues' results so that
// one player has a known number of minutes in each; a natural career rarely produces the case.
import { expect, test } from 'vitest';
import { twoLeagueCareer } from '../src/sim/fixtures';
import { playMatch } from './helpers';
import { decideAwards, performances, shortlist } from '../src/sim/awards';
import { nextFixture } from '../src/sim/season';
import { leagueOf } from '../src/sim/leagues';
import type { GameState } from '../src/sim/types';

let finished: GameState | undefined;
const season = (): GameState => {
  if (!finished) {
    let s = twoLeagueCareer(1);
    while (nextFixture(s)) s = playMatch(s);
    finished = s;
  }
  return structuredClone(finished);
};

/** The best domestic player keeps the first `home` rounds here and repeats `away` of those matches in Iberia. */
function split(home: number, away: number) {
  const s = season();
  const iberia = s.leagues![0];
  const full = (id: string) => s.fixtures.filter((f) => !f.competition && f.result?.players.some((m) => m.personId === id && m.minutes === 90));
  const star = shortlist(performances(s)).map((x) => x.personId).find((id) => full(id).length >= home)!;
  const club = iberia.clubIds[0];
  const mine = full(star).slice(0, home);
  // The same strong return added to every counted match, so that the five-place shortlist does not decide the case.
  for (const f of mine) {
    const m = f.result!.players.find((x) => x.personId === star)!;
    m.goals += 3; m.shots += 3; m.onTarget += 3; m.assists += 3; m.chances += 3; m.duels += 10; m.duelsWon += 10;
  }
  const rows = mine.map((f) => ({ ...f.result!.players.find((m) => m.personId === star)! }));
  for (const f of s.fixtures) if (f.result && !mine.includes(f)) f.result.players = f.result.players.filter((m) => m.personId !== star);
  const there = s.fixtures.filter((f) => f.competition === iberia.id && f.result && (f.home === club || f.away === club)).slice(-away);
  there.forEach((f, i) => f.result!.players.push({ ...rows[i], clubId: club }));
  s.awards = s.awards.filter((a) => a.season !== s.season);
  for (const k of Object.keys(s.done)) if (k.startsWith('award:')) delete s.done[k];
  const minutes = (league?: string) => performances(s, league).find((x) => x.personId === star)?.minutes;
  return { s, star, club, iberia: iberia.id, minutes };
}

const nominatedIn = (s: GameState, star: string) => s.awards.filter((a) => a.kind === 'player' && a.candidates.some((c) => c.personId === star));

test('a player who earns the minutes and the merit in both leagues can be named in both, each on its own matches', () => {
  const { s, star, club, iberia, minutes } = split(7, 7);
  expect([minutes(), minutes(iberia)]).toEqual([630, 630]);
  decideAwards(s);
  const named = nominatedIn(s, star);
  expect(named.map((a) => a.competition)).toEqual([undefined, iberia]);
  for (const a of named) {
    const c = a.candidates.find((x) => x.personId === star)!;
    expect(c.minutes).toBe(630);
    expect(leagueOf(s, c.clubId)).toBe(a.competition ?? 'domestic');
    expect(Object.keys(c.shares).sort()).toEqual(['captains', 'coaches', 'fans', 'players', 'press']);
  }
  expect(named[1].candidates.find((x) => x.personId === star)!.clubId).toBe(club);
});

test('minutes from two leagues are never added together to qualify', () => {
  const { s, star, iberia, minutes } = split(4, 4);
  expect([minutes(), minutes(iberia)]).toEqual([360, 360]);
  decideAwards(s);
  expect(nominatedIn(s, star)).toEqual([]);
});
