import { deskCovers, project, tripDays } from './projects';
import { PROJECTS } from './rules';
import { FAMILY_SKILLS, MONEY, ROLE_WEIGHTS, FAMILIES, SKILLS, YEAR } from './rules';
import { NAMES, REGIONS } from './data';
import type { Assignment, Dossier, GameState, Observation, Person } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { fundingError, gbp, post, spend, spendable } from './money';
import { DOMESTIC, leagueOf, marketOf, sameMarket } from './leagues';

export function widths(k: number): { current: number; potential: number } {
  // The epsilon stops floating point noise pushing an exact half-width up a step.
  return { current: Math.ceil(1 + 8 * (1 - k) - 1e-9), potential: Math.ceil(2 + 10 * (1 - k) - 1e-9) };
}

export function estimateCentre(truth: number, width: number, bias: number, noise: number, judgment: number): number {
  return Math.round(truth + width * (0.6 * bias + 0.4 * noise) * (1.4 - 0.6 * judgment));
}

export function dossier(s: GameState, personId: string): Dossier {
  return (s.dossiers[personId] ??= {
    personId, knowledge: 0.15, lastObserved: s.day, observations: [], attrs: null, estimate: null,
    strength: 'Unknown', risk: 'Unknown', shortlisted: false,
  });
}

function relevantSkills(p: Person): number[] {
  return FAMILIES.filter((f) => ROLE_WEIGHTS[p.role][f] >= 10).flatMap((f) => FAMILY_SKILLS[f]);
}

/** How far one skill estimate strays from the report's common error, as a share of the current width. */
const SKILL_NOISE = 0.25;

/** Publish (and cache) an estimate. Draws are keyed by scout, player and observation id. */
function publish(s: GameState, d: Dossier, scoutId: string, judgment: number, obsKey: string): void {
  const p = s.people[d.personId];
  const w = widths(d.knowledge);
  const bias = new Rng(s.seed, 'bias', scoutId, p.id);
  const noise = new Rng(s.seed, 'noise', obsKey, p.id);
  const draw = (r: Rng) => r.uniform(-1, 1);
  const headline = { bias: draw(bias), noise: draw(noise) };
  const current = estimateCentre(ovr(p), w.current, headline.bias, headline.noise, judgment);
  const peak = estimateCentre(p.ceiling, w.potential, draw(bias), draw(noise), judgment);
  const future = Math.max(peak, current);
  d.estimate = {
    current: clamp(current, 1, 99), low: clamp(current - w.current, 1, 99), high: clamp(current + w.current, 1, 99),
    potLow: clamp(future - w.potential, 1, 99), potHigh: clamp(future + w.potential, 1, 99),
  };
  // Every skill carries the report's own error, so averaging them says no more than the headline does.
  // What differs from skill to skill is smaller, which keeps strengths and weaknesses readable.
  const shared = w.current * (0.6 * headline.bias + 0.4 * headline.noise) * (1.4 - 0.6 * judgment);
  d.attrs = p.skills.map((v) => clamp(Math.round(v + shared + w.current * SKILL_NOISE * draw(noise)), 1, 99));
}

export function observe(s: GameState, personId: string, scoutId: string, obsKey: string, source: string, opponent: string, minutes: number, quality: number): void {
  const d = dossier(s, personId);
  if (d.observations.some((o) => o.source === obsKey)) return;
  const scout = s.scouts.find((x) => x.id === scoutId)!;
  const p = s.people[personId];
  d.knowledge = Math.min(1, d.knowledge + (0.12 + 0.12 * scout.judgment) * quality);
  d.lastObserved = s.day;
  publish(s, d, scout.id, scout.judgment, obsKey);
  const skills = relevantSkills(p);
  const eye = new Rng(s.seed, 'eye', obsKey);
  const seen = (sign: 1 | -1) => skills.reduce((best, i) =>
    sign * (p.skills[i] + eye.uniform(-6, 6)) > sign * (p.skills[best] + eye.uniform(-6, 6)) ? i : best, skills[0]);
  const good = SKILLS[seen(1)].toLowerCase(), weak = SKILLS[seen(-1)].toLowerCase();
  const stage = quality === 1 ? 'in a competitive match' : quality === 0.6 ? 'in a short cameo' : 'in training only';
  d.strength = `Their ${good} stood out ${stage}.`;
  d.risk = minutes === 0 ? `No match evidence yet; ${weak} looked a concern in training.` : `Their ${weak} was tested against ${opponent} and did not convince.`;
  const e = d.estimate!;
  const obs: Observation = {
    day: s.day, scout: scout.name, source: obsKey, opponent, minutes, quality,
    note: `${source}: ${d.strength} ${d.risk}`, knowledge: d.knowledge,
    current: [e.low, e.high], potential: [e.potLow, e.potHigh], currentMid: e.current,
  };
  d.observations.push(obs);
}

