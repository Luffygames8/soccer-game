import { agreedDeal } from './market';
import { members } from './squad';
import { deskCovers, project, tripDays } from './projects';
import { EYE, PROJECTS, ROLE_LINE, ROUND_DAYS, SCOUT_EYE, TRACK, WATCH } from './rules';
import { FAMILY_SKILLS, MONEY, ROLE_WEIGHTS, FAMILIES, SKILLS, YEAR } from './rules';
import { NAMES, REGIONS } from './data';
import type { Assignment, Call, Dossier, GameState, Observation, Person } from './types';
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

/** Watching briefs, free return visits, scouts' advice on file and passing on a player. */
export const watching = (s: GameState): boolean => s.rules >= 12;

/** How well this scout judges this player. From rules 12 it depends on position, age and where they are watched. */
export function judgmentOf(s: GameState, scout: { id: string; judgment: number }, p: Person): number {
  const eye = watching(s) ? SCOUT_EYE[scout.id] : undefined;
  if (!eye) return scout.judgment;
  const fit = (eye.lines.includes(ROLE_LINE[p.role]) ? eye.line : eye.offLine) + (age(p, s.day) <= EYE.youngest ? eye.young : eye.older)
    + (watchedIn(s, p) === eye.region ? eye.home : 0);
  return clamp(Math.round((scout.judgment + fit) * 100) / 100, 0.1, EYE.best);
}

/** What a signing has to beat: a little better than your best in the position, going by what you know of your own. */
export function bar(s: GameState, p: Person): number {
  const best = Math.max(0, ...members(s, s.userClub, 'senior').filter((x) => x.role === p.role && x.id !== p.id).map(ovr));
  return best ? best + WATCH.margin : WATCH.floor;
}

/** What the file on them says to do. Read from the saved report and your own squad, never from the player. */
export function advice(s: GameState, p: Person): Call | null {
  const d = s.dossiers[p.id];
  if (!d?.estimate) return null;
  return d.knowledge < WATCH.enough ? 'again' : (d.estimate.potLow + d.estimate.potHigh) / 2 >= bar(s, p) ? 'sign' : 'pass';
}

/** Whether the whole range falls on one side of the bar, so that another look is unlikely to change the advice. */
export function settled(s: GameState, p: Person): boolean {
  const d = s.dossiers[p.id];
  const level = bar(s, p);
  return !!d?.estimate && d.knowledge >= WATCH.enough && (d.estimate.potLow >= level || d.estimate.potHigh < level);
}

/** Each scout's latest report that came with advice, the most recent first. */
export function opinions(d: Dossier | undefined): Observation[] {
  const seen = new Set<string>();
  return [...(d?.observations ?? [])].reverse().filter((o) => o.call && !seen.has(o.scout) && seen.add(o.scout));
}

/** Sending a scout costs money once. After a first real visit, going back costs only the scout's time (rules 12). */
export const scoutFee = (s: GameState, personId: string | null): number =>
  watching(s) && personId && s.dossiers[personId]?.observations.some((o) => !o.source.startsWith('first:')) ? 0 : MONEY.assignment;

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

