import { ProjectKind } from './rules';
import type { Approach, Electorate, Role } from './rules';

export type Squad = 'senior' | 'academy' | 'pool' | 'free' | 'retired' | 'departed';
export type Region = 'home' | 'neutral' | 'foreign';

export interface Traits {
  professionalism: number; impulsiveness: number; outspokenness: number;
  media: number; empathy: number; resilience: number;
}

export interface SeasonLine {
  season: number; clubId: string;
  apps: number; starts: number; minutes: number; goals: number; assists: number;
  shots: number; onTarget: number; chances: number; duels: number; duelsWon: number;
  faced: number; saves: number; xgFaced: number; conceded: number; onPitchConceded: number;
  cleanSheets: number; ratingSum: number;
  attachment: number; captain: boolean; title: boolean; score?: number;
}

export interface YouthLine { season: number; clubId: string; apps: number; minutes: number; goals: number; assists: number; ratingSum: number }

export interface Person {
  id: string; first: string; last: string; nat: string;
  born: number; appearance: number; foot: 'Right' | 'Left';
  role: Role; secondary: Role[];
  skills: number[];
  ceiling: number; curve: 'early' | 'standard' | 'late';
  traits: Traits;
  clubId: string | null; squad: Squad;
  /** The manager chose this plan, so the staff leave it alone. */
  planOwn?: true;
  /** Learning a second position. `done` runs from 0 to 1. */
  retrain?: { role: Role; done: number; from: number };
  /** By club, the first day of an academy training interval or match completed there. */
  schooled?: Record<string, number>;
  /** Academy competition, one line a season and club. */
  youth?: YouthLine[];
  /** A breakthrough (1) or stall (-1) under way. Hidden. */
  spell?: { k: 1 | -1; season: number; half: 0 | 1; start: number };
  /** Ability x10 at the first and latest training of each season spent at the manager's club. */
  growthLog?: [season: number, start: number, latest: number][];
  /** Rounded skill-group levels before the first training this season under the current focus, at the manager's club. */
  skillStart?: { season: number; day: number; focus: keyof typeof import('./rules').FAMILY_NAMES | null; means: number[] };
  /** Minutes in each recent club match they were fit for since joining, newest last. */
  chances?: { club: string; minutes: number[] };
  contract: { wage: number; until: number } | null;
  fitness: number; injuredUntil: number; confidence: number; frustration: number; trust: number;
  focus: keyof typeof import('./rules').FAMILY_NAMES | null;
  reputation: number; standing: number; attention: number;
  reach: Record<Region, number>; approval: Record<Region, number>;
  attachment: Record<string, number>;
  trainingDays: Record<string, number>;
  seasons: SeasonLine[];
  /** Rolling four rounds. youth is the share of supervised academy sessions attended (absent in older saves). */
  recent: { form: number[]; minutes: number[]; youth?: number[] };
  discoveredBy: string | null;
  debut: Record<string, number>;
  unattachedSeasons: number;
  attnSum: number; attnWeeks: number;
  apology?: { clubId: string; cleanApps: number };
  cost?: number;
  poolDeadline?: number;
  /** Match-day cover above the squad maximum: no permanent place, and gone once the squad can cope. */
  temporary?: boolean;
  /** Which league's clubs can register them. Absent means the player's own league. */
  league?: string;
}

export interface Observation {
  day: number; scout: string; source: string; opponent: string;
  minutes: number; quality: number; note: string; knowledge: number;
  current: [number, number]; potential: [number, number]; currentMid: number;
  /** From rules 12: the league match watched, so a scout never counts one twice. It may since have been cleared. */
  match?: string;
  /** From rules 12: what the scout advised that day, and the level a signing had to beat. Neither can be worked out later. */
  call?: Call; bar?: number;
  /** From rules 12: they had already played senior football, so later appearances say nothing about the advice. */
  pro?: true;
  /** From rules 12: they have since shown that level at the manager's club. Kept, so ageing or a sale cannot undo it. */
  reached?: true;
}

export type Call = 'sign' | 'pass' | 'again';

export interface Dossier {
  personId: string; knowledge: number; lastObserved: number;
  observations: Observation[];
  attrs: number[] | null;
  estimate: { current: number; low: number; high: number; potLow: number; potHigh: number } | null;
  strength: string; risk: string; shortlisted: boolean;
  /** The day the manager decided against them. The file stays, and any new interest clears this. */
  passed?: number;
}

