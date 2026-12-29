/**
 * What players want, and the few conversations that follow from it (rules 8). A player asks at most twice a
 * season and one talk is open at a time. A promise made in one is remembered, and keeping or breaking it
 * moves trust. The manager sees what a player says they want, never the traits behind it.
 */
import { TALK, ROUND_DAYS, YEAR } from './rules';
import type { Fixture, GameState, Person, Story } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { members } from './squad';
import { addMilestone } from './milestones';
import { ambitionOf } from './spells';

export const talksOn = (s: GameState): boolean => s.rules >= 8;

export type Wish = 'minutes' | 'improve' | 'settle' | 'stage';
export const WISH_TEXT: Record<Wish, string> = {
  minutes: 'Wants to be playing every week',
  improve: 'Wants to keep getting better',
  settle: 'Wants to make a home here',
  stage: 'Wants to play at the highest level they can',
};
/** The same wish in the player's own words. */
const WISH_SAID: Record<Wish, string> = {
  minutes: 'I want to be playing every week',
  improve: 'I want to keep getting better',
  settle: 'I want to make a home here',
  stage: 'I want to play at the highest level I can',
};

export function wishOf(seed: number, p: Person): Wish {
  const ambition = ambitionOf(seed, p.id);
  const roll = new Rng(seed, 'wish', p.id).next();
  if (ambition >= 65) return roll < 0.6 ? 'stage' : 'minutes';
  if (ambition <= 35) return roll < 0.6 ? 'settle' : 'improve';
  return (['minutes', 'improve', 'settle'] as const)[Math.floor(roll * 3)];
}

/** Rules 10: chances are counted match by match, computer clubs hear refusals too, and promises are weighed. */
export const fairTalks = (s: GameState): boolean => s.rules >= 10;
/** From rules 11 clubs recruit on their own evidence, and willingness to stay no longer bends to squad numbers. */
export const rivalRules = (s: GameState): boolean => s.rules >= 11;

/** Matches the player could have played in since joining, newest last. */
const chances = (p: Person): number[] => (p.chances && p.chances.club === p.clubId ? p.chances.minutes : []);
/** Long enough at the club, and fit for enough of it, for how much they play to mean something. */
const proven = (s: GameState, p: Person): boolean => !fairTalks(s) || chances(p).length >= TALK.sustained;

/**
 * Share of the minutes on offer. From rules 10 that is the recent matches since joining that they were fit for;
 * before, every league match of this season.
 */
export function minutesShare(s: GameState, p: Person): number {
  if (fairTalks(s)) {
    const recent = chances(p);
    return recent.length ? recent.reduce((t, m) => t + m, 0) / (recent.length * 90) : 0;
  }
  const played = s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === p.clubId || f.away === p.clubId)).length;
  const line = p.seasons.find((l) => l.season === s.season && l.clubId === p.clubId);
  return played ? (line?.minutes ?? 0) / (played * 90) : 0;
}

/** An ambitious player left out, who no longer trusts the manager, will not sign again. */
export function renewalRefusal(s: GameState, p: Person): string | null {
  if (!talksOn(s) || !p.clubId || age(p, s.day) > 29 || p.trust >= TALK.refuseTrust) return null;
  const wish = wishOf(s.seed, p);
  if (wish !== 'stage' && wish !== 'minutes') return null;
  return proven(s, p) && minutesShare(s, p) < TALK.refuseShare ? 'They will not renew: too little football, and they no longer believe it will change' : null;
}

export const refusedKey = (season: number, clubId: string, personId: string): string => `refused:${season}:${clubId}:${personId}`;
/**
 * Is this player still refusing to come back? A walkout holds for the rest of the season the player left in
 * and all of the next. Keys are filed under the season of departure.
 */
export const walkedOut = (s: GameState, clubId: string, personId: string): boolean =>
  fairTalks(s) && (!!s.done[refusedKey(s.season, clubId, personId)] || !!s.done[refusedKey(s.season - 1, clubId, personId)]);

/** A regular who wants the highest level will not step down to a clearly weaker club. */
export function moveRefusal(s: GameState, p: Person, buyer: string): string | null {
  if (!talksOn(s) || !p.clubId || wishOf(s.seed, p) !== 'stage' || age(p, s.day) > 29) return null;
  return s.clubs[buyer].strength <= s.clubs[p.clubId].strength - TALK.stepDown && proven(s, p) && minutesShare(s, p) >= 0.5
    ? 'The player declined: they see it as a step down' : null;
}

