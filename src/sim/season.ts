import { aiCoaching, coachingDelegated, fillPlaces, hasPlaces } from './coaching';
import { graduateReport, joinedAcademy, matchMoments } from './careers';
import { closeTalks, refusedKey, renewalRefusal, rivalRules, talkRound, walkedOut } from './personality';
import { honourPromotions } from './careers';
import { closeYouthSeason, playYouthRound, pruneYouth, youthNudge } from './youth';
import { quietSeasons, setback } from './spells';
import { ACADEMY_PLACES, COVERAGE, FORMATIONS, LAST_DAY, MONEY, POOL, ROLE_LINE, SENIOR_MAX, SENIOR_MIN, YEAR, type Line, type Role, RULES_VERSION, WAGE_PAUSE, FAMILY_SKILLS } from './rules';
import type { Fixture, GameState, Person, SeasonLine, Story } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { autoLineup, lineupProblems, members, available, slotScore } from './squad';
import { simulate } from './match';
import { makeFixtures, table, type Row } from './table';
import { agePlayer, creditTraining, developRound } from './develop';
import { completeAssignments, decayKnowledge, localTip, staffScouting } from './scout';
import { commitments, dayOfSeason, fundingError, gbp, isRecurring, payroll, post, spendable, weeklySettlement } from './money';
import { agreedDeal, beyondLimit, needsCover, releaseError, wouldRefuse, pauseError, seniorPlaces, completeQueued, expireBids, move, promote, promoteError, roundWage, signTrial, signTrialError, wageDemand, endCover, registered } from './market';
import { leftForManager, sight } from './evidence';
import { aiWindow, approachUser, recruitDay, rivalSignings } from './recruit';
import { avg, expireDecisions, matchStories, monthlyMedia, quarterlyMedia, sponsorMultiplier, weeklyMedia } from './media';
import { decideAwards, performances } from './awards';
import { assessRetired, boostsFor, stampScores } from './legacy';
import { addMilestone } from './milestones';
import { gapPlaces, rebuildSquad, stretched } from './planning';
import { DOMESTIC, allClubs, clubsIn, keyTail, leagueIds, leagueOf, marketOf, sameMarket } from './leagues';
import { emptyLine, fillLocalPool, fillPool, fromClub, INTAKE_ROLES, lineCounts, makePerson, makeProspect, takenNames } from './generate';

export function startSeason(s: GameState): void {
  s.fixtures.push(...makeFixtures(s.seed, s.season, s.fixtureClubs));
  const order = new Rng(s.seed, 'lots', s.season).shuffle(s.fixtureClubs);
  s.lots = Object.fromEntries(order.map((id, i) => [id, i]));
  for (const l of s.leagues ?? []) scheduleLeague(s, l.id);
  if (!s.lineup.length || s.delegation.lineup) s.lineup = autoLineup(s, s.userClub);
}

/** This season's matches and tie-break lots for a league other than the player's own. */
export function scheduleLeague(s: GameState, league: string): void {
  const clubs = clubsIn(s, league);
  s.fixtures.push(...makeFixtures(s.seed, s.season, clubs, league));
  const order = new Rng(s.seed, 'lots', s.season, ...keyTail(league)).shuffle(clubs);
  Object.assign(s.lots, Object.fromEntries(order.map((id, i) => [id, i])));
}

export const nextFixture = (s: GameState): Fixture | undefined =>
  s.fixtures.find((f) => f.season === s.season && !f.result && (f.home === s.userClub || f.away === s.userClub));
export const seasonComplete = (s: GameState): boolean => !nextFixture(s);

/** One calendar day, in a fixed order. */
export function tick(s: GameState): void {
  // The day ending now is documented against whoever the player is registered with.
  creditTraining(s);
  s.day++;
  const d = dayOfSeason(s);
  completeAssignments(s);
  staffScouting(s);
  for (const p of Object.values(s.people)) {
    if (p.fitness < 100) p.fitness = Math.min(100, p.fitness + (p.injuredUntil > s.day ? 2 : 5));
  }
  expireBids(s);
  expireDecisions(s);
  rivalSignings(s);
  completeQueued(s);
  if (rivalRules(s)) recruitDay(s);
  else {
    if (d === 8 || d === 172) approachUser(s);
    if (d === 14 || d === 180) aiWindow(s);
  }
  if (d === POOL.midSeasonDay && s.rules >= 4) {
    fillPool(s, 1, takenNames(s));
    localTip(s, 1);
    for (const l of s.leagues ?? []) fillLocalPool(s, l.id, 1, takenNames(s));
  }
  if (d === 168 && !s.delegation.contracts) {
    const expiring = registered(s, s.userClub).filter((p) => p.contract!.until <= s.season);
    if (expiring.length) s.inbox.push({ id: `in-contracts-${s.season}`, day: s.day, rank: 1, link: 'squad', title: `${expiring.length} contracts expire this season`, body: `Renew or lose them: ${expiring.map((p) => p.last).join(', ')}.` });
  }
  if (d % 7 === 6) { weeklySettlement(s, Math.floor(d / 7)); weeklyMedia(s); }
  if (d % 28 === 27) monthlyMedia(s);
  if (d % 91 === 90) quarterlyMedia(s);
  // Cover ends the day the squad can cope again, so no further wages are paid for it.
  releaseCover(s);
}