export function observe(s: GameState, personId: string, scoutId: string, obsKey: string, source: string, opponent: string, minutes: number, quality: number, match?: string): void {
  const d = dossier(s, personId);
  if (d.observations.some((o) => o.source === obsKey)) return;
  const scout = s.scouts.find((x) => x.id === scoutId)!;
  const p = s.people[personId];
  const judgment = judgmentOf(s, scout, p);
  d.knowledge = Math.min(1, d.knowledge + (0.12 + 0.12 * judgment) * quality);
  d.lastObserved = s.day;
  publish(s, d, scout.id, judgment, obsKey);
  const skills = relevantSkills(p);
  const eye = new Rng(s.seed, 'eye', obsKey);
  const seen = (sign: 1 | -1) => skills.reduce((best, i) =>
    sign * (p.skills[i] + eye.uniform(-6, 6)) > sign * (p.skills[best] + eye.uniform(-6, 6)) ? i : best, skills[0]);
  const good = SKILLS[seen(1)].toLowerCase(), weak = SKILLS[seen(-1)].toLowerCase();
  const stage = quality === 1 ? 'in a competitive match' : quality === 0.6 ? 'in a short cameo' : 'in training only';
  d.strength = `Their ${good} stood out ${stage}.`;
  const played = watching(s) && d.observations.some((o) => o.minutes > 0);
  d.risk = minutes === 0 && played ? `No match this time; ${weak} looked a concern in training.` : minutes === 0 ? `No match evidence yet; ${weak} looked a concern in training.` : `Their ${weak} was tested against ${opponent} and did not convince.`;
  const e = d.estimate!;
  const obs: Observation = {
    day: s.day, scout: scout.name, source: obsKey, opponent, minutes, quality,
    note: `${source}: ${d.strength} ${d.risk}`, knowledge: d.knowledge,
    current: [e.low, e.high], potential: [e.potLow, e.potHigh], currentMid: e.current,
  };
  if (watching(s)) {
    if (p.seasons.some((l) => l.apps > 0)) obs.pro = true;
    if (match) obs.match = match;
    // Nobody advises on a player who is already yours.
    if (p.clubId !== s.userClub) { obs.call = advice(s, p)!; obs.bar = Math.round(bar(s, p) * 10) / 10; }
  }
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
    if (!watching(s) && s.assignments.some((a) => a.personId === personId)) return 'Another scout is already watching';
  } else {
    if (!region || !(REGIONS as readonly string[]).includes(region)) return 'Unknown region';
    // Never charge for a trip that cannot find anyone.
    const leads = regionLeads(s, region).length;
    if (!leads) return 'No new leads';
    if (leads <= PER_SEARCH * s.assignments.filter((a) => !a.personId && a.region === region).length) return 'Search underway';
  }
  const fee = scoutFee(s, personId);
  if (!fee) return null;
  if (spendable(s, s.userClub).cash < fee) return 'Not enough uncommitted money';
  return fundingError(s, s.userClub, 0, fee);
}

/** Why a watching brief, rather than one trip, cannot be set. */
export function watchError(s: GameState, personId: string | null): string | null {
  if (!watching(s)) return 'Watching briefs start next season';
  const p = personId ? s.people[personId] : undefined;
  if (!p) return 'Choose a player to watch';
  if (!sameMarket(s, s.userClub, p)) return 'Players abroad can only be scouted one trip at a time';
  return p.squad === 'academy' ? 'Another club has them in its academy' : null;
}

