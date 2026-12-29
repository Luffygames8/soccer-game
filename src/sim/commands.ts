import { buyProject } from './projects';
import { fillPlaces, handToStaff, setPlaces } from './coaching';
import { APPROACH, FORMATIONS, LAST_DAY, YEAR, type Approach, type Family, PROJECTS, type ProjectKind } from './rules';
import { blocking, expiringContracts, pendingDecisions } from './decisions';
import type { Delegation, GameState } from './types';
import { newGame } from './generate';
import { nextFixture, playRound, rollover, seasonComplete, startSeason, tick } from './season';
import { assign, assignmentError, discover, dossier, followUpError, openingTrialists, pass, recall, reopen, watchError } from './scout';
import { answerBid, promote, promoteError, endCover, register, registerError, release, releaseError, renew, renewError, signTrial, signTrialError, userBid, offerTrial, pauseError, queueTrial, queueTrialError, windowOpen } from './market';
import { applyStaffPlan, planned, retrainError, seasonPlans } from './plans';
import { FAMILIES, type Role } from './rules';
import { decide } from './media';
import { assess, clubsOf, inducted } from './legacy';
import { autoLineup } from './squad';
import { captainError, nameCaptain } from './dressing';

export type Command =
  | { type: 'advance' } | { type: 'play' } | { type: 'endSeason'; letContractsLapse?: boolean }
  | { type: 'declineOffers' }
  | { type: 'lineup'; xi: (string | null)[] } | { type: 'autoLineup' }
  | { type: 'tactics'; formation: string; approach: Approach }
  | { type: 'plan'; when: 'behind' | 'ahead'; approach: Approach | null }
  | { type: 'captain'; personId: string }
  | { type: 'scout'; scoutId: string; personId: string | null; region: string | null; watch?: boolean }
  | { type: 'recall'; scoutId: string }
  | { type: 'pass'; personId: string } | { type: 'reopen'; personId: string }
  | { type: 'followUp'; findId: string; personId: string }
  | { type: 'pauseReports'; value: boolean }
  | { type: 'shortlist'; personId: string }
  | { type: 'signTrial'; personId: string; to: 'senior' | 'academy'; wage?: number }
  | { type: 'bid'; personId: string; fee: number; wage?: number }
  | { type: 'answerBid'; bidId: string; answer: 'accept' | 'decline' | 'counter'; counter?: number }
  | { type: 'promote'; personId: string } | { type: 'release'; personId: string } | { type: 'renew'; personId: string } | { type: 'register'; personId: string }
  | { type: 'focus'; personId: string; focus: Family | null }
  | { type: 'retrain'; personId: string; role: Role | null }
  | { type: 'staffPlan'; personId: string }
  | { type: 'promise'; personId: string }
  | { type: 'decide'; storyId: string; choice: string }
  | { type: 'nominate'; personId: string }
  | { type: 'delegate'; key: keyof Delegation; value: boolean }
  | { type: 'project'; kind: ProjectKind; region?: string }
  | { type: 'coach'; personIds: string[] };

export function createCareer(seed: number, userClub?: string): GameState {
  const s = newGame(seed, userClub);
  startSeason(s);
  // Two affordable trialists are on the desk on day one.
  for (const p of openingTrialists(s)) discover(s, p.id);
  s.inbox.push({ id: 'in-welcome', day: 0, title: 'Two trialists are waiting', body: 'Send a scout before the first match, or delegate and play.', rank: 2, link: 'scout' });
  return s;
}

/**
 * Move towards `day`, stopping on arrival of any new decision and never past one that would lapse.
 * A screen is left paused on the choice rather than having it made by the calendar.
 * True if it stopped for search results the manager asked to see; reports due the same day arrive together.
 */
function proceed(s: GameState, day: number, stopOnMail: boolean): boolean {
  const known = new Set(pendingDecisions(s).map((d) => d.id));
  // A local tip is news, not an interruption: it never stops the wait for a report.
  const news = () => s.inbox.filter((m) => !m.id.startsWith('in-tip-')).length;
  const mail = news();
  const found = new Set((s.finds ?? []).map((f) => f.id));
  while (s.day < day) {
    if (pendingDecisions(s).some((d) => d.deadline <= s.day)) return false;
    tick(s);
    if (s.pauseReports && (s.finds ?? []).some((f) => !found.has(f.id))) return true;
    if (pendingDecisions(s).some((d) => !known.has(d.id))) return false;
    if (stopOnMail && news() > mail) return false;
  }
  return false;
}

const WAITING = 'Answer what is waiting first, or let it lapse';

