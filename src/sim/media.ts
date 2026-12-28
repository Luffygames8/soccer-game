import { type Role, ROLE_LINE, WINDOWS, YEAR, SPONSOR_RANGE } from './rules';
import { answerTalk } from './personality';
import type { Fixture, GameState, Person, Region, Story } from './types';
import { Rng, clamp, mean } from './rng';
import { age, fullName, ovr } from './ratings';
import { members } from './squad';
import { addMilestone } from './milestones';

export const REGIONS_AUD: Region[] = ['home', 'neutral', 'foreign'];
export const avg = (r: Record<Region, number>): number => mean(REGIONS_AUD.map((k) => r[k]));

/** 08: commercial appeal and professional standing move what a buyer will pay, never skill. */
export function marketMultiplier(appeal: number, standing: number, riskWeight: number): number {
  return clamp(1 + 0.002 * (appeal - 50) + riskWeight * (standing - 60), 0.8, 1.18);
}
export function marketFactor(s: GameState, buyer: string, p: Person): { appeal: number; standing: number; market: number } {
  const appeal = 0.55 * avg(p.reach) + 0.3 * avg(p.approval) + 0.15 * p.reputation;
  return { appeal, standing: p.standing, market: marketMultiplier(appeal, p.standing, s.clubs[buyer].riskWeight) };
}

export function outburstRisk(t: Person['traits'], frustration: number): number {
  return clamp(0.03 + 0.22 * t.impulsiveness / 100 + 0.18 * frustration + 0.12 * t.outspokenness / 100
    - 0.2 * t.media / 100 - 0.12 * t.professionalism / 100, 0.01, 0.55);
}

/** The window a plea counts towards: the open one, or the next to open. */
export function pleaKey(s: GameState, personId: string): string {
  const seller = s.people[personId].clubId;
  const d = s.day - s.season * YEAR;
  const next = WINDOWS.findIndex(([, last]) => d <= last);
  return `plea:${personId}:${seller}:${next < 0 ? s.season + 1 : s.season}:${Math.max(0, next)}`;
}

/**
 * 08: a turned-down approach can draw a public plea. Once per player per window it costs attachment,
 * draws attention, lets the seller accept 90% of its floor and reopens talks. Ability is untouched.
 */
export function transferPlea(s: GameState, p: Person, buyer: string): void {
  const seller = p.clubId!;
  const key = pleaKey(s, p.id);
  if (s.done[key]) return;
  // Only a player with a reason to go speaks up: a stronger suitor or real grievance, and a place to win.
  if (s.clubs[buyer].strength < s.clubs[seller].strength && p.frustration < 30) return;
  if (members(s, buyer, 'senior').some((x) => x.role === p.role && ovr(x) >= ovr(p) + 6)) return;
  const t = p.traits;
  const chance = clamp(0.1 + 0.4 * t.outspokenness / 100 + 0.25 * p.frustration / 100 - 0.2 * t.professionalism / 100
    - 0.3 * (p.attachment[seller] ?? 0) / 100, 0, 0.6);
  if (!new Rng(s.seed, 'plea', key).chance(chance)) return;
  s.done[key] = true;
  delete s.done[`rejected:${p.id}:${s.season}`];
  p.attachment[seller] = bump(p.attachment[seller] ?? 0, -8);
  p.attention = bump(p.attention, 12);
  publish(s, {
    id: key, day: s.day, type: 'plea', personId: p.id, clubId: seller, verified: true,
    headline: `${fullName(p)}: "I want the chance to talk"`,
    body: `After ${s.clubs[buyer].name}'s approach was turned down, ${fullName(p)} asked ${s.clubs[seller].short} publicly to let the move happen.`,
    reactions: ['Home supporters feel let down.'],
    effects: ['Attention +12', `Attachment to ${s.clubs[seller].short} -8`, seller === s.userClub ? 'Buyers now know they are open to a move' : 'Seller may accept 90% of the usual price this window'],
  });
}

export const sponsorMultiplier = (globalReach: number): number => clamp(0.9 + 0.002 * globalReach, ...SPONSOR_RANGE);

/** Club reach from one verified story, capped at +5 per region per month. */
export function clubReach(s: GameState, clubId: string, exposure: number, controversy = false): void {
  const c = s.clubs[clubId];
  for (const r of REGIONS_AUD) {
    const local = r === 'home' ? 1 : r === 'neutral' ? 0.75 : 0.5;
    let gain = (100 - c.reach[r]) * exposure * local * 0.04 * (controversy ? 0.5 : 1);
    gain = Math.min(gain, Math.max(0, 5 - c.reachGain[r]));
    c.reach[r] = Math.min(100, c.reach[r] + gain);
    c.reachGain[r] += gain;
  }
}

function confidenceHit(p: Person, approvalLoss: number): void {
  p.confidence = clamp(p.confidence - Math.min(5, Math.abs(approvalLoss) * (1 - p.traits.resilience / 100)), 0, 100);
}
const bump = (v: number, d: number) => clamp(v + d, 0, 100);
const approve = (p: Person, r: Region, d: number) => { p.approval[r] = bump(p.approval[r], d); };