/**
 * The two trialists on the desk on day one: affordable school-age players in different positions,
 * chosen by seed. Nothing about their ability, seen or hidden, is read.
 */
export function openingTrialists(s: GameState): Person[] {
  const budget = spendable(s, s.userClub).fee;
  const pool = Object.values(s.people)
    .filter((p) => p.squad === 'pool' && age(p, s.day) <= 18 && (p.cost ?? 0) <= budget)
    .sort((a, b) => a.id.localeCompare(b.id));
  const order = new Rng(s.seed, 'opening', s.userClub).shuffle(pool);
  const first = order[0];
  const second = order.find((p) => p.role !== first?.role) ?? order[1];
  return [first, second].filter(Boolean) as Person[];
}

/** A newly discovered player: basic file, no match evidence. */
export function discover(s: GameState, personId: string, scoutId = s.scouts[0].id, by?: string): void {
  if (s.dossiers[personId]) return;
  const d = dossier(s, personId);
  const scout = s.scouts.find((x) => x.id === scoutId)!;
  const key = `first:${personId}:${s.day}`;
  publish(s, d, scout.id, scout.judgment, key);
  const e = d.estimate!;
  d.observations.push({
    day: s.day, scout: by ?? scout.name, source: key, opponent: '-', minutes: 0, quality: 0,
    note: 'First file opened from registration details and a short look. No match evidence.',
    knowledge: d.knowledge, current: [e.low, e.high], potential: [e.potLow, e.potHigh], currentMid: e.current,
  });
  const p = s.people[personId];
  // Only someone the manager's club could sign starts a race for their signature.
  if (p.squad === 'pool' && sameMarket(s, s.userClub, p)) {
    p.poolDeadline = s.day + new Rng(s.seed, 'deadline', p.id, s.day).int(20, 45);
    p.discoveredBy ??= s.userClub;
  }
}

/** Unseen players a search of this region could still turn up. Booking and return use the same test. */
export const regionLeads = (s: GameState, region: string): Person[] =>
  Object.values(s.people).filter((p) => p.squad === 'pool' && marketOf(p) === DOMESTIC && !s.dossiers[p.id] && NAMES[p.nat].region === region);
const PER_SEARCH = 2;

export const LOCAL_CONTACT = 'Local contact';

/**
 * The desk's local network: at each intake, one unseen name from its region, chosen by seed with nothing
 * about ability read. A basic file only. No scout travels, nothing is spent and rivals can still sign them.
 */