const openTalk = (s: GameState): boolean => s.stories.some((x) => x.type === 'talk' && x.decision && !x.decision.chosen)
  || (s.pledges ?? []).some((x) => x.status === 'open');

type Kind = 'minutes' | 'promotion';
interface Ask { p: Person; kind: Kind; weight: number }

/** Who has most reason to knock on the door, or nobody. */
function asker(s: GameState): Ask | null {
  const asks: Ask[] = [];
  const seniors = members(s, s.userClub, 'senior').filter((p) => !p.temporary && p.injuredUntil <= s.day);
  for (const p of seniors) {
    const share = minutesShare(s, p);
    if (fairTalks(s) && !chances(p).length) continue;
    if (age(p, s.day) > 30 || share >= TALK.benched || wishOf(s.seed, p) === 'settle') continue;
    asks.push({ p, kind: 'minutes', weight: ambitionOf(s.seed, p.id) * (1 - share) + p.frustration });
  }
  const bar = seniors.map(ovr).sort((a, b) => b - a)[17] ?? 0;
  for (const p of members(s, s.userClub, 'academy')) {
    if (age(p, s.day) >= 17 && ovr(p) >= bar - 3) asks.push({ p, kind: 'promotion', weight: ambitionOf(s.seed, p.id) + 20 });
  }
  const asked = new Set(s.stories.filter((x) => x.type === 'talk' && x.day >= s.season * YEAR).map((x) => x.personId));
  return asks.filter((a) => !asked.has(a.p.id)).sort((a, b) => b.weight - a.weight || a.p.id.localeCompare(b.p.id))[0] ?? null;
}

function startTalk(s: GameState): void {
  if (openTalk(s)) return;
  const ask = asker(s);
  if (!ask) return;
  const { p, kind } = ask;
  const id = `talk:${s.season}:${s.day}:${p.id}`;
  if (s.done[`story:${id}`]) return;
  s.done[`story:${id}`] = true;
  s.stories.push({
    id, day: s.day, type: 'talk', personId: p.id, clubId: s.userClub, verified: true,
    headline: kind === 'minutes' ? `${fullName(p)} wants to play more` : `${fullName(p)} asks about the first team`,
    body: kind === 'minutes' ? `“${WISH_SAID[wishOf(s.seed, p)]}. Where do I stand?”` : '“I think I am ready. Is there a way up for me?”',
    reactions: [], effects: [],
    decision: {
      options: [
        { id: `pledge-${kind}`, label: kind === 'minutes' ? `Promise ${TALK.minutes} minutes in ${TALK.rounds} matches` : `Promise promotion within ${TALK.rounds} matches` },
        { id: 'honest', label: 'Tell them honestly: not yet' },
        { id: 'staff', label: 'Leave it to the staff' },
      ],
      deadline: s.day + 20, chosen: null,
    },
  });
}

export function answerTalk(s: GameState, story: Story, choice: string): string | null {
  if (!story.decision!.options.some((o) => o.id === choice)) return 'Not one of the answers';
  const p = s.people[story.personId!];
  story.decision!.chosen = choice;
  if (choice === 'honest') {
    // Some take it as respect, others as a door closing.
    const takes = (p.traits.professionalism + p.traits.resilience) / 2 >= 50;
    p.trust = clamp(p.trust + (takes ? 4 : -4), 0, 100);
    p.frustration = clamp(p.frustration + (takes ? -10 : 10), 0, 100);
    story.effects.push(takes ? 'They respect the straight answer: trust up' : 'They did not like the answer: trust down');
  } else if (choice === 'staff') story.effects.push('The staff spoke to them');
  else if (p.clubId === s.userClub) {
    const kind: Kind = choice === 'pledge-promotion' ? 'promotion' : 'minutes';
    (s.pledges ??= []).push({ id: story.id, personId: p.id, clubId: s.userClub, kind, made: s.day, roundsLeft: TALK.rounds, minutes: 0, status: 'open' });
    p.trust = clamp(p.trust + pledgeTrust(s, kind).made, 0, 100);
    p.frustration = clamp(p.frustration - 15, 0, 100);
    story.effects.push('Promise made: trust up');
  }
  return null;
}