function publish(s: GameState, story: Story): boolean {
  if (s.done[`story:${story.id}`]) return false;
  s.done[`story:${story.id}`] = true;
  s.stories.push(story);
  return true;
}
function cooled(s: GameState, p: Person, type: string): boolean {
  const key = `${type}:${p.id}`;
  if (s.cooldowns[key] !== undefined && s.day - s.cooldowns[key] < 28) return false;
  s.cooldowns[key] = s.day;
  return true;
}

function positive(s: GameState, p: Person, clubId: string, exposure: number): void {
  p.attention = bump(p.attention, 30 * exposure);
  for (const r of REGIONS_AUD) p.reach[r] = bump(p.reach[r], (100 - p.reach[r]) * exposure * 0.05);
  p.reputation = bump(p.reputation, exposure * 2);
  clubReach(s, clubId, exposure);
}

/** Turn one finished fixture into at most a couple of stories drawn from what actually happened. */
export function matchStories(s: GameState, fx: Fixture): void {
  const res = fx.result!;
  for (const clubId of [fx.home, fx.away]) {
    const oppId = clubId === fx.home ? fx.away : fx.home;
    const mine = clubId === fx.home ? res.home.goals : res.away.goals;
    const theirs = clubId === fx.home ? res.away.goals : res.home.goals;
    const club = s.clubs[clubId];
    const score = `${mine}-${theirs}`;
    const squad = res.players.filter((m) => m.clubId === clubId);
    const concededRecently = s.fixtures.filter((f) => f.result && f.day <= fx.day && (f.home === clubId || f.away === clubId))
      .slice(-3).filter((f) => (f.home === clubId ? f.result!.away.goals : f.result!.home.goals) >= 3).length;
    for (const m of squad) {
      const p = s.people[m.personId];
      const rng = new Rng(s.seed, 'story', fx.id, p.id);
      const id = `${fx.id}:${p.id}`;
      const name = fullName(p);
      if (m.goals >= 2 && mine < theirs && theirs >= 3 && concededRecently >= 2 && cooled(s, p, 'defence')) {
        if (rng.chance(outburstRisk(p.traits, p.frustration / 100))) {
          const hit = publish(s, {
            id, day: s.day, type: 'outburst', personId: p.id, clubId, verified: true,
            headline: `${name}: "We can't keep defending like that"`,
            body: `${name} scored ${m.goals} in the ${score} defeat and then pointed at the back line.`,
            reactions: ['Home fans are split.', 'Rival supporters are sharing the quote.'],
            effects: ['Attention +18', 'Neutral approval -8', 'Professional standing -5', 'Defenders\' trust -6'],
            decision: clubId === s.userClub ? { options: [{ id: 'apologise', label: 'Ask for an apology' }, { id: 'back', label: 'Back the player' }], deadline: s.day + 14, chosen: null } : undefined,
          });
          if (hit) {
            p.attention = bump(p.attention, 18); approve(p, 'neutral', -8); p.standing = bump(p.standing, -5); confidenceHit(p, 8);
            for (const d of members(s, clubId, 'senior')) if (ROLE_LINE[d.role as Role] === 'DEF') d.trust = bump(d.trust, -6);
            clubReach(s, clubId, 0.5, true);
          }
        } else {
          publish(s, {
            id, day: s.day, type: 'team', personId: p.id, clubId, verified: true,
            headline: `${name}: "We lose together, we fix it together"`,
            body: `Despite scoring ${m.goals} in the ${score} defeat, ${name} refused to single anyone out.`,
            reactions: ['Supporters applaud the restraint.'], effects: ['Professional standing +2'],
          }) && (p.standing = bump(p.standing, 2));
        }
      } else if (m.goals >= 3 && age(p, s.day) <= 21 && p.traits.outspokenness >= 50 && cooled(s, p, 'predict')) {
        if (publish(s, {
          id, day: s.day, type: 'prediction', personId: p.id, clubId, verified: true,
          headline: `${name}: "One day I'll be the best in the world"`,
          body: `The ${age(p, s.day)}-year-old made the claim after a hat-trick in a ${score} match.`,
          reactions: ['Local fans love the ambition.', 'Neutrals roll their eyes.'],
          effects: ['Attention +16', 'Home approval +3', 'Neutral approval -3'],
        })) { p.attention = bump(p.attention, 16); approve(p, 'home', 3); approve(p, 'neutral', -3); clubReach(s, clubId, 0.6); }
      } else if (m.goals >= 2 && mine >= theirs && cooled(s, p, 'brace')) {
        const exposure = m.goals >= 3 ? 0.75 : 0.45;
        if (publish(s, {
          id, day: s.day, type: 'performance', personId: p.id, clubId, verified: true,
          headline: `${name} ${m.goals >= 3 ? 'hits a hat-trick' : 'strikes twice'} against ${s.clubs[oppId].short}`,
          body: `${m.goals} goals from ${m.shots} shots in the ${score} ${mine > theirs ? 'win' : 'draw'}.`,
          reactions: ['Clips are doing the rounds.'], effects: ['Attention and reach up', `${club.short} reach up`],
        })) positive(s, p, clubId, exposure);
      }
      if (m.goals >= 3) addMilestone(s, p.id, clubId, 'hattrick', 'Hat-trick', `firsthat:${clubId}`) && addMilestone(s, p.id, clubId, 'first', `First hat-trick in ${club.short}'s records`);
    }
    // A leader may defend a keeper who conceded heavily. The same quote never blames.
    const keeper = squad.find((m) => m.role === 'GK' && m.conceded >= 3);
    const captain = club.captainId ? s.people[club.captainId] : null;
    if (keeper && captain && captain.id !== keeper.personId && captain.traits.empathy >= 55 && cooled(s, captain, 'defendkeeper')
      && squad.some((m) => m.personId === captain.id) && !s.done[`story:${fx.id}:${captain.id}`]) {
      const k = s.people[keeper.personId];
      if (publish(s, {
        id: `${fx.id}:${captain.id}`, day: s.day, type: 'defend', personId: captain.id, clubId, verified: true,
        headline: `${fullName(captain)} stands by ${k.last}`,
        body: `"Three of those were on all of us," the captain said of the keeper after the ${score}.`,
        reactions: ['The dressing room takes note.'], effects: ['Captain attachment +5, standing +3', `${k.last} confidence +4`],
      })) {
        captain.attachment[clubId] = bump(captain.attachment[clubId] ?? 0, 5);
        captain.standing = bump(captain.standing, 3);
        k.confidence = bump(k.confidence, 4);
        addMilestone(s, captain.id, clubId, 'leadership', `Stood up for ${fullName(k)} in public`);
      }
    }
    // Apologies are redeemed after three incident-free appearances.
    for (const m of squad) {
      const p = s.people[m.personId];
      if (p.apology?.clubId !== clubId || s.stories.some((x) => x.id === `${fx.id}:${p.id}` && x.type === 'outburst')) continue;
      if (++p.apology.cleanApps >= 3) {
        for (const r of REGIONS_AUD) approve(p, r, 4);
        p.standing = bump(p.standing, 2);
        delete p.apology;
        publish(s, {
          id: `apology:${p.id}:${fx.id}`, day: s.day, type: 'recovery', personId: p.id, clubId, verified: true,
          headline: `${fullName(p)} wins supporters back`, body: 'Three quiet, committed appearances since taking responsibility.',
          reactions: ['Fans accept it.'], effects: ['Approval +4', 'Professional standing +2'],
        });
      }
    }
  }
}

