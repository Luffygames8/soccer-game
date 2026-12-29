/**
 * The dressing room: how the manager's players feel and why, and who leads them. Read from trust, frustration
 * and minutes, which the manager already sees or could count. No trait is read or hinted at.
 */
import { ROUND_DAYS, TALK } from './rules';
import type { GameState, Person } from './types';
import { fairTalks, minutesShare, renewalRefusal, rivalRules, talksOn, wishOf } from './personality';
import { needsCover, registered } from './market';
import { appearances } from './careers';
import { clamp } from './rng';

export type Mood = 'Unhappy' | 'Restless' | 'Settled' | 'Happy';
export const MOODS: Mood[] = ['Unhappy', 'Restless', 'Settled', 'Happy'];
export interface Feeling { person: Person; mood: Mood; reason: string; /** They would turn down a new contract today. */ wouldLeave: boolean }

/** Matches they could have played in, so that a new signing is not called neglected. */
const judged = (s: GameState, p: Person): number => (fairTalks(s) ? (p.chances?.club === p.clubId ? p.chances!.minutes.length : 0)
  : s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === p.clubId || f.away === p.clubId)).length);

/** The manager's matches this player has been through since their promises were settled, longest ago first. */
function settledPromises(s: GameState, p: Person): { broken: boolean; ago: number }[] {
  const days = s.fixtures.filter((f) => f.result && (f.home === s.userClub || f.away === s.userClub)).map((f) => f.day).sort((a, b) => a - b);
  const since = (day: number) => days.filter((d) => d > day).length;
  const mine = (x: { personId: string; clubId: string; status: string }) => x.personId === p.id && x.clubId === s.userClub && (x.status === 'kept' || x.status === 'broken');
  return [
    // A start is settled by its match. A promise from a talk runs over several, which are counted off as they pass.
    ...s.promises.filter(mine).map((x) => ({ broken: x.status === 'broken', ago: since(s.fixtures.find((f) => f.id === x.fixtureId)?.day ?? x.made) })),
    ...(s.pledges ?? []).filter(mine).map((x) => ({ broken: x.status === 'broken', ago: Math.max(0, since(x.made) - (TALK.rounds - x.roundsLeft)) })),
  ].sort((a, b) => b.ago - a.ago);
}

export function feeling(s: GameState, p: Person): Feeling {
  // The renewal button's own test, asked early: it need not be their last season.
  const wouldLeave = (rivalRules(s) || !needsCover(s, p.clubId!, p)) && renewalRefusal(s, p) !== null;
  const seen = judged(s, p);
  const share = minutesShare(s, p);
  const settled = settledPromises(s, p);
  const last = settled.at(-1);
  // A fresh break explains any trouble, even beside a promise kept. An old one explains only trust not yet won back.
  const wronged = settled.some((x) => x.broken && x.ago <= TALK.rounds) ? p.trust < 50 || p.frustration >= 30 : !!last?.broken && p.trust < 50;
  const asking = s.stories.some((x) => x.type === 'talk' && x.personId === p.id && x.decision && !x.decision.chosen);
  // Only someone who has said they want to play is troubled by not playing.
  const short = talksOn(s) && seen >= 4 && share < 0.35 && ['minutes', 'stage'].includes(wishOf(s.seed, p));
  const mood: Mood = wouldLeave || p.trust < 35 ? 'Unhappy' : p.frustration >= 30 || p.trust < 45 || short || asking ? 'Restless' : p.trust >= 65 && p.frustration < 15 ? 'Happy' : 'Settled';
  const football = seen ? `${Math.round(share * 100)}% of the football in their last ${seen} ${seen === 1 ? 'match' : 'matches'}` : 'too little football';
  const reason = wouldLeave ? `Would turn down a new contract: ${football}, and little trust left`
    : asking ? 'Waiting for your answer on Home'
    : wronged ? 'You broke a promise to them'
      : short ? `Wants to play: ${football}`
        : p.trust < 45 ? 'Has lost some trust in you'
          : p.frustration >= 30 ? 'Frustrated at the moment'
            : mood === 'Happy' ? (last && !last.broken ? 'You kept your word to them' : 'Trusts you')
              : seen < 4 ? 'Too soon to say' : 'No complaints';
  return { person: p, mood, reason, wouldLeave };
}

/** The whole senior squad, those most in need of attention first. Match-day cover is passing through. */
export const dressingRoom = (s: GameState): Feeling[] => registered(s, s.userClub).map((p) => feeling(s, p))
  .sort((a, b) => MOODS.indexOf(a.mood) - MOODS.indexOf(b.mood) || a.person.trust - b.person.trust || a.person.id.localeCompare(b.person.id));

/** The armband may change hands until this many rounds have been played, and once a season. */
export const CAPTAIN_ROUNDS = 7;
const KEY = 'captain';
/** What being left out already costs a captain; losing the armband costs the same. */
const SLIGHT = 10;

export function captainError(s: GameState, p: Person | undefined): string | null {
  if (p?.clubId !== s.userClub || p.squad !== 'senior') return 'Only one of your senior players can be captain';
  if (p.temporary) return 'Temporary cover cannot be captain';
  const now = s.clubs[s.userClub].captainId;
  if (now === p.id) return 'Already captain';
  const played = s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === s.userClub || f.away === s.userClub)).length;
  // Nobody is credited with leading a season that is already over.
  if (played >= ROUND_DAYS.length) return 'The season is over: choose once the next one starts';
  // Until then a vacant armband can always be filled.
  if (!now) return null;
  if (s.cooldowns[KEY] !== undefined) return 'You have already changed captain this season';
  return played >= CAPTAIN_ROUNDS ? `The captain is settled once ${CAPTAIN_ROUNDS} of the ${ROUND_DAYS.length} rounds are played` : null;
}

/** Give a player the armband. The one who loses it minds as much as a captain who is left out. */
export function nameCaptain(s: GameState, p: Person): void {
  const club = s.clubs[s.userClub];
  const old = club.captainId ? s.people[club.captainId] : null;
  if (old) {
    old.frustration = clamp(old.frustration + SLIGHT, 0, 100);
    // Yearly housekeeping clears this with the season's other waits.
    s.cooldowns[KEY] = s.day;
  }
  club.captainId = p.id;
}

/** Who might lead: long service first. */
export const captainChoices = (s: GameState): Person[] => registered(s, s.userClub)
  .sort((a, b) => appearances(b, s.userClub) - appearances(a, s.userClub) || a.born - b.born || a.id.localeCompare(b.id));