export interface Assignment {
  id: string; scoutId: string; personId: string | null; region: string | null;
  start: number; due: number;
  /** A watching brief: which visit this is. Absent on a single trip. */
  visit?: number;
}

/** A regional search that found someone, kept until that scout is sent out again or the season ends. */
export interface Find { id: string; scoutId: string; region: string; day: number; personIds: string[] }

export interface Club {
  id: string; name: string; short: string; colors: [string, string]; crest: 'shield' | 'round'; motif: number;
  policy: 'academy' | 'trader' | 'challenger' | 'veteran';
  riskWeight: number; minStanding: number;
  coaching: number; strength: number; capacity: number;
  cash: number; board: number; sponsor: number; priorSurplus: number; seasonNet: number;
  reach: Record<Region, number>; establishedReach: Record<Region, number>; reachGain: Record<Region, number>;
  formation: string; approach: Approach;
  captainId: string | null;
  /** The manager's orders for the last half hour, by the score. Absent, or a score not named: carry on as set. */
  plan?: MatchPlan;
}

export interface MatchPlan { behind?: Approach; ahead?: Approach }

export interface Fixture {
  id: string; season: number; round: number; day: number; home: string; away: string;
  result: MatchResult | null;
  /** Absent means the player's own league. */
  competition?: string;
}

export interface Stint { personId: string; clubId: string; role: Role; label: string; from: number; to: number }
export interface Shot {
  minute: number; clubId: string; shooter: string; passer: string | null; keeper: string;
  quality: number; onTarget: boolean; goal: boolean;
}
export interface Duel { minute: number; attacker: string; defender: string; attackerWon: boolean }
export interface PlayerMatch {
  personId: string; clubId: string; started: boolean; minutes: number; goals: number; assists: number;
  shots: number; onTarget: number; chances: number; duels: number; duelsWon: number;
  faced: number; saves: number; xgFaced: number; conceded: number; onPitchConceded: number;
  cleanSheet: boolean; rating: number; role: Role;
}
export interface TeamStats { goals: number; shots: number; onTarget: number; xg: number; possession: number }
export interface MatchResult {
  home: TeamStats; away: TeamStats;
  players: PlayerMatch[];
  goals: { minute: number; clubId: string; scorer: string; assist: string | null }[];
  // Full ledger is kept for the current season only; rollover compacts it.
  stints: Stint[]; shots: Shot[]; duels: Duel[];
  notes: string[];
}

export interface Txn { key: string; day: number; clubId: string; amount: number; kind: string; note: string }

export interface Bid {
  id: string; day: number; deadline: number; personId: string; buyer: string; seller: string;
  fee: number; wage: number; countered: boolean;
  /** The offer is the least a serious one can be and the buyer has no real room above it: no counter. From rules 13. */
  firm?: boolean;
  status: 'open' | 'agreed' | 'completed' | 'rejected' | 'withdrawn' | 'expired';
  reason: string; dossier: { estimate: number; appeal: number; standing: number; market: number };
  /** Order of agreement. Earlier deals settle first and keep their claim on the money. */
  seq?: number;
}

export interface Transfer { day: number; personId: string; from: string | null; to: string | null; fee: number }

export interface Promise_ {
  id: string; personId: string; clubId: string; fixtureId: string; made: number;
  status: 'open' | 'kept' | 'broken';
}

export interface Story {
  id: string; day: number; type: string; personId: string | null; clubId: string | null;
  headline: string; body: string; reactions: string[]; verified: boolean;
  effects: string[];
  decision?: { options: { id: string; label: string }[]; deadline: number; chosen: string | null };
}

export interface Candidate {
  personId: string; clubId: string; merit: number; p: number; d: number; c: number; t: number;
  group: string; minutes: number; goals: number; assists: number; cleanSheets: number;
  shares: Record<Electorate, number>; total: number;
}
export interface Award {
  id: string; season: number; day: number; kind: 'player' | 'youth'; winners: string[];
  candidates: Candidate[]; note: string;
  competition?: string;
}

export interface Milestone { id: string; day: number; personId: string; clubId: string; type: string; text: string }