export function decide(s: GameState, storyId: string, choice: string): string | null {
  const story = s.stories.find((x) => x.id === storyId);
  if (!story?.decision || story.decision.chosen) return 'Already settled';
  if (story.type === 'talk') return answerTalk(s, story, choice);
  // Delegation and deadlines answer with 'staff'; anything else must be one of the options offered.
  if (choice !== 'staff' && !story.decision.options.some((o) => o.id === choice)) return 'Not one of the answers';
  const p = s.people[story.personId!];
  story.decision.chosen = choice;
  if (choice === 'apologise') {
    p.apology = { clubId: story.clubId!, cleanApps: 0 };
    p.trust = bump(p.trust, -5);
    story.effects.push('Apology requested: approval +4 and standing +2 after three clean appearances');
  } else if (choice === 'back') {
    p.trust = bump(p.trust, 8);
    for (const d of members(s, story.clubId!, 'senior')) if (ROLE_LINE[d.role] === 'DEF') d.trust = bump(d.trust, -3);
    story.effects.push('You backed them: player trust +8, defenders -3');
  } else story.effects.push('Staff handled it privately');
  return null;
}

export function weeklyMedia(s: GameState): void {
  for (const p of Object.values(s.people)) {
    if (p.squad === 'retired' || p.squad === 'departed') continue;
    p.attnSum += p.attention;
    p.attnWeeks++;
    p.attention = p.attention / 2 < 0.5 ? 0 : p.attention / 2;
    p.confidence += (50 - p.confidence) * 0.25;
    for (const r of REGIONS_AUD) p.approval[r] += (50 - p.approval[r]) * 0.1;
    p.frustration *= 0.9;
  }
}
export function monthlyMedia(s: GameState): void {
  for (const c of Object.values(s.clubs)) c.reachGain = { home: 0, neutral: 0, foreign: 0 };
}
export function quarterlyMedia(s: GameState): void {
  for (const c of Object.values(s.clubs)) {
    for (const r of REGIONS_AUD) if (c.reach[r] > c.establishedReach[r]) c.reach[r] -= (c.reach[r] - c.establishedReach[r]) * 0.05;
  }
}

export function expireDecisions(s: GameState): void {
  for (const st of s.stories) {
    if (st.decision && !st.decision.chosen && (s.day > st.decision.deadline || s.delegation.interviews)) decide(s, st.id, 'staff');
  }
}
