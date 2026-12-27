// TEST FIXTURES ONLY: labelled careers for reviewing things that would otherwise take a long time to reach.
// Neither is ever written over a real save.
import type { GameState, SeasonLine } from './types';
import { createCareer } from './commands';
import { FIXTURE_SCHEMA, emptyLine, fillLocalPool, openIberia, takenNames } from './generate';
import { scheduleLeague } from './season';
import { members } from './squad';
import { ovr } from './ratings';
import { YEAR } from './rules';

export function veteranCareer(seed = 4): GameState {
  const s = createCareer(seed);
  s.fixtureMode = 'veteran';
  const club = s.userClub;
  const p = members(s, club, 'senior').filter((x) => x.role === 'CM' || x.role === 'AM').sort((a, b) => ovr(b) - ovr(a))[0];
  p.born = -40 * YEAR + 30; // turns 40 before this season ends
  p.skills[4] = Math.min(99, p.skills[4] + 12);
  p.ceiling = 99;
  p.discoveredBy = club;
  p.trainingDays[club] = 2 * YEAR;
  p.attachment[club] = 85;
  for (let season = -9; season < 0; season++) {
    const line: SeasonLine = { ...emptyLine(season, club), apps: 14, starts: 14, minutes: 1200, goals: 4, assists: 7, attachment: 82, captain: season > -4, title: season === -5 || season === -2, score: 76 };
    p.seasons.push(line);
  }
  p.debut[club] = -9 * YEAR;
  s.clubs[club].captainId = p.id;
  s.milestones.push(
    { id: 'fx1', day: -9 * YEAR, personId: p.id, clubId: club, type: 'debut', text: 'First-team debut (fixture history)' },
    { id: 'fx2', day: -5 * YEAR, personId: p.id, clubId: club, type: 'decisive', text: 'Decisive title-season contribution (fixture history)' },
    { id: 'fx3', day: -3 * YEAR, personId: p.id, clubId: club, type: 'record', text: 'Club appearance record (fixture history)' },
  );
  s.inbox.unshift({ id: 'fx-note', day: 0, rank: 1, title: 'TEST FIXTURE: veteran career', body: `${p.first} ${p.last} has invented history and will retire after this season.`, link: `player:${p.id}` });
  return s;
}

/**
 * A second, invented eight-club league beside the ordinary one, playing on the same dates. The manager's
 * league opens exactly as an ordinary career with this seed does; everything abroad is appended after it.
 * Only a new world can have it: nothing adds a league to a career already under way.
 */
export function twoLeagueCareer(seed = 1): GameState {
  const s = createCareer(seed);
  const taken = takenNames(s);
  openIberia(s, taken);
  for (const l of s.leagues!) {
    fillLocalPool(s, l.id, 0, taken);
    scheduleLeague(s, l.id);
  }
  s.fixtureMode = 'two-league';
  s.schema = FIXTURE_SCHEMA;
  s.inbox.unshift({ id: 'fx-leagues', day: 0, rank: 1, title: 'TEST FIXTURE: two leagues', body: `${s.leagues![0].name} plays beside your league. Only you can move players across: contracted seniors there can be bought.` });
  return s;
}
