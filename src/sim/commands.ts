import { FORMATIONS, type Approach, type Family } from './rules';
import type { Delegation, GameState } from './types';
import { newGame } from './generate';
import { nextFixture, playRound, rollover, seasonComplete, startSeason, tick } from './season';
import { assign, assignmentError, discover, dossier } from './scout';
import { answerBid, move, promote, promoteError, releaseError, renew, renewError, signTrial, signTrialError, userBid } from './market';
import { decide } from './media';
import { assess, clubsOf, inducted } from './legacy';
import { autoLineup } from './squad';

export type Command =
  | { type: 'advance' } | { type: 'play' } | { type: 'endSeason' }
  | { type: 'lineup'; xi: (string | null)[] } | { type: 'autoLineup' }
  | { type: 'tactics'; formation: string; approach: Approach }
  | { type: 'scout'; scoutId: string; personId: string | null; region: string | null }
  | { type: 'shortlist'; personId: string }
  | { type: 'signTrial'; personId: string; to: 'senior' | 'academy' }
  | { type: 'bid'; personId: string; fee: number }
  | { type: 'answerBid'; bidId: string; answer: 'accept' | 'decline' | 'counter'; counter?: number }
  | { type: 'promote'; personId: string } | { type: 'release'; personId: string } | { type: 'renew'; personId: string }
  | { type: 'focus'; personId: string; focus: Family | null }
  | { type: 'promise'; personId: string }
  | { type: 'decide'; storyId: string; choice: string }
  | { type: 'nominate'; personId: string }
  | { type: 'delegate'; key: keyof Delegation; value: boolean };

export function createCareer(seed: number, userClub?: string): GameState {
  const s = newGame(seed, userClub);
  startSeason(s);
  // Two affordable trialists are on the desk on day one.
  const trial = Object.values(s.people).filter((p) => p.squad === 'pool' && p.born > -19 * 364)
    .sort((a, b) => b.ceiling + (b.cost ?? 0) / 1e7 - (a.ceiling + (a.cost ?? 0) / 1e7) || a.id.localeCompare(b.id));
  for (const p of [trial[2], trial[5]]) discover(s, p.id);
  s.inbox.push({ id: 'in-welcome', day: 0, title: 'Two trialists are waiting', body: 'Send a scout before the first match, or delegate and play.', rank: 2, link: 'scout' });
  return s;
}

/** Advance until something needs attention, without playing a match. */
function advance(s: GameState): void {
  const next = nextFixture(s);
  if (!next) return;
  const inbox = s.inbox.length;
  while (s.day < next.day) {
    tick(s);
    if (s.inbox.length > inbox) break;
  }
}

function run(s: GameState, c: Command): string | null {
  switch (c.type) {
    case 'advance': advance(s); return null;
    case 'play':
      if (seasonComplete(s)) return 'The season is over';
      playRound(s); return null;
    case 'endSeason':
      if (!seasonComplete(s)) return 'There are matches left to play';
      rollover(s); return null;
    case 'lineup': s.lineup = c.xi.slice(0, 11); s.delegation.lineup = false; return null;
    case 'autoLineup': s.lineup = autoLineup(s, s.userClub); return null;
    case 'tactics': {
      if (!FORMATIONS[c.formation]) return 'Unknown formation';
      const club = s.clubs[s.userClub];
      const changed = club.formation !== c.formation;
      club.formation = c.formation; club.approach = c.approach;
      if (changed) s.lineup = autoLineup(s, s.userClub);
      return null;
    }
    case 'scout': {
      const err = assignmentError(s, c.scoutId, c.personId, c.region);
      if (err) return err;
      if (c.personId) discover(s, c.personId, c.scoutId);
      assign(s, c.scoutId, c.personId, c.region);
      return null;
    }
    case 'shortlist': { const d = dossier(s, c.personId); d.shortlisted = !d.shortlisted; return null; }
    case 'signTrial': {
      const p = s.people[c.personId];
      const err = signTrialError(s, s.userClub, p, c.to);
      if (err) return err;
      signTrial(s, s.userClub, c.personId, c.to);
      if (s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return null;
    }
    case 'bid': return userBid(s, c.personId, c.fee);
    case 'answerBid': {
      const err = answerBid(s, c.bidId, c.answer, c.counter);
      if (!err && s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return err;
    }
    case 'promote': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = promoteError(s, p);
      if (err) return err;
      promote(s, c.personId);
      return null;
    }
    case 'release': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = releaseError(s, p);
      if (err) return err;
      move(s, p, null, 'free', 0);
      if (s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return null;
    }
    case 'renew': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = renewError(s, p);
      if (err) return err;
      renew(s, p.id);
      return null;
    }
    case 'focus': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      p.focus = c.focus;
      return null;
    }
    case 'promise': {
      const p = s.people[c.personId];
      const next = nextFixture(s);
      if (!next || p?.clubId !== s.userClub || p.squad !== 'senior') return 'A promise needs a senior player and a match to come';
      if (s.promises.some((x) => x.personId === p.id && x.status === 'open')) return 'Already promised';
      if (s.promises.filter((x) => x.status === 'open' && x.clubId === s.userClub).length >= 3) return 'Too many open promises';
      s.promises.push({ id: `pr${++s.serial}`, personId: p.id, clubId: s.userClub, fixtureId: next.id, made: s.day, status: 'open' });
      if (s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return null;
    }
    case 'decide': return decide(s, c.storyId, c.choice);
    case 'nominate': {
      const p = s.people[c.personId];
      if (p?.squad !== 'retired' || !clubsOf(p).includes(s.userClub)) return 'Only your retired players can be nominated';
      if (inducted(s, p.id, s.userClub)) return 'Already in the Hall of Fame';
      if (s.done[`vote:${p.id}:${s.userClub}:${s.season}`]) return 'The panel has already voted this season';
      assess(s, p.id, s.userClub, 'Nominated by the manager');
      return null;
    }
    case 'delegate': s.delegation[c.key] = c.value; if (c.key === 'lineup' && c.value) s.lineup = autoLineup(s, s.userClub); return null;
  }
}

export interface Outcome { state: GameState; error: string | null }

/**
 * The only way the UI changes a career. `rev` is the revision the screen was drawn from,
 * so a double tap replays against a stale revision and does nothing.
 */
export function dispatch(state: GameState, command: Command, rev = state.rev): Outcome {
  if (rev !== state.rev) return { state, error: null };
  const next = structuredClone(state);
  const error = run(next, command);
  if (error) return { state, error };
  next.rev++;
  return { state: next, error: null };
}