function run(s: GameState, c: Command): string | null {
  switch (c.type) {
    case 'advance': {
      const next = nextFixture(s);
      if (!next) return null;
      const before = s.day;
      proceed(s, next.day, true);
      return s.day === before && blocking(s, next.day).length ? WAITING : null;
    }
    case 'play': {
      if (seasonComplete(s)) return 'The season is over';
      const next = nextFixture(s)!;
      if (blocking(s, next.day).length) return WAITING;
      if (proceed(s, next.day, false)) return null;
      // Something new arrived on the way: the career is saved paused, with the match still to play.
      if (s.day < next.day || blocking(s, next.day).length) return null;
      playRound(s); return null;
    }
    case 'endSeason': {
      if (!seasonComplete(s)) return 'There are matches left to play';
      const end = s.season * YEAR + LAST_DAY;
      if (blocking(s, end).length) return WAITING;
      if (proceed(s, end, false)) return null;
      if (s.day < end || blocking(s, end).length) return null;
      if (!c.letContractsLapse && expiringContracts(s).length) return 'Renew the expiring contracts, or confirm that they may leave';
      rollover(s); return null;
    }
    case 'project':
      return Object.hasOwn(PROJECTS, c.kind) ? buyProject(s, s.userClub, c.kind, c.region ?? null) : 'Unknown project';
    case 'declineOffers':
      for (const d of pendingDecisions(s)) if (d.kind === 'offer') answerBid(s, d.id, 'decline');
      return null;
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
    case 'plan': {
      if (c.when !== 'behind' && c.when !== 'ahead') return 'Unknown plan';
      if (c.approach !== null && !Object.hasOwn(APPROACH, c.approach)) return 'Unknown approach';
      const club = s.clubs[s.userClub];
      const plan = { ...club.plan };
      if (c.approach) plan[c.when] = c.approach; else delete plan[c.when];
      // Nothing is stored for a manager who has no plan.
      if (plan.behind || plan.ahead) club.plan = plan; else delete club.plan;
      return null;
    }
    case 'captain': {
      const p = s.people[c.personId];
      const err = captainError(s, p);
      if (err) return err;
      nameCaptain(s, p);
      return null;
    }
    case 'scout': {
      const err = assignmentError(s, c.scoutId, c.personId, c.region) ?? (c.watch ? watchError(s, c.personId) : null);
      if (err) return err;
      if (c.personId) discover(s, c.personId, c.scoutId);
      assign(s, c.scoutId, c.personId, c.region, c.watch);
      return null;
    }
    case 'followUp': {
      const err = followUpError(s, c.findId, c.personId);
      if (err) return err;
      assign(s, (s.finds!.find((f) => f.id === c.findId)!).scoutId, c.personId, null);
      return null;
    }
    case 'pauseReports': s.pauseReports = c.value; return null;
    case 'recall': return recall(s, c.scoutId);
    case 'pass': return pass(s, c.personId);
    case 'reopen': return reopen(s, c.personId);
    case 'shortlist': {
      const d = dossier(s, c.personId);
      // Shortlisting someone you had passed on takes them up again.
      if (d.passed !== undefined) { delete d.passed; d.shortlisted = true; } else d.shortlisted = !d.shortlisted;
      return null;
    }
    case 'signTrial': {
      const p = s.people[c.personId];
      delete s.dossiers[c.personId]?.passed;
      if (c.to === 'senior' && pauseError(s, c.personId)) return pauseError(s, c.personId);
      // A senior contract on an offered wage is a negotiation; academy places and fees are fixed.
      if (c.to === 'senior' && c.wage !== undefined) {
        const why = offerTrial(s, c.personId, c.wage);
        if (!why && s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
        return why;
      }
      if (c.to === 'senior' && !windowOpen(s)) {
        const why = queueTrialError(s, s.userClub, p);
        if (why) return why;
        queueTrial(s, s.userClub, c.personId);
        return null;
      }
      const err = signTrialError(s, s.userClub, p, c.to);
      if (err) return err;
      signTrial(s, s.userClub, c.personId, c.to);
      if (s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return null;
    }
    case 'bid': delete s.dossiers[c.personId]?.passed; return userBid(s, c.personId, c.fee, c.wage);
    case 'answerBid': {
      const err = answerBid(s, c.bidId, c.answer, c.counter);
      if (!err && s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
      return err;
    }
    case 'promote': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = pauseError(s, p.id) ?? promoteError(s, p);
      if (err) return err;
      promote(s, c.personId);
      return null;
    }
    case 'release': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = releaseError(s, p);
      if (err) return err;
      if (p.temporary) endCover(s, p);
      else release(s, p.id);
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
    case 'register': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      const err = pauseError(s, p.id) ?? registerError(s, p);
      if (err) return err;
      register(s, p.id);
      return null;
    }
    case 'focus': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      if (c.focus !== null && !FAMILIES.includes(c.focus)) return 'No such focus';
      p.focus = c.focus;
      // Also on the older rules, so staff do not undo it when the plans arrive next season.
      p.planOwn = true;
      return null;
    }
    case 'retrain': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      if (c.role !== null) {
        const why = retrainError(s, p, c.role);
        if (why) return why;
        if (p.retrain?.role !== c.role) p.retrain = { role: c.role, done: 0, from: s.day };
      } else delete p.retrain;
      p.planOwn = true;
      return null;
    }
    case 'staffPlan': {
      const p = s.people[c.personId];
      if (p?.clubId !== s.userClub) return 'Not your player';
      if (!planned(s)) return 'Staff plans start next season';
      applyStaffPlan(s, p);
      return null;
    }
    case 'promise': {
      const p = s.people[c.personId];
      const next = nextFixture(s);
      if (!next || p?.clubId !== s.userClub || p.squad !== 'senior') return 'A promise needs a senior player and a match to come';
      if (p.temporary) return 'Temporary cover cannot be promised a start';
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
    case 'coach': return setPlaces(s, c.personIds);
    case 'delegate':
      // Handed to the staff before the first match, their plans start today rather than at the opening.
      if (c.key === 'training' && c.value && !s.delegation.training && planned(s)) {
        s.delegation.training = true;
        if (!s.fixtures.some((f) => f.season === s.season && f.result)) seasonPlans(s, s.day);
      }
      s.delegation[c.key] = c.value;
      if (c.key === 'lineup' && c.value) s.lineup = autoLineup(s, s.userClub);
      // Handing coaching back lets the staff choose afresh; places already in training stay.
      if (c.key === 'coaching' && c.value) handToStaff(s);
      return null;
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
  // A purchase, promotion or release can open or close a coaching place.
  fillPlaces(next, next.userClub);
  next.rev++;
  return { state: next, error: null };
}

