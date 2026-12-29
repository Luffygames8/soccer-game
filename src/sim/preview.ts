/**
 * What anyone could know about the next opponent before kick-off. Public record only: no ability is read, and
 * rivals' match marks are left out because they would be free scouting.
 */
import { YEAR } from './rules';
import type { Fixture, GameState, Person } from './types';
import { DOMESTIC } from './leagues';
import { members } from './squad';
import { table, type Row } from './table';

export interface Meeting { fixtureId: string; day: number; home: string; away: string; score: [number, number] }
export interface Preview {
  clubId: string; home: boolean; rank: number; played: number; row: Row;
  formation: string;
  /** Places in the league for goals scored and fewest conceded, 1 the best. Null before anyone has played. */
  attackRank: number | null; defenceRank: number | null;
  scorers: { person: Person; goals: number }[];
  /** Regular starters out injured on the day, by public record. */
  missing: Person[];
  /** Newest first. Results are kept for this season and the last. */
  meetings: Meeting[];
}

export function preview(s: GameState, f: Fixture): Preview {
  const home = f.home === s.userClub;
  const clubId = home ? f.away : f.home;
  const league = f.competition ?? DOMESTIC;
  const rows = table(s, undefined, league);
  const row = rows.find((r) => r.clubId === clubId)!;
  const place = (of: (r: Row) => number) => (row.played ? 1 + rows.filter((r) => of(r) > of(row)).length : null);
  const squad = members(s, clubId, 'senior');
  const line = (p: Person) => p.seasons.find((l) => l.season === s.season && l.clubId === clubId);
  return {
    clubId, home, rank: rows.indexOf(row) + 1, played: row.played, row, formation: s.clubs[clubId].formation,
    attackRank: place((r) => r.gf), defenceRank: place((r) => -r.ga),
    scorers: squad.map((person) => ({ person, goals: line(person)?.goals ?? 0 })).filter((x) => x.goals > 0)
      .sort((a, b) => b.goals - a.goals || a.person.id.localeCompare(b.person.id)).slice(0, 3),
    missing: squad.filter((p) => p.injuredUntil > f.day && (line(p)?.starts ?? 0) * 2 >= Math.max(1, row.played))
      .sort((a, b) => (line(b)?.starts ?? 0) - (line(a)?.starts ?? 0) || a.id.localeCompare(b.id)),
    meetings: s.fixtures.filter((x) => x.result && x.day < f.day && x.day >= (s.season - 1) * YEAR && [x.home, x.away].includes(clubId) && [x.home, x.away].includes(s.userClub))
      .sort((a, b) => b.day - a.day).map((x) => ({ fixtureId: x.id, day: x.day, home: x.home, away: x.away, score: [x.result!.home.goals, x.result!.away.goals] })),
  };
}