/** A promotion is often one already planned, so from rules 10 promising it buys less than promising minutes. */
const pledgeTrust = (s: GameState, kind: Kind) => (fairTalks(s) && kind === 'promotion' ? TALK.promotionTrust : TALK.minutesTrust);

function close(s: GameState, pledge: NonNullable<GameState['pledges']>[number], kept: boolean): void {
  const p = s.people[pledge.personId];
  pledge.status = kept ? 'kept' : 'broken';
  p.trust = clamp(p.trust + (kept ? pledgeTrust(s, pledge.kind).kept : -20), 0, 100);
  p.frustration = clamp(p.frustration + (kept ? -10 : 30), 0, 100);
  p.attachment[pledge.clubId] = clamp((p.attachment[pledge.clubId] ?? 0) + (kept ? 3 : -5), 0, 100);
  if (kept) addMilestone(s, p.id, pledge.clubId, 'trust', 'The manager kept their word to them', `trust:${pledge.id}`);
  const outspoken = !kept && p.traits.outspokenness >= 60;
  s.inbox.push({ id: `in-pledge-${pledge.id}`, day: s.day, rank: 2, link: `player:${p.id}`, title: kept ? `${fullName(p)}: promise kept` : `${fullName(p)}: promise broken`, body: kept ? 'They have noticed.' : outspoken ? 'They have said so to the press.' : 'They have taken it badly.' });
  if (outspoken && !s.done[`story:broken:${pledge.id}`]) {
    s.done[`story:broken:${pledge.id}`] = true;
    s.stories.push({ id: `broken:${pledge.id}`, day: s.day, type: 'outburst', personId: p.id, clubId: pledge.clubId, verified: true, headline: `${fullName(p)}: “I was told one thing”`, body: 'The player says a promise about their future was not kept.', reactions: ['Supporters are asking questions.'], effects: ['Trust down'] });
  }
}

/** One entry for each senior player fit to have played in their club's match this round. */
function countChances(s: GameState, round: Fixture[], injuredBefore: Record<string, number>): void {
  const matches = new Map(round.flatMap((f) => [[f.home, f], [f.away, f]] as const));
  const played = new Map(round.flatMap((f) => f.result?.players ?? []).map((m) => [m.personId, m.minutes]));
  for (const p of Object.values(s.people)) {
    const f = p.clubId && p.squad === 'senior' && !p.temporary ? matches.get(p.clubId) : undefined;
    if (!f?.result || (injuredBefore[p.id] ?? p.injuredUntil) > f.day) continue;
    p.chances = { club: p.clubId!, minutes: [...chances(p), played.get(p.id) ?? 0].slice(-TALK.window) };
  }
}

/** After a round's matches: count towards open promises, then let someone new ask. */
export function talkRound(s: GameState, round: Fixture[], injuredBefore: Record<string, number>): void {
  if (!talksOn(s)) return;
  if (fairTalks(s)) countChances(s, round, injuredBefore);
  const mine = round.find((f) => f.home === s.userClub || f.away === s.userClub);
  for (const pledge of s.pledges ?? []) {
    if (pledge.status !== 'open') continue;
    const p = s.people[pledge.personId];
    if (p.clubId !== pledge.clubId) { pledge.status = 'void'; continue; }
    if (pledge.kind === 'promotion' && p.squad === 'senior') { close(s, pledge, true); continue; }
    // A match they could not have played does not count against the promise.
    if (!mine?.result || (injuredBefore[p.id] ?? p.injuredUntil) > mine.day) continue;
    pledge.minutes += mine.result.players.find((m) => m.personId === p.id)?.minutes ?? 0;
    pledge.roundsLeft--;
    if (pledge.kind === 'minutes' && pledge.minutes >= TALK.minutes) close(s, pledge, true);
    else if (pledge.roundsLeft <= 0) close(s, pledge, false);
  }
  const index = ROUND_DAYS.indexOf(s.day - s.season * YEAR);
  if ((TALK.askRounds as readonly number[]).includes(index)) startTalk(s);
}

/** A promise the season ended on is neither kept nor broken. */
export function closeTalks(s: GameState): void {
  for (const pledge of s.pledges ?? []) if (pledge.status === 'open') pledge.status = 'void';
  for (const x of s.stories) if (x.type === 'talk' && x.decision && !x.decision.chosen) { x.decision.chosen = 'staff'; x.effects.push('The season ended first'); }
  if (s.pledges) s.pledges = s.pledges.filter((x) => x.made >= (s.season - 1) * YEAR);
}