export function advanceTo(s: GameState, day: number): void {
  while (s.day < day) tick(s);
}

const EMERGENCY_STANDARD = 50;

function emergencyCover(s: GameState, clubId: string, role: Role): Person {
  const id = `p${++s.serial}`;
  const rng = new Rng(s.seed, 'emergency', id);
  const p = makePerson(s.seed, { id, role, age: rng.int(21, 28), target: EMERGENCY_STANDARD, ceiling: 52, day: s.day, ...fromClub(s, clubId, id) }, takenNames(s));
  if (leagueOf(s, clubId) !== DOMESTIC) p.league = leagueOf(s, clubId);
  p.clubId = clubId;
  p.squad = 'senior';
  p.contract = { wage: 500 * 100, until: s.season };
  // Above the maximum they are cover for now, not a member of the squad.
  if (seniorPlaces(s, clubId) >= SENIOR_MAX) p.temporary = true;
  s.people[id] = p;
  s.emergencies.push({ day: s.day, clubId, personId: id });
  return p;
}

/** Temporary cover goes as soon as the club can field eleven without them. */
function releaseCover(s: GameState): void {
  const temps = Object.values(s.people).filter((p) => p.temporary && p.clubId).sort((a, b) => a.id.localeCompare(b.id));
  for (const p of temps) {
    const clubId = p.clubId!;
    if (autoLineup(s, clubId, available(s, clubId).filter((x) => x !== p)).includes(null)) continue;
    const at = clubId === s.userClub ? s.lineup.indexOf(p.id) : -1;
    endCover(s, p);
    // Their place in a hand-picked side goes to the best player of the same kind not already in it.
    if (at >= 0) {
      const slot = FORMATIONS[s.clubs[clubId].formation][at];
      s.lineup[at] = available(s, clubId).filter((x) => !s.lineup.includes(x.id) && (x.role === 'GK') === (slot.role === 'GK'))
        .sort((a, b) => slotScore(b, slot) - slotScore(a, slot) || a.id.localeCompare(b.id))[0]?.id ?? null;
    }
    if (clubId === s.userClub) s.inbox.push({ id: `in-cover-${p.id}-${s.day}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `${fullName(p)}'s cover ends`, body: 'Your own squad can field a side again. Their appearances stay on record.' });
  }
}

/** Guarantee eleven fit players with a keeper, using a logged short contract if nothing else works. */
function fieldable(s: GameState, clubId: string): (string | null)[] {
  let xi = autoLineup(s, clubId);
  for (let guard = 0; guard < 11 && xi.includes(null); guard++) {
    const slot = FORMATIONS[s.clubs[clubId].formation][xi.indexOf(null)];
    emergencyCover(s, clubId, slot.role);
    xi = autoLineup(s, clubId);
  }
  return xi;
}

function recordMatch(s: GameState, f: Fixture): void {
  const res = f.result!;
  for (const m of res.players) {
    const p = s.people[m.personId];
    let line = p.seasons.find((l) => l.season === s.season && l.clubId === m.clubId);
    if (!line) p.seasons.push((line = emptyLine(s.season, m.clubId)));
    const add: Partial<SeasonLine> = {
      apps: 1, starts: m.started ? 1 : 0, minutes: m.minutes, goals: m.goals, assists: m.assists, shots: m.shots, onTarget: m.onTarget,
      chances: m.chances, duels: m.duels, duelsWon: m.duelsWon, faced: m.faced, saves: m.saves, xgFaced: m.xgFaced, conceded: m.conceded,
      onPitchConceded: m.onPitchConceded, cleanSheets: m.cleanSheet ? 1 : 0, ratingSum: m.rating,
    };
    for (const [k, v] of Object.entries(add)) (line as unknown as Record<string, number>)[k] += v as number;
    p.fitness = Math.max(0, p.fitness - (m.minutes / 15) * 3);
    p.recent.form = [...p.recent.form, m.rating].slice(-5);
    const rng = new Rng(s.seed, 'injury', f.id, p.id);
    if (rng.chance(0.012 + (p.fitness < 75 ? 0.02 : 0))) {
      const days = rng.int(8, 60);
      p.injuredUntil = s.day + days;
      setback(s, p, days, [...FAMILY_SKILLS.M, ...FAMILY_SKILLS.P]);
    }
    if (p.debut[m.clubId] === undefined) {
      p.debut[m.clubId] = s.day;
      addMilestone(s, p.id, m.clubId, 'debut', `First-team debut against ${s.clubs[f.home === m.clubId ? f.away : f.home].short}`);
    }
    matchMoments(s, p, m.clubId, m);
  }
}

/** Participation is fixed when the lineups lock: only an injury carried into the match defers a promise. */
function settlePromises(s: GameState, f: Fixture, injuredBefore: Record<string, number>): void {
  for (const pr of s.promises) {
    if (pr.status !== 'open' || (pr.clubId !== f.home && pr.clubId !== f.away)) continue;
    const p = s.people[pr.personId];
    const kept = f.result!.players.some((m) => m.personId === pr.personId && m.started);
    if (!kept && injuredBefore[p.id] > f.day) { pr.fixtureId = 'next'; continue; }
    pr.status = kept ? 'kept' : 'broken';
    pr.fixtureId = f.id;
    p.trust = clamp(p.trust + (kept ? 10 : -15), 0, 100);
    if (kept) p.confidence = clamp(p.confidence + 6, 0, 100);
    else { p.frustration = clamp(p.frustration + 40, 0, 100); p.confidence = clamp(p.confidence - 6, 0, 100); }
    s.inbox.push({
      id: `in-promise-${pr.id}`, day: s.day, rank: 2, link: `player:${p.id}`,
      title: kept ? `Promise kept: ${fullName(p)} started` : `Promise broken: ${fullName(p)}`,
      body: kept ? 'Trust and confidence are up.' : 'You named them for this match and left them out. Trust and confidence are down.',
    });
  }
}

/** Lock every lineup, then simulate, record, and let consequences follow. */
export function playRound(s: GameState): void {
  const next = nextFixture(s)!;
  const round = s.fixtures.filter((f) => f.season === s.season && f.round === next.round && !f.result);
  releaseCover(s);
  if (s.delegation.lineup || lineupProblems(s, s.userClub, s.lineup).length) s.lineup = fieldable(s, s.userClub);
  const xis: Record<string, string[]> = {};
  for (const f of round) {
    for (const c of [f.home, f.away]) xis[c] = (c === s.userClub ? s.lineup : fieldable(s, c)) as string[];
  }
  // Players passed over while fit gather a little frustration.
  for (const c of allClubs(s)) {
    for (const p of members(s, c, 'senior')) {
      if (!xis[c].includes(p.id) && p.injuredUntil <= s.day && s.clubs[c].captainId === p.id) p.frustration = clamp(p.frustration + 10, 0, 100);
    }
  }
  const injuredBefore = Object.fromEntries(Object.values(s.people).map((p) => [p.id, p.injuredUntil]));
  for (const f of round) {
    f.result = simulate(s, f, xis);
    recordMatch(s, f);
  }
  for (const p of Object.values(s.people)) {
    if (!p.clubId) continue;
    const mins = round.flatMap((f) => f.result!.players).find((m) => m.personId === p.id)?.minutes ?? 0;
    p.recent.minutes = [...p.recent.minutes, mins].slice(-4);
  }
  for (const f of round) {
    settlePromises(s, f, injuredBefore);
    for (const c of [f.home, f.away]) {
      const goals = c === f.home ? [f.result!.home.goals, f.result!.away.goals] : [f.result!.away.goals, f.result!.home.goals];
      if (goals[0] < goals[1]) for (const m of f.result!.players) if (m.clubId === c) s.people[m.personId].frustration = clamp(s.people[m.personId].frustration + 15, 0, 100);
    }
    const home = s.clubs[f.home], away = s.clubs[f.away];
    const demand = clamp((0.85 + (away.strength - 60) / 60) * (0.85 + avg(home.reach) / 200), 0.6, Math.min(1.3, home.capacity / 10000));
    post(s, f.home, Math.round(MONEY.baseGate * demand), `gate:${f.id}`, 'gate', `Gate receipts v ${away.short}`);
    matchStories(s, f);
  }
  playYouthRound(s, round, injuredBefore);
  developRound(s, (id) => boostsFor(s, id), injuredBefore);
  talkRound(s, round, injuredBefore);
  expireDecisions(s);
}

function retireChance(p: Person, day: number): number {
  const years = age(p, day) - (p.role === 'GK' ? 2 : 0);
  return years < 32 ? 0 : years <= 33 ? 0.05 : years <= 35 ? 0.18 : years <= 37 ? 0.4 : years <= 39 ? 0.75 : 1;
}

const lastClub = (s: GameState, p: Person): string =>
  [...s.transfers].reverse().find((t) => t.personId === p.id && t.from)?.from ?? p.seasons.at(-1)?.clubId ?? clubsIn(s, marketOf(p))[0];

function retire(s: GameState, p: Person): void {
  const last = p.clubId;
  // A free agent abroad is filed under their last real club, never one of the manager's league.
  addMilestone(s, p.id, last ?? (marketOf(p) === DOMESTIC ? s.userClub : lastClub(s, p)), 'retired', `Retired at ${age(p, s.day)}`);
  move(s, p, null, 'retired', 0);
  if (last === s.userClub) s.inbox.push({ id: `in-ret-${p.id}`, day: s.day, title: `${fullName(p)} retires`, body: 'Their career is archived. See Club for honours.', rank: 2, link: `player:${p.id}` });
}

/** Keep every club legal: promote, then sign free agents, then logged emergency cover. */
function coverSquad(s: GameState, clubId: string): void {
  // Players the manager chose to let go are not signed straight back by squad cover.
  const gone = new Set(clubId === s.userClub && !s.delegation.contracts
    ? s.transfers.filter((t) => t.day === s.day - 1 && t.from === clubId && !t.to).map((t) => t.personId) : []);
  const squad = () => members(s, clubId, 'senior');
  const want = 22;
  for (let guard = 0; guard < 40; guard++) {
    const counts = lineCounts(squad());
    // From rules 11 a line below cover is filled before any line that only lacks a spare.
    const short = (rivalRules(s) ? (Object.keys(COVERAGE) as Line[]).find((l) => counts[l] < COVERAGE[l]) : undefined)
      ?? (Object.keys(COVERAGE) as Line[]).find((l) => counts[l] < COVERAGE[l] + (l === 'GK' ? 0 : 1));
    if (!short && squad().length >= want) return;
    if (seniorPlaces(s, clubId) >= SENIOR_MAX) {
      // A computer club with a full squad and a line short of cover lets its weakest spare player go (rules 11).
      // The manager's own players are never let go for them.
      const gap = (Object.keys(COVERAGE) as Line[]).some((l) => counts[l] < COVERAGE[l]);
      if (!gap || !rivalRules(s) || clubId === s.userClub) return;
      const spare = squad().filter((p) => counts[ROLE_LINE[p.role]] > COVERAGE[ROLE_LINE[p.role]] && !releaseError(s, p))
        .sort((a, b) => ovr(a) - ovr(b) || a.id.localeCompare(b.id))[0];
      if (!spare) return;
      move(s, spare, null, 'free', 0);
      // Or the next pass could sign him straight back and make no progress.
      gone.add(spare.id);
      continue;
    }
    const thin = (['GK', 'DEF', 'MID', 'FWD'] as Line[]).sort((a, b) => counts[a] / COVERAGE[a] - counts[b] / COVERAGE[b])[0];
    const line = short ?? thin;
    const fits = (p: Person) => ROLE_LINE[p.role] === line;
    const level = sight(s, clubId);
    const best = (a: Person, b: Person) => level(b) - level(a) || a.id.localeCompare(b.id);
    // The manager's squad waits out a refusal like any other offer. A side that would be illegal without the
    // player does not, though someone who has not turned them down is still taken first.
    const waiting = (p: Person) => clubId === s.userClub && pauseError(s, p.id) !== null;
    const illegal = counts[line] < COVERAGE[line] || squad().length < SENIOR_MIN;
    // Cheap filters, then the total order, then the first that passes: `promoteError` and `signTrialError`
    // must stay pure (no writes, no dice), or skipping the rest would change results.
    const graduates = members(s, clubId, 'academy').filter((p) => fits(p) && age(p, s.day) >= 18).sort(best);
    const frees = Object.values(s.people).filter((p) => (p.squad === 'free' || p.squad === 'pool') && fits(p) && age(p, s.day) >= 18
      && !leftForManager(s, clubId, p, sameMarket(s, s.userClub, p)) && !gone.has(p.id)
      && (illegal || !beyondLimit(s, clubId, p, roundWage(wageDemand(s, p))))).sort(best);
    const pick = (paused: boolean) => [graduates.find((p) => waiting(p) === paused && !promoteError(s, p)),
      frees.find((p) => waiting(p) === paused && !signTrialError(s, clubId, p, 'senior'))] as const;
    let [graduate, free] = pick(false);
    if (!graduate && !free && illegal) [graduate, free] = pick(true);
    // From rules 11 nobody is talked round by a short squad: an emergency signing covers instead.
    if (!graduate && !free && illegal && !rivalRules(s)) free = frees.find((p) => walkedOut(s, clubId, p.id) && !signTrialError(s, clubId, p, 'senior', true));
    if (graduate && (!free || ovr(graduate) >= level(free) - 3)) promote(s, graduate.id);
    else if (free) signTrial(s, clubId, free.id, 'senior');
    else if (short) emergencyFor(s, clubId, line);
    else return;
  }
}

/**
 * A manager who builds the squad by hand is left to it, except where a player who walked out took the club
 * below a legal side: emergency cover takes each such place, so his refusal holds.
 */
function coverWalkouts(s: GameState, clubId: string, told: ReadonlySet<string>): void {
  let owed = [...told].filter((id) => s.done[refusedKey(s.season - 1, clubId, id)]).length;
  for (; owed > 0; owed--) {
    const squad = registered(s, clubId);
    const counts = lineCounts(squad);
    const short = (Object.keys(COVERAGE) as Line[]).find((l) => counts[l] < COVERAGE[l])
      ?? (squad.length < SENIOR_MIN ? (Object.keys(COVERAGE) as Line[]).sort((a, b) => counts[a] / COVERAGE[a] - counts[b] / COVERAGE[b])[0] : null);
    if (!short) return;
    emergencyFor(s, clubId, short);
  }
}

const emergencyFor = (s: GameState, clubId: string, line: Line) =>
  emergencyCover(s, clubId, ({ GK: 'GK', DEF: 'CB', MID: 'CM', FWD: 'ST' } as const)[line]);

/** Goals this season at this league's clubs, most first. */
function scorersOf(s: GameState, league: string): { p: Person; goals: number }[] {
  const clubs = new Set(clubsIn(s, league));
  // Goals count where they were scored, wherever the scorer plays now.
  return Object.values(s.people)
    .map((p) => ({ p, goals: p.seasons.filter((l) => l.season === s.season && clubs.has(l.clubId)).reduce((t, l) => t + l.goals, 0) }))
    .sort((a, b) => b.goals - a.goals || a.p.id.localeCompare(b.p.id));
}

const standings = (rows: Row[]) => rows.map((r, i) => ({ clubId: r.clubId, points: r.points, gd: r.gd, rank: i + 1 }));

/** Prize money, titles and champion milestones for one league. Returns its scorers. */
function closeLeague(s: GameState, league: string, rows: Row[]): { p: Person; goals: number }[] {
  const champion = rows[0].clubId;
  rows.forEach((r, i) => post(s, r.clubId, MONEY.prizePerPlace * (rows.length - 1 - i), `prize:${s.season}:${r.clubId}`, 'prize', `Finished ${i + 1}`));
  const minutesAt = (p: Person) => p.seasons.filter((l) => l.season === s.season && l.clubId === champion).reduce((t, l) => t + l.minutes, 0);
  const winners = Object.values(s.people).filter((p) => minutesAt(p) >= 0.25 * 14 * 90);
  for (const p of winners) for (const l of p.seasons) if (l.season === s.season && l.clubId === champion) l.title = true;
  const scorers = scorersOf(s, league);
  const hero = scorers.find((x) => winners.includes(x.p));
  if (hero) addMilestone(s, hero.p.id, champion, 'decisive', `Top scorer as ${s.clubs[champion].short} won the title`);
  for (const p of winners) addMilestone(s, p.id, champion, 'title', `League champion, season ${s.season + 1}`);
  return scorers;
}

export function rollover(s: GameState): void {
  const key = `rollover:${s.season}`;
  if (s.done[key] || !seasonComplete(s)) return;
  advanceTo(s, s.season * YEAR + LAST_DAY);
  s.done[key] = true;
  // No tick closes the last day of the year.
  creditTraining(s);

  // 1. Freeze table, awards and prizes once.
  const rows = table(s);
  const champion = rows[0].clubId;
  // Ranks in every league, read before anything changes.
  const tables = leagueIds(s).map((league) => (league === DOMESTIC ? rows : table(s, Infinity, league)));
  // Measured once: neither the stamped scores nor another league's awards change what is measured.
  const measured = leagueIds(s).map((league) => performances(s, league));
  stampScores(s, measured);
  decideAwards(s, measured);
  const [scorers, ...abroadScorers] = leagueIds(s).map((league, i) => closeLeague(s, league, tables[i]));
  for (const [i, l] of (s.leagues ?? []).entries()) {
    const own = tables[i + 1];
    const top = abroadScorers[i][0];
    l.history.push({ season: s.season, champion: own[0].clubId, table: standings(own), topScorer: top ? { personId: top.p.id, goals: top.goals } : null });
  }

  // 2. Season lines: captaincy, attachment and club records.
  for (const p of Object.values(s.people)) {
    for (const l of p.seasons) {
      if (l.season !== s.season) continue;
      p.attachment[l.clubId] = clamp((p.attachment[l.clubId] ?? 0) + l.apps * 1.2 + l.goals * 0.5 + (l.title ? 8 : 0), 0, 100);
      l.attachment = p.attachment[l.clubId];
      l.captain = s.clubs[l.clubId].captainId === p.id && l.apps >= 7;
      const avgRating = l.apps ? l.ratingSum / l.apps : 6;
      p.reputation = Math.round(clamp(p.reputation * 0.8 + (ovr(p) - 30) * 0.2 + (avgRating - 6.2) * 6, 0, 100));
    }
  }
  clubRecords(s);

  const userRank = rows.findIndex((r) => r.clubId === s.userClub) + 1;
  const newcomer = members(s, s.userClub).filter((p) => !p.temporary && age(p, s.day) <= 21 && (p.seasons.find((l) => l.season === s.season && s.fixtureClubs.includes(l.clubId))?.apps ?? 0) > 0)
    .sort((a, b) => (b.seasons.at(-1)!.ratingSum / b.seasons.at(-1)!.apps) - (a.seasons.at(-1)!.ratingSum / a.seasons.at(-1)!.apps))[0];
  const promise = [...s.promises].reverse().find((x) => x.made >= s.season * YEAR && x.status !== 'open');
  const sale = [...s.transfers].reverse().find((t) => t.day >= s.season * YEAR && t.from === s.userClub && t.to);
  s.history.push({
    season: s.season,
    table: standings(rows),
    champion, userRank,
    topScorer: scorers[0] ? { personId: scorers[0].p.id, goals: scorers[0].goals } : null,
    surprise: newcomer ? `${fullName(newcomer)}, ${age(newcomer, s.day)}, broke into the side.` : 'No youngster broke through this year.',
    decision: sale ? `Selling ${fullName(s.people[sale.personId])} for ${gbp(sale.fee)} changed the squad.`
      : promise ? `You ${promise.status === 'kept' ? 'kept' : 'broke'} your word to ${fullName(s.people[promise.personId])}.` : 'A steady year with no defining call.',
    next: '',
  });

  // For a manager renewing by hand, a refusal is what the renew button would have told them, so it is judged
  // before retirements and other expiries leave the squad thin.
  // From rules 11 every club is judged this way, whoever handles its contracts.
  const judged = rivalRules(s) ? allClubs(s) : s.delegation.contracts ? [] : [s.userClub];
  const told = new Set(judged.flatMap((c) => members(s, c, 'senior')).filter((p) => wouldRefuse(s, p)).map((p) => p.id));

  // 3. Retirement, archive and induction.
  for (const p of Object.values(s.people)) {
    if (p.squad === 'retired' || p.squad === 'departed') continue;
    if (new Rng(s.seed, 'retire', p.id, s.season).chance(retireChance(p, s.day))) retire(s, p);
  }
  assessRetired(s);

  quietSeasons(s);
  // Academy form is read at promotion time, so the season's lines stay; only the table is closed afterwards.

  // 4. Age, contracts and graduates.
  // Computer clubs below their reserve hold their expiring players until they rebuild, below.
  const pending = new Map<string, { expiring: Person[]; bar: number }>();
  for (const p of Object.values(s.people)) if (p.squad !== 'retired' && p.squad !== 'departed') agePlayer(p, s.day);
  // Temporary cover never outlasts its season.
  for (const p of Object.values(s.people)) {
    if (!p.temporary || !p.clubId) continue;
    if (p.clubId === s.userClub) s.inbox.push({ id: `in-cover-${p.id}-${s.day}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `${fullName(p)}'s cover ends`, body: 'The season is over. Their appearances stay on record.' });
    endCover(s, p);
  }
  for (const c of allClubs(s)) {
    const squad = members(s, c, 'senior').sort((a, b) => ovr(b) - ovr(a));
    const bar = squad.length > 17 ? ovr(squad[17]) - 4 : 0;
    // Judged once, before anyone leaves. The manager's own renewals are never decided this way.
    const tight = stretched(s, c);
    if (tight) pending.set(c, { expiring: [], bar });
    for (const p of squad.filter((x) => x.contract!.until <= s.season)) {
      // A signed agreement cannot be cancelled by the calendar: cover them until it settles.
      if (s.bids.some((b) => b.status === 'agreed' && b.personId === p.id)) { p.contract!.until = s.season + 1; continue; }
      if (tight) { pending.get(c)!.expiring.push(p); continue; }
      const user = c === s.userClub && !s.delegation.contracts;
      const wage = roundWage(wageDemand(s, p));
      const counts = lineCounts(members(s, c, 'senior'));
      const needed = rivalRules(s) ? needsCover(s, c, p) : counts[ROLE_LINE[p.role]] <= COVERAGE[ROLE_LINE[p.role]];
      const rise = wage - p.contract!.wage;
      const room = spendable(s, c, rise).wageRoom >= 0;
      // An extra body brought in to field a side is not renewed into a squad above the maximum.
      // Someone who will not stay goes, unless the club cannot do without them.
      const refused = user || rivalRules(s) ? told.has(p.id) : !needed && renewalRefusal(s, p) !== null;
      if (!user && refused) {
        move(s, p, null, 'free', 0);
        s.done[refusedKey(s.season, c, p.id)] = true;
        if (c === s.userClub) s.inbox.push({ id: `in-exp-${p.id}-${s.season}`, day: s.day, title: `${fullName(p)} leaves`, body: 'They would not sign again.', rank: 2, link: `player:${p.id}` });
      } else if (!user && (needed || (ovr(p) >= bar && room && (seniorPlaces(s, c) <= SENIOR_MAX || !s.emergencies.some((e) => e.personId === p.id))))) {
        // A rise waits if an agreed deal needs the money; staying on current terms costs it nothing.
        p.contract = { wage: room && !fundingError(s, c, rise) ? wage : p.contract!.wage, until: s.season + 1 + new Rng(s.seed, 'renew', p.id, s.season).int(0, 2) };
      } else {
        move(s, p, null, 'free', 0);
        if (refused) s.done[refusedKey(s.season, c, p.id)] = true;
        if (c === s.userClub) s.inbox.push({ id: `in-exp-${p.id}-${s.season}`, day: s.day, title: `${fullName(p)} leaves`, body: 'Their contract expired.', rank: 2, link: `player:${p.id}` });
      }
    }
    // Graduates are judged without the undecided players' places and wages.
    const aside = pending.get(c)?.expiring ?? [];
    for (const p of aside) p.clubId = null;
    for (const p of members(s, c, 'academy').filter((x) => age(x, s.day + 1) >= 19).sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id))) {
      // A promotion leaves room for better players still undecided and any gap left after them. One who
      // fills a gap they cannot is not held back. Nothing is held where squad cover will not run.
      const after = [...members(s, c, 'senior').filter((x) => !s.bids.some((b) => b.status === 'agreed' && b.personId === x.id)), p];
      const better = aside.filter((x) => ovr(x) > ovr(p));
      const line = ROLE_LINE[p.role];
      const keep = c === s.userClub && !s.delegation.squad ? 0
        : lineCounts([...after.slice(0, -1), ...better])[line] < COVERAGE[line] ? gapPlaces(after)
          : better.length + gapPlaces([...after, ...better]);
      // Academy form can tip a close case, never make a weak player strong enough on its own.
      const good = ovr(p) + youthNudge(s, p) >= bar && !promoteError(s, p) && seniorPlaces(s, c) + 1 + keep <= SENIOR_MAX;
      if (good && (c !== s.userClub || s.delegation.contracts)) promote(s, p.id);
      else move(s, p, null, 'free', 0);
    }
    for (const p of aside) p.clubId = c;
  }
  for (const p of Object.values(s.people)) {
    if (p.squad === 'free') {
      if (++p.unattachedSeasons > 2 && !(s.dossiers[p.id]?.shortlisted && sameMarket(s, s.userClub, p)) && !agreedDeal(s, p.id)) { p.squad = 'departed'; }
    } else if (p.squad === 'pool' && age(p, s.day + 1) > 20) p.squad = 'free';
  }

  // 5. New season: money, intake, cover, schedule.
  for (const c of Object.values(s.clubs)) {
    const recurring = s.txns.filter((t) => t.clubId === c.id && t.day >= s.season * YEAR && isRecurring(t.kind)).reduce((t, x) => t + x.amount, 0);
    c.priorSurplus = recurring;
    c.sponsor = sponsorMultiplier(avg(c.reach));
    // Money already promised stays funded; the new allowance is worked out on what is left.
    const held = commitments(s, c.id);
    // Undecided contracts are not yet a running cost.
    const undecided = pending.get(c.id)?.expiring.reduce((t, p) => t + p.contract!.wage, 0) ?? 0;
    const free = c.cash - 8 * (payroll(s, c.id) - undecided + held.wages + MONEY.weeklyOverhead);
    c.board = Math.max(0, Math.min(MONEY.boardCeiling + Math.max(0, Math.round(recurring * 0.25)),
      Math.round(0.7 * Math.max(0, free - held.fees)))) + Math.max(0, Math.min(held.fees, free));
    c.establishedReach = { home: c.establishedReach.home + (c.reach.home - c.establishedReach.home) * 0.25, neutral: c.establishedReach.neutral + (c.reach.neutral - c.establishedReach.neutral) * 0.25, foreign: c.establishedReach.foreign + (c.reach.foreign - c.establishedReach.foreign) * 0.25 };
    const own = tables.find((t) => t.some((r) => r.clubId === c.id))!;
    const rank = own.findIndex((r) => r.clubId === c.id);
    c.strength = Math.round(60 + (own.length - 1 - rank) * 1.4);
    if (c.id !== s.userClub) c.formation = new Rng(s.seed, 'shape', c.id, s.season).pick(Object.keys(FORMATIONS));
  }
  closeYouthSeason(s);
  closeTalks(s);
  graduateReport(s);
  compact(s);
  s.season++;
  s.day = s.season * YEAR;
  // New match rules start with a new season, never part way through one. Stored results stay as played.
  if (s.rules < 9) honourPromotions(s);
  s.rules = RULES_VERSION;
  for (const k of Object.keys(s.done)) if (k.startsWith('refused:') && !k.startsWith(`refused:${s.season - 1}:`)) delete s.done[k];
  s.inbox = s.inbox.filter((x) => x.day >= s.day - 30).slice(-20);
  for (const p of Object.values(s.people)) {
    p.fitness = 100; p.recent.minutes = []; p.attnSum = 0; p.attnWeeks = 0;
  }
  decayKnowledge(s);

  const taken = takenNames(s);
  let intake = 0;
  for (const league of leagueIds(s)) for (const c of clubsIn(s, league)) {
    const free = ACADEMY_PLACES - members(s, c, 'academy').length;
    const have = members(s, c, 'academy');
    const club = clubsIn(s, league).indexOf(c);
    for (let i = 0; i < Math.min(4, free); i++) {
      // Keyed by season, club and place, so trips and trials elsewhere cannot reroll an intake.
      const id = [`i${s.season}`, ...keyTail(league), club, i].join('.');
      const rng = new Rng(s.seed, 'intake', id);
      // Goalkeeper pathway first, then rotate through positions.
      const role = i === 0 && !have.some((p) => p.role === 'GK') ? 'GK' : INTAKE_ROLES[(s.season + club + i) % INTAKE_ROLES.length];
      const from = fromClub(s, c, id);
      const p = makeProspect(s.seed, id, role, rng.int(16, 17), s.day, taken, id, from?.nat, from?.names);
      if (from) p.league = league;
      p.clubId = c; p.squad = 'academy'; p.discoveredBy = c;
      s.people[id] = p;
      if (c === s.userClub) intake++;
      joinedAcademy(s, p);
    }
  }
  fillPool(s, 0, taken);
  for (const l of s.leagues ?? []) fillLocalPool(s, l.id, 0, taken);
  for (const c of allClubs(s)) {
    const plan = pending.get(c);
    if (plan) rebuildSquad(s, c, plan.expiring, plan.bar, (line) => emergencyFor(s, c, line));
    else if (c !== s.userClub || s.delegation.squad) coverSquad(s, c);
    else if (rivalRules(s)) coverWalkouts(s, c, told);
    const club = s.clubs[c];
    if (!club.captainId || s.people[club.captainId].clubId !== c) {
      club.captainId = members(s, c, 'senior').sort((a, b) => (b.attachment[c] ?? 0) - (a.attachment[c] ?? 0) || a.born - b.born)[0]?.id ?? null;
    }
  }
  startSeason(s);
  // After squad cover, so a tipped player is not signed before the name reaches the desk.
  localTip(s, 0);
  // A search returning at the very end stays open to follow up while a name is still available.
  if (s.finds) s.finds = s.finds.filter((f) => f.personIds.some((id) => s.people[id].squad === 'pool'));
  // Computer-run clubs build under the same money rules, when their youth policy makes it worth it. They
  // send no scouts, so a scouting desk would do nothing for them. Places are filled after the intake.
  for (const c of allClubs(s)) {
    if (c !== s.userClub) aiCoaching(s, c);
    fillPlaces(s, c);
  }
  // A manager who took the choice over has to make it again each season, so say so.
  if (hasPlaces(s, s.userClub) && !coachingDelegated(s)) {
    s.inbox.push({ id: `in-coach-${s.season}`, day: s.day, rank: 2, link: 'academy', title: 'Choose your individual coaching places', body: 'You pick them yourself, and nobody is named for this season yet.' });
  }
  s.history[s.history.length - 1].next = `${intake} new academy players have arrived. ${s.clubs[champion].short} are the side to catch.`;
  if (intake) s.inbox.push({ id: `in-intake-${s.season}`, day: s.day, title: `Academy intake: ${intake} new players`, body: 'See the Academy tab.', rank: 2, link: 'academy' });
}

function clubRecords(s: GameState): void {
  type Best = { p: Person; v: number };
  const best: Record<'apps' | 'goals', Map<string, Best>> = { apps: new Map(), goals: new Map() };
  for (const p of Object.values(s.people)) {
    const totals = new Map<string, { apps: number; goals: number }>();
    for (const l of p.seasons) {
      const t = totals.get(l.clubId) ?? { apps: 0, goals: 0 };
      t.apps += l.apps; t.goals += l.goals;
      totals.set(l.clubId, t);
    }
    for (const [c, t] of totals) for (const stat of ['apps', 'goals'] as const) {
      const top = best[stat].get(c);
      // Most first, then lowest id.
      if (!top || (top.v - t[stat] || p.id.localeCompare(top.p.id)) < 0) best[stat].set(c, { p, v: t[stat] });
    }
  }
  for (const c of allClubs(s)) {
    for (const stat of ['apps', 'goals'] as const) {
      const top = best[stat].get(c);
      // A record means something only after a few seasons of history.
      if (top && s.season >= 3 && top.v > 0 && !s.done[`rec:${c}:${stat}:${top.p.id}`]) {
        s.done[`rec:${c}:${stat}:${top.p.id}`] = true;
        addMilestone(s, top.p.id, c, 'record', `Club record ${stat === 'apps' ? 'appearances' : 'goals'}: ${top.v}`);
      }
    }
  }
}

const STORY_CAP = 200;
const ABROAD_STORY_CAP = 40;
/** The newest stories. Those from abroad have their own small allowance, so they never push out the manager's league. */
function capStories(s: GameState, stories: Story[]): Story[] {
  if (!s.leagues) return stories.slice(-STORY_CAP);
  const abroad = (x: Story) => !!x.clubId && leagueOf(s, x.clubId) !== DOMESTIC;
  const dropped = new Set([...stories.filter((x) => !abroad(x)).slice(0, -STORY_CAP), ...stories.filter(abroad).slice(0, -ABROAD_STORY_CAP)]);
  return stories.filter((x) => !dropped.has(x));
}

/** Keep archives small: old match ledgers lose shot-level detail; totals live on in season lines. */
function compact(s: GameState): void {
  for (const f of s.fixtures) if (f.result) f.result = { ...f.result, players: [], stints: [], shots: [], duels: [], notes: [] };
  s.fixtures = s.fixtures.filter((f) => f.season >= s.season - 1);
  // Old cash movements roll into one balance per club so the books still reconcile.
  const cut = s.season * YEAR;
  for (const t of s.txns) if (t.day < cut) s.ledgerCarry[t.clubId] = (s.ledgerCarry[t.clubId] ?? 0) + t.amount;
  s.txns = s.txns.filter((t) => t.day >= cut);
  // Transaction keys carry the season, day or bid id, so old ones can never be replayed.
  for (const k of Object.keys(s.done)) if (k.startsWith('txn:') || k.startsWith('story:s')) delete s.done[k];
  // A wage refusal in the last days of a season still has to be waited out.
  for (const k of Object.keys(s.cooldowns)) if (!(k.startsWith('wage:') && s.day - s.cooldowns[k] < WAGE_PAUSE)) delete s.cooldowns[k];
  s.stories = capStories(s, s.stories.filter((x) => (x.type !== 'talk' || x.day >= cut) && (x.day >= cut - YEAR || x.type === 'award' || x.clubId === s.userClub)));
  s.bids = s.bids.filter((b) => b.day >= cut || b.status === 'completed' || b.status === 'agreed');
  // Clubs' plans are this season's news and nothing more.
  delete s.interest;
  if (s.signings) s.signings = s.signings.filter((x) => x.day >= cut || x.status === 'queued');
  s.promises = s.promises.filter((x) => x.made >= cut - YEAR || x.status === 'open');
  pruneYouth(s);
}