export function localTip(s: GameState, intake: 0 | 1): void {
  if (s.rules < 4 || !PROJECTS.desk.tips) return;
  const desk = project(s, s.userClub, 'desk');
  const key = `tip:${s.userClub}:${s.season}:${intake}`;
  if (!desk || s.done[key]) return;
  const leads = regionLeads(s, desk.region!).sort((a, b) => a.id.localeCompare(b.id));
  if (!leads.length) return;
  s.done[key] = true;
  const p = new Rng(s.seed, 'tip', s.season, intake, desk.region!).pick(leads);
  discover(s, p.id, s.scouts[0].id, LOCAL_CONTACT);
  s.inbox.push({ id: `in-tip-${s.season}-${intake}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `Local tip: ${fullName(p)}`, body: `A contact in ${desk.region} passed on the name. Basic details only, and other clubs can sign them.` });
}

/** Where a scout travels to watch this player: a player abroad is watched where their league is. */
function watchedIn(s: GameState, p: Person): string {
  const league = marketOf(p);
  return league === leagueOf(s, s.userClub) ? NAMES[p.nat].region : s.leagues!.find((l) => l.id === league)!.region;
}

export function assignmentError(s: GameState, scoutId: string, personId: string | null, region: string | null): string | null {
  if (!s.scouts.some((x) => x.id === scoutId)) return 'Unknown scout';
  if (s.assignments.some((a) => a.scoutId === scoutId)) return 'This scout is already out on an assignment';
  if (personId) {
    const p = s.people[personId];
    if (!p || p.squad === 'retired' || p.squad === 'departed') return 'Player is no longer active';
    if (p.clubId === s.userClub) return 'Already one of yours';
    if (s.assignments.some((a) => a.personId === personId)) return 'Another scout is already watching';
  } else {
    if (!region || !(REGIONS as readonly string[]).includes(region)) return 'Unknown region';
    // Never charge for a trip that cannot find anyone.
    const leads = regionLeads(s, region).length;
    if (!leads) return 'No new leads';
    if (leads <= PER_SEARCH * s.assignments.filter((a) => !a.personId && a.region === region).length) return 'Search underway';
  }
  if (spendable(s, s.userClub).cash < MONEY.assignment) return 'Not enough uncommitted money';
  return fundingError(s, s.userClub, 0, MONEY.assignment);
}

export function assign(s: GameState, scoutId: string, personId: string | null, region: string | null): void {
  const a: Assignment = { id: `a${++s.serial}`, scoutId, personId, region, start: s.day, due: s.day + tripDays(s, s.userClub, personId ? watchedIn(s, s.people[personId]) : region) };
  spend(s, s.userClub, MONEY.assignment, `scout:${a.id}`, 'scouting', 'Scouting assignment');
  s.assignments.push(a);
  // Once a scout is out again, their last search can no longer be followed up.
  if (s.finds) s.finds = s.finds.filter((f) => f.scoutId !== scoutId);
}

/** The desk's follow-up: send the returning scout straight to one of the names, at the usual fee and time. */
export function followUpError(s: GameState, findId: string, personId: string): string | null {
  const find = (s.finds ?? []).find((f) => f.id === findId);
  if (!find || !find.personIds.includes(personId)) return 'That search can no longer be followed up';
  if (!deskCovers(s, s.userClub, find.region, find.day)) return 'Follow-ups come with a scouting desk in that region';
  if (s.people[personId].squad !== 'pool') return 'No longer available to follow';
  return assignmentError(s, find.scoutId, personId, null);
}

export function completeAssignments(s: GameState): void {
  for (const a of s.assignments.filter((x) => x.due <= s.day)) {
    const scout = s.scouts.find((x) => x.id === a.scoutId)!;
    const rng = new Rng(s.seed, 'trip', a.id);
    if (a.personId) {
      const p = s.people[a.personId];
      if (p.squad !== 'retired' && p.squad !== 'departed') {
        let opponent = 'a regional youth side', minutes = 0, quality = 0.4, source = 'Training session';
        if (p.squad === 'senior') {
          const games = [...s.fixtures].reverse().filter((f) => f.result && f.day >= s.day - 30 && f.result.players.some((m) => m.personId === p.id));
          // Someone who has just moved between leagues has games in both, listed league by league: take the latest.
          const last = games.every((f) => f.competition === games[0].competition) ? games[0] : [...games].sort((a, b) => b.day - a.day)[0];
          if (last) {
            const m = last.result!.players.find((x) => x.personId === p.id)!;
            opponent = s.clubs[last.home === m.clubId ? last.away : last.home].short;
            minutes = m.minutes; quality = m.minutes >= 45 ? 1 : 0.6; source = 'League match';
          }
        } else if (rng.chance(0.5)) {
          opponent = rng.pick(['a strong academy XI', 'a county select side', 'an older reserve team']);
          minutes = rng.chance(0.7) ? 90 : 25; quality = minutes >= 45 ? 1 : 0.6; source = 'Competitive youth fixture';
        }
        observe(s, p.id, scout.id, a.id, source, opponent, minutes, quality);
        s.inbox.push({ id: `in-${a.id}`, day: s.day, title: `Scout report: ${fullName(p)}`, body: `${scout.name} filed after ${minutes ? `${minutes} minutes against ${opponent}` : 'a training session'}.`, rank: 2, link: `scout:${p.id}` });
      }
    } else {
      const picks = rng.shuffle(regionLeads(s, a.region!).sort((x, y) => x.id.localeCompare(y.id))).slice(0, PER_SEARCH);
      if (picks.length) (s.finds ??= []).push({ id: a.id, scoutId: scout.id, region: a.region!, day: s.day, personIds: picks.map((p) => p.id) });
      for (const p of picks) discover(s, p.id, scout.id);
      // Others can take the last names while the scout travels. The fee comes back, once.
      if (!picks.length) post(s, s.userClub, MONEY.assignment, `scoutrefund:${a.id}`, 'scouting', 'Scouting fee refunded');
      s.inbox.push({
        id: `in-${a.id}`, day: s.day, title: `${a.region} trip: ${picks.length ? `${picks.length} found` : 'nobody new'}`,
        body: picks.length ? picks.map(fullName).join(', ') : `The last leads were gone before ${scout.name} arrived. The ${gbp(MONEY.assignment)} fee has been refunded.`, rank: 2, link: 'scout',
      });
    }
  }
  s.assignments = s.assignments.filter((x) => x.due > s.day);
}

/** Old evidence fades; snapshots stay. */
export function decayKnowledge(s: GameState): void {
  for (const d of Object.values(s.dossiers)) {
    if (s.day - d.lastObserved >= YEAR) d.knowledge = Math.max(0.15, d.knowledge - 0.1);
  }
}

/** Coaching staff view of your own player's ceiling: a range, stable within a season. */
export function ownPotential(s: GameState, p: Person): [number, number] {
  const k = 0.6, w = widths(k);
  const bias = new Rng(s.seed, 'staff', p.clubId ?? '', p.id);
  const noise = new Rng(s.seed, 'staffnoise', p.id, s.season);
  const centre = Math.max(estimateCentre(p.ceiling, w.potential, bias.uniform(-1, 1), noise.uniform(-1, 1), 0.65), Math.round(ovr(p)));
  return [clamp(centre - w.potential, 1, 99), clamp(centre + w.potential, 1, 99)];
}