export function assign(s: GameState, scoutId: string, personId: string | null, region: string | null, watch?: boolean): void {
  const a: Assignment = { id: `a${++s.serial}`, scoutId, personId, region, start: s.day, due: s.day + tripDays(s, s.userClub, personId ? watchedIn(s, s.people[personId]) : region) };
  if (watch) a.visit = 1;
  const fee = scoutFee(s, personId);
  if (fee) spend(s, s.userClub, fee, `scout:${a.id}`, 'scouting', 'Scouting assignment');
  if (personId) delete s.dossiers[personId]?.passed;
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

/** Bring a scout home from a player at once. No report, and no money back. */
export function recall(s: GameState, scoutId: string): string | null {
  if (!watching(s)) return 'Scouts can be recalled from next season';
  if (!s.assignments.some((a) => a.scoutId === scoutId && a.personId)) return 'This scout is not watching a player';
  s.assignments = s.assignments.filter((a) => a.scoutId !== scoutId);
  // Staff would only send them straight back, so calling someone home takes scouting into your own hands.
  if (s.delegation.scouting) s.delegation.scouting = false;
  return null;
}

/** Decide against a player. Anyone watching them comes home; the file, and any place on the shortlist, are kept. */
export function pass(s: GameState, personId: string): string | null {
  if (!watching(s)) return 'You can pass on players from next season';
  const p = s.people[personId], d = s.dossiers[personId];
  if (!p || !d?.estimate) return 'There is no report on them yet';
  if (p.clubId === s.userClub) return 'Already one of yours';
  if (agreedDeal(s, personId)) return 'A deal for them is already agreed';
  d.passed = s.day;
  s.assignments = s.assignments.filter((a) => a.personId !== personId);
  return null;
}

export function reopen(s: GameState, personId: string): string | null {
  const d = s.dossiers[personId];
  if (d?.passed === undefined) return 'You have not passed on them';
  delete d.passed;
  return null;
}

/** When a scout who starts out on `from` reports next: after a senior's next match that leaves time to travel. Null when none is left. */
function nextVisit(s: GameState, p: Person, from = s.day): number | null {
  const soonest = from + tripDays(s, s.userClub, watchedIn(s, p));
  if (p.squad !== 'senior') return soonest;
  // Next season's fixtures are not drawn yet, but every club plays on every round day.
  const season = Math.floor(from / YEAR);
  if (season > s.season) { const round = ROUND_DAYS.find((d) => season * YEAR + d + 1 >= soonest); return round === undefined ? null : season * YEAR + round + 1; }
  const days = s.fixtures.filter((f) => f.season === s.season && !f.result && (f.home === p.clubId || f.away === p.clubId) && f.day + 1 >= soonest).map((f) => f.day);
  return days.length ? Math.min(...days) + 1 : null;
}

/** The day a brief set today would end if it ran to every visit. The first is an ordinary trip. */
export function watchEnds(s: GameState, p: Person): number {
  let day = s.day + tripDays(s, s.userClub, watchedIn(s, p));
  for (let visit = 1; visit < WATCH.visits; visit++) {
    const next = nextVisit(s, p, day);
    if (next === null) break;
    day = next;
  }
  return day;
}

/** A brief stops the day its player can no longer be signed. */
function endLostBriefs(s: GameState): void {
  s.assignments = s.assignments.filter((a) => {
    if (a.visit === undefined) return true;
    const p = s.people[a.personId!];
    if (p.clubId === s.userClub) return false;
    const why = p.squad === 'retired' || p.squad === 'departed' ? 'They have left the game' : watchError(s, p.id);
    if (!why) return true;
    s.inbox.push({ id: `in-end-${a.id}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `Watch ended: ${fullName(p)}`, body: `${why}. ${s.scouts.find((x) => x.id === a.scoutId)!.name} is free again.` });
    return false;
  });
}

/** Which way a report points, even one whose scout still wants another look. */
export const lean = (o: Observation): 'sign' | 'pass' => (o.call === 'sign' || o.call === 'pass' ? o.call : (o.potential[0] + o.potential[1]) / 2 >= o.bar! ? 'sign' : 'pass');
/** What a report says, in words: a verdict, or the way an undecided scout is leaning. */
export const says = (o: Observation): string => (o.call === 'again' ? `needs to see more, leaning ${lean(o)}` : `says ${o.call}`);

/** The news in a watching scout's report: what moved since their last look, and whether it is time to decide. */
function briefNews(s: GameState, p: Person, scout: string, more: number | null): string {
  const mine = s.dossiers[p.id].observations.filter((o) => o.scout === scout && o.call);
  const now = mine.at(-1)!, before = mine.at(-2);
  const moved = before && before.currentMid !== now.currentMid ? ` Estimate ${before.currentMid} to ${now.currentMid}.` : '';
  const turned = before && lean(before) !== lean(now) ? ' That is a change of mind.' : '';
  const other = opinions(s.dossiers[p.id]).find((o) => o.scout !== scout);
  return `${scout} ${says(now)}.${turned}${moved}${more !== null ? ' Still watching.' : `${other ? ` ${other.scout} ${says(other)}.` : ''} The watch is over: sign, pass or look again.`}`;
}

export function completeAssignments(s: GameState): void {
  if (watching(s)) { noteReached(s); endLostBriefs(s); }
  const onward: Assignment[] = [];
  for (const a of s.assignments.filter((x) => x.due <= s.day)) {
    const scout = s.scouts.find((x) => x.id === a.scoutId)!;
    // Later visits in a brief get a key of their own without using up an id: ids also number new players.
    const visit = (a.visit ?? 1) > 1 ? `${a.id}:${a.visit}` : a.id;
    const rng = new Rng(s.seed, 'trip', visit);
    if (a.personId) {
      const p = s.people[a.personId];
      if (p.squad !== 'retired' && p.squad !== 'departed') {
        let opponent = 'a regional youth side', minutes = 0, quality = 0.4, source = 'Training session', match: string | undefined;
        if (p.squad === 'senior') {
          const games = [...s.fixtures].reverse().filter((f) => f.result && f.day >= s.day - 30 && f.result.players.some((m) => m.personId === p.id));
          // Someone who has just moved between leagues has games in both, listed league by league: take the latest.
          const last = games.every((f) => f.competition === games[0].competition) ? games[0] : [...games].sort((a, b) => b.day - a.day)[0];
          const again = watching(s) && s.dossiers[p.id]?.observations.some((o) => o.match === last?.id && o.scout === scout.name);
          if (last && !again) {
            const m = last.result!.players.find((x) => x.personId === p.id)!;
            opponent = s.clubs[last.home === m.clubId ? last.away : last.home].short;
            minutes = m.minutes; quality = m.minutes >= 45 ? 1 : 0.6; source = 'League match'; match = last.id;
          }
        } else if (rng.chance(0.5)) {
          opponent = rng.pick(['a strong academy XI', 'a county select side', 'an older reserve team']);
          minutes = rng.chance(0.7) ? 90 : 25; quality = minutes >= 45 ? 1 : 0.6; source = 'Competitive youth fixture';
        }
        observe(s, p.id, scout.id, visit, source, opponent, minutes, quality, match);
        if (a.visit !== undefined) {
          const due = a.visit < WATCH.visits && !settled(s, p) ? nextVisit(s, p) : null;
          if (due !== null) onward.push({ ...a, visit: a.visit + 1, start: s.day, due });
          // With scouting in the staff's hands you hear only when there is something to decide.
          if (due === null || !s.delegation.scouting) s.inbox.push({ id: `in-${visit}`, day: s.day, title: `${due === null ? 'Decide on' : 'Watching'} ${fullName(p)}`, body: briefNews(s, p, scout.name, due), rank: 2, link: `player:${p.id}` });
        } else s.inbox.push({ id: `in-${a.id}`, day: s.day, title: `Scout report: ${fullName(p)}`, body: `${scout.name} filed after ${minutes ? `${minutes} minutes against ${opponent}` : 'a training session'}.`, rank: 2, link: `scout:${p.id}` });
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
  s.assignments = [...s.assignments.filter((x) => x.due > s.day), ...onward];
}

/** Reports from real visits in the last year. */
const recent = (s: GameState, d: Dossier): number => d.observations.filter((o) => !o.source.startsWith('first:') && o.day > s.day - YEAR).length;

/**
 * Scouting handed to the staff (rules 12, off unless chosen): free scouts watch the shortlist, then young prospects
 * still in doubt, then search the region with most unseen names. The scout who judges that player best goes.
 * Staff never sign, pass on or shortlist anyone.
 */
export function staffScouting(s: GameState): void {
  if (!watching(s) || !s.delegation.scouting) return;
  // A scout back today with names stays until tomorrow, so the manager can stop on the results and follow them up.
  const free = s.scouts.filter((x) => !s.assignments.some((a) => a.scoutId === x.id) && !(s.finds ?? []).some((f) => f.scoutId === x.id && f.day === s.day));
  if (!free.length) return;
  const open = Object.values(s.dossiers).filter((d) => {
    const p = s.people[d.personId];
    return d.passed === undefined && p.clubId !== s.userClub && !watchError(s, p.id) && !settled(s, p) && recent(s, d) < WATCH.visits
      && !s.assignments.some((a) => a.personId === p.id) && (d.shortlisted || (p.squad === 'pool' && age(p, s.day) <= 18));
  }).sort((a, b) => Number(b.shortlisted) - Number(a.shortlisted) || a.personId.localeCompare(b.personId));
  for (const d of open) {
    if (!free.length) return;
    const p = s.people[d.personId];
    const scout = [...free].sort((a, b) => judgmentOf(s, b, p) - judgmentOf(s, a, p) || a.id.localeCompare(b.id))[0];
    if (assignmentError(s, scout.id, p.id, null)) continue;
    discover(s, p.id, scout.id);
    const visit = recent(s, d) + 1;
    assign(s, scout.id, p.id, null, true);
    // Reports from the last year count towards the three, so nobody is watched without end.
    s.assignments.at(-1)!.visit = visit;
    free.splice(free.indexOf(scout), 1);
  }
  for (const scout of free) {
    const region = [...REGIONS].sort((a, b) => regionLeads(s, b).length - regionLeads(s, a).length).find((r) => !assignmentError(s, scout.id, null, r));
    if (region) assign(s, scout.id, null, region);
  }
}

export type Outcome = 'made' | 'not' | 'open';
/** What settled a call: the level shown at the manager's club, a regular season, leaving the game, or time running out. */
export type Settled = 'level' | 'regular' | 'left' | 'time';
export interface PastCall { personId: string; day: number; call: 'sign' | 'pass'; outcome: Outcome; by?: Settled }

/** Whether, by the start of `season`, a youngster advised on in season `from` has had their chance. After that the call stands. */
const timeUp = (p: Person, from: number, season: number): boolean => season - from >= TRACK.seasons && age(p, season * YEAR) >= TRACK.age;

/** Whether they played a regular's league minutes in any one season from the advice until time was up, counting every club they had in it. */
export function wasRegular(p: Person, from: number): boolean {
  const total = new Map<number, number>();
  for (const l of p.seasons) if (l.season >= from && !timeUp(p, from, l.season)) total.set(l.season, (total.get(l.season) ?? 0) + l.minutes);
  return [...total.values()].some((minutes) => minutes >= TRACK.regular);
}

/**
 * What became of a player a scout gave a verdict on, from what the manager can see: league minutes anywhere, and the
 * ability shown for players at the manager's own club. Someone already established elsewhere settles nothing.
 */
function outcome(s: GameState, p: Person, o: Observation): Pick<PastCall, 'outcome' | 'by'> {
  const season = Math.floor(o.day / YEAR);
  if (o.reached || (p.clubId === s.userClub && ovr(p) >= o.bar! && (o.pro || !timeUp(p, season, s.season)))) return { outcome: 'made', by: 'level' };
  if (o.pro) return { outcome: 'open' };
  if (wasRegular(p, season)) return { outcome: 'made', by: 'regular' };
  if (p.squad === 'retired' || p.squad === 'departed') return { outcome: 'not', by: 'left' };
  return timeUp(p, season, s.season) ? { outcome: 'not', by: 'time' } : { outcome: 'open' };
}

/** Keep a note, the day it is first seen, that one of the manager's players has reached the level a scout judged them against. */
function noteReached(s: GameState): void {
  for (const p of Object.values(s.people)) {
    const d = p.clubId === s.userClub ? s.dossiers[p.id] : undefined;
    for (const o of d?.observations ?? []) if (o.bar !== undefined && !o.reached && ovr(p) >= o.bar && (o.pro || !timeUp(p, Math.floor(o.day / YEAR), s.season))) o.reached = true;
  }
}

/**
 * Every player a scout came to a verdict on, once each, newest first. Judged by the last verdict of the first season
 * they gave one, before any senior football if there was such a report: going back later never rewrites the record.
 */
export function pastCalls(s: GameState, scout: string): PastCall[] {
  return Object.values(s.dossiers).flatMap((d) => {
    const all = d.observations.filter((x) => x.scout === scout && (x.call === 'sign' || x.call === 'pass'));
    const early = all.filter((x) => Math.floor(x.day / YEAR) === Math.floor(all[0].day / YEAR));
    const o = early.filter((x) => !x.pro).at(-1) ?? early.at(-1);
    return o ? [{ personId: d.personId, day: o.day, call: o.call as 'sign' | 'pass', ...outcome(s, s.people[d.personId], o) }] : [];
  }).sort((a, b) => b.day - a.day || a.personId.localeCompare(b.personId));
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