export interface LegacyScore {
  total: number;
  parts: { service: number; performance: number; team: number; moments: number; awards: number; attachment: number; academy: number; leadership: number };
}
export interface Nomination { personId: string; clubId: string; failed: number; lastVote: string[]; reason: string }
export interface Induction {
  id: string; personId: string; clubId: string; season: number; day: number; score: LegacyScore;
  votes: { member: string; yes: boolean; why: string }[]; skill: number;
  snapshot: { name: string; age: number; from: number; to: number; apps: number; goals: number; assists: number; titles: number; awards: number };
}

export interface SeasonSummary {
  season: number; table: { clubId: string; points: number; gd: number; rank: number }[];
  champion: string; userRank: number; topScorer: { personId: string; goals: number } | null;
  surprise: string; decision: string; next: string;
}

export interface LeagueSeason {
  season: number; champion: string; table: SeasonSummary['table']; topScorer: SeasonSummary['topScorer'];
}
/** A league other than the player's own. */
export interface League { id: string; name: string; region: string; clubIds: string[]; history: LeagueSeason[] }

export interface Delegation { lineup: boolean; interviews: boolean; contracts: boolean; training: boolean; squad: boolean; offers?: boolean; coaching?: boolean; scouting?: boolean }

/**
 * What a computer club went looking for in one window (rules 11): at most one record for each place it wants to
 * fill, at most three a window and one backup (rules 14). Kept for the current season only.
 */
export interface Interest {
  id: string; season: number; window: 0 | 1; day: number; clubId: string; role: Role;
  /** The last player approached; null while the club is still looking. */
  personId: string | null;
  /** Everyone approached this window, so nobody is asked twice. */
  tried: string[];
  reason: 'gap' | 'expiry' | 'age' | 'upgrade' | 'prospect' | 'depth';
  status: 'watching' | 'bid' | 'signed' | 'walked';
  walk?: 'price' | 'wages' | 'player' | 'unavailable';
}

/** A senior trial signing agreed outside a window. Holds its fee, wage and squad place until it settles. */
export interface Signing {
  id: string; day: number; personId: string; clubId: string; fee: number; wage: number;
  status: 'queued' | 'completed' | 'cancelled'; reason: string;
  seq: number;
}

export interface Project { clubId: string; kind: ProjectKind; region?: string; season: number; day: number }

/** One academy player's individual coaching for one season. `from` is the day the pick was made; `started` fixes it for that season. */
export interface CoachingPlace { clubId: string; season: number; personId: string; bonus: number; started: boolean; from: number }

export interface GameState {
  schema: number; rules: number; seed: number; rev: number;
  season: number; day: number; userClub: string; fixtureClubs: string[];
  clubs: Record<string, Club>;
  people: Record<string, Person>;
  scouts: { id: string; name: string; judgment: number }[];
  dossiers: Record<string, Dossier>;
  assignments: Assignment[];
  finds?: Find[];
  /** Play stops when a regional search comes back with names. Off unless chosen. */
  pauseReports?: boolean;
  fixtures: Fixture[];
  lots: Record<string, number>;
  lineup: (string | null)[];
  delegation: Delegation;
  txns: Txn[]; ledgerCarry: Record<string, number>;
  bids: Bid[]; transfers: Transfer[]; promises: Promise_[];
  stories: Story[]; cooldowns: Record<string, number>;
  awards: Award[]; milestones: Milestone[];
  nominations: Nomination[]; inductions: Induction[];
  history: SeasonSummary[];
  done: Record<string, true>;
  inbox: { id: string; day: number; title: string; body: string; rank: number; link?: string }[];
  emergencies: { day: number; clubId: string; personId: string }[];
  serial: number;
  signings?: Signing[];
  interest?: Interest[];
  projects?: Project[];
  coaching?: CoachingPlace[];
  /** This season's academy results by senior fixture id. */
  youth?: { season: number; results: Record<string, [number, number]> };
  /** Promises made to players in conversation. */
  pledges?: { id: string; personId: string; clubId: string; kind: 'minutes' | 'promotion'; made: number; roundsLeft: number; minutes: number; status: 'open' | 'kept' | 'broken' | 'void' }[];
  youthHistory?: { season: number; league?: string; champion: string; userRank: number | null; best: string | null }[];
  /** Only in the two-league test world. */
  leagues?: League[];
  fixtureMode?: 'veteran' | 'two-league';
}
