// Versioned, tunable game rules. Proposed values from docs/06-08; not real-world claims.
/** 2: goalkeepers influence saves. 3: academy coaching is individual. 5: individual development plans. 6: dynamic development. 7: academy competition. 8: player conversations. 9: career stories. 11: rival recruitment. 12: watching briefs. 13: offers open below the ceiling, and computer clubs hold development costs to their fee limit. 14: computer clubs count an academy record when judging a player, and look among players without a club for backups. A career moves up only at a season boundary. */
export const RULES_VERSION = 14;
/** Rules 13: a computer club opens its offer for the manager's player at this share of the most it would pay. */
export const OPENING = [0.9, 0.95] as const;
/** What the manager asks for when countering: above the offer by this share, so it can succeed or fail. */
export const ASK = 1.08;
/** Rules 2 keeper effect: half of the old influence on shot volume now acts on each shot on target. */
export const KEEPER = { average: 65, span: 20, conversion: 0.15, scale: 28 };
/** The chance a shot of this quality would have against an average keeper, given it is on target. */
export const neutralConversion = (quality: number): number => quality / 0.4;

export const YEAR = 364;
export const ROUND_DAYS = Array.from({ length: 14 }, (_, r) => 21 + 24 * r);
export const LAST_DAY = YEAR - 1;
export const WINDOWS: [number, number][] = [[0, 35], [168, 196]];

export const SKILLS = [
  'Finishing', 'Off-ball movement', 'Heading', 'Composure',
  'Passing', 'Vision', 'Crossing', 'Decisions',
  'First touch', 'Dribbling', 'Technique', 'Balance',
  'Tackling', 'Marking', 'Positioning', 'Anticipation',
  'Pace', 'Acceleration', 'Agility', 'Stamina',
  'Strength', 'Jumping', 'Work rate', 'Aerial timing',
  'Reflexes', 'Handling', 'One-on-ones', 'Command', 'Distribution', 'Keeper positioning',
] as const;

export const FAMILIES = ['A', 'C', 'T', 'D', 'M', 'P', 'K'] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_NAMES: Record<Family, string> = {
  A: 'Attack', C: 'Creation', T: 'Control', D: 'Defending', M: 'Movement', P: 'Physical', K: 'Goalkeeping',
};
export const FAMILY_SKILLS: Record<Family, number[]> = {
  A: [0, 1, 2, 3], C: [4, 5, 6, 7], T: [8, 9, 10, 11], D: [12, 13, 14, 15],
  M: [16, 17, 18, 19], P: [20, 21, 22, 23], K: [24, 25, 26, 27, 28, 29],
};

export const ROLES = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_NAMES: Record<Role, string> = {
  GK: 'Goalkeeper', CB: 'Centre back', FB: 'Full back', DM: 'Defensive mid',
  CM: 'Central mid', AM: 'Attacking mid', W: 'Winger', ST: 'Striker',
};
export const ROLE_WEIGHTS: Record<Role, Record<Family, number>> = {
  GK: { A: 0, C: 5, T: 0, D: 5, M: 5, P: 10, K: 75 },
  CB: { A: 5, C: 10, T: 5, D: 40, M: 10, P: 30, K: 0 },
  FB: { A: 5, C: 20, T: 10, D: 25, M: 25, P: 15, K: 0 },
  DM: { A: 5, C: 20, T: 10, D: 35, M: 10, P: 20, K: 0 },
  CM: { A: 10, C: 30, T: 20, D: 15, M: 15, P: 10, K: 0 },
  AM: { A: 20, C: 35, T: 25, D: 5, M: 10, P: 5, K: 0 },
  W: { A: 20, C: 20, T: 25, D: 5, M: 25, P: 5, K: 0 },
  ST: { A: 40, C: 10, T: 15, D: 0, M: 15, P: 20, K: 0 },
};
export const SECONDARY_ROLES: Record<Role, Role[]> = {
  GK: [], CB: ['FB', 'DM'], FB: ['W', 'CB'], DM: ['CM', 'CB'],
  CM: ['AM', 'DM'], AM: ['CM', 'W'], W: ['AM', 'ST'], ST: ['W', 'AM'],
};

/**
 * Position training. `share` of each round's growth is forgone, `penalty` is paid in the
 * player's own position meanwhile, and the move takes `near` or `far` fit rounds.
 */
export const RETRAIN = { share: 0.25, penalty: 1, near: 14, far: 28, maxSecondary: 2 };

/**
 * Breakthroughs and stalls, drawn each half season: base odds `up` and `down`, growth multipliers `fast` and
 * `slow`, oldest ages, the ability gain worth announcing, the season gain called quiet, and the lay-off that costs.
 */
export const SPELL = { up: 0.08, down: 0.1, fast: 2.2, slow: 0.25, breakAge: 24, stallAge: 27, visible: 1, quiet: 1, longInjury: 45 };

/** Academy matches: a trialist's ability, a substitute's minutes, goals a side between equals, matches needed to be judged, and the average mark. */
export const YOUTH = { guest: 40, benchMinutes: 25, keeperMinutes: 45, goals: 1.4, minApps: 7, average: 6.4 };

/**
 * Conversations. A promise of `minutes` over `rounds` matches; players ask after rounds `askRounds` (counted from
 * nought), those with a `benched` share or less of the football. Renewal is refused under `refuseTrust` and
 * `refuseShare`; a move is refused to a club `stepDown` strength weaker.
 */
export const TALK = { minutes: 240, rounds: 4, askRounds: [2, 7], benched: 0.4, refuseTrust: 45, refuseShare: 0.35, stepDown: 4,
  // Rules 10: matches kept, and the fewest that can show a lack of opportunity or an established place.
  window: 14, sustained: 7, minutesTrust: { made: 4, kept: 12 }, promotionTrust: { made: 2, kept: 6 } };

/** Career moments worth a record, and what counts towards an academy's standing. */
export const CAREER = { apps: [100, 200, 300], goals: [50, 100], regular: 50, respected: 5, renowned: 15 };

export type Line = 'GK' | 'DEF' | 'MID' | 'FWD';
export const ROLE_LINE: Record<Role, Line> = {
  GK: 'GK', CB: 'DEF', FB: 'DEF', DM: 'MID', CM: 'MID', AM: 'MID', W: 'FWD', ST: 'FWD',
};

export interface Slot { role: Role; line: Line; label: string }
const slot = (label: string, role: Role, line: Line = ROLE_LINE[role]): Slot => ({ label, role, line });
export const FORMATIONS: Record<string, Slot[]> = {
  '4-3-3': [slot('GK', 'GK'), slot('RB', 'FB'), slot('CB', 'CB'), slot('CB', 'CB'), slot('LB', 'FB'),
    slot('DM', 'DM'), slot('CM', 'CM'), slot('CM', 'CM'), slot('RW', 'W'), slot('ST', 'ST'), slot('LW', 'W')],
  '4-4-2': [slot('GK', 'GK'), slot('RB', 'FB'), slot('CB', 'CB'), slot('CB', 'CB'), slot('LB', 'FB'),
    slot('RM', 'W', 'MID'), slot('CM', 'CM'), slot('CM', 'CM'), slot('LM', 'W', 'MID'), slot('ST', 'ST'), slot('ST', 'ST')],
  '4-2-3-1': [slot('GK', 'GK'), slot('RB', 'FB'), slot('CB', 'CB'), slot('CB', 'CB'), slot('LB', 'FB'),
    slot('DM', 'DM'), slot('DM', 'DM'), slot('RW', 'W', 'MID'), slot('AM', 'AM'), slot('LW', 'W', 'MID'), slot('ST', 'ST')],
};
export type Approach = 'balanced' | 'attack' | 'defend';
export const APPROACH: Record<Approach, { attack: number; exposure: number }> = {
  balanced: { attack: 0, exposure: 0 },
  attack: { attack: 0.12, exposure: 0.1 },
  defend: { attack: -0.12, exposure: -0.1 },
};

/** One shared pool of unattached youngsters, topped up to these numbers per region at each of two intakes a season. */
export const POOL = { home: 12, away: 6, youngAway: 4, midSeasonDay: 168 };
export const ACADEMY_PLACES = 12;
/** Days before a player will hear another offer after turning a wage down. */
export const WAGE_PAUSE = 7;
export const SENIOR_MIN = 18;
export const SENIOR_MAX = 26;
export const COVERAGE: Record<Line, number> = { GK: 2, DEF: 6, MID: 5, FWD: 3 };

export const PEAK_BANDS: [number, number, number][] = [
  [45, 59, 38000], [60, 69, 36000], [70, 79, 20000], [80, 84, 4500], [85, 88, 1200],
  [89, 92, 260], [93, 95, 35], [96, 97, 4], [98, 99, 1],
];

// Money is stored in integer pence.
export const POUND = 100;
export const MONEY = {
  openingCash: 7_000_000 * POUND,
  boardCeiling: 4_800_000 * POUND,
  wageCap: 95_000 * POUND,
  weeklyDistribution: Math.round((3_120_000 * POUND) / 52),
  weeklySponsorBase: Math.round((1_040_000 * POUND) / 52),
  baseGate: 90_000 * POUND,
  weeklyOverhead: 18_000 * POUND,
  prizePerPlace: 50_000 * POUND,
  assignment: 2_000 * POUND,
  trialFees: [10_000 * POUND, 25_000 * POUND, 50_000 * POUND],
};
export const ASSIGNMENT_DAYS = 7;
/**
 * Watching briefs (rules 12): the most visits in one, the knowledge below which a scout gives no verdict, and how
 * far a prospect's likely future must beat your best in the position (or `floor` when you have nobody there).
 */
export const WATCH = { visits: 3, enough: 0.5, margin: 3, floor: 60 };
/**
 * What each scout has an eye for (rules 12), added to their judgment: positions, players of `youngest` or under, older
 * players, and a home region. Set so that each is the better choice for somebody.
 */
export const SCOUT_EYE: Record<string, { lines: Line[]; line: number; offLine: number; young: number; older: number; region: string; home: number; about: string }> = {
  'scout-a': { lines: ['GK', 'DEF'], line: 0.1, offLine: -0.05, young: -0.1, older: 0.1, region: 'Nordics', home: 0.05, about: 'Keepers, defenders and established players' },
  'scout-b': { lines: ['MID', 'FWD'], line: 0.1, offLine: -0.05, young: 0.2, older: -0.05, region: 'West Africa', home: 0.05, about: 'Young midfielders and forwards' },
};
export const EYE = { youngest: 20, best: 0.95 };
/** What counts as making it, for a scout's past calls: league minutes in a season, and when a youngster has had their chance. */
export const TRACK = { regular: 900, seasons: 4, age: 22 };
export const VOTE_SHARES = { fans: 0.3, press: 0.25, captains: 0.15, coaches: 0.15, players: 0.15 };
export type Electorate = keyof typeof VOTE_SHARES;

/** A sponsor's weekly payment scales within this band. */
export const SPONSOR_RANGE: [number, number] = [0.9, 1.1];

/** Club projects: one a season, each once ever. Prices are tuning starting points. */
export const PROJECTS = {
  desk: { name: 'Regional scouting desk', price: 25_000 * POUND, daysSaved: 1, tips: 1 },
  coaching: { name: 'Academy coaching', price: 750_000 * POUND, boost: 5 },
};
export type ProjectKind = keyof typeof PROJECTS;
/**
 * Individual coaching places (rules 3). `bonus` multiplies earned training growth and `cap` is in overall
 * points a season. `cushion` is what a computer-run club wants left over, as a share of the price.
 * Under rules 2 the same project added `PROJECTS.coaching.boost` for every academy player.
 */
export const COACHING = {
  places: 2, bonus: 0.1, cap: 0.5, maxAge: 18, worthwhile: 8,
  cushion: { academy: 0, trader: 0.5, challenger: 0.5, veteran: 1 },
};

/** What a focus is called for each position. The numbers behind them are the skill families. */
export const PLAN_NAMES: Record<Role, Partial<Record<Family, string>>> = {
  GK: { K: 'Shot-stopping and command', C: 'Distribution', M: 'Footwork', P: 'Presence' },
  CB: { D: 'Stopper', P: 'Aerial dominance', C: 'Ball-playing', T: 'Composure on the ball', M: 'Recovery pace', A: 'Set-piece threat' },
  FB: { D: 'Defensive full-back', M: 'Overlapping runner', C: 'Delivery', P: 'Engine', T: 'Inverted touch', A: 'Arriving in the box' },
  DM: { D: 'Ball winner', C: 'Deep playmaker', P: 'Enforcer', M: 'Cover ground', T: 'Press resistance', A: 'Long-range threat' },
  CM: { C: 'Playmaker', T: 'Ball carrier', D: 'Box-to-box defending', M: 'Mobility', A: 'Late runs', P: 'Work and strength' },
  AM: { C: 'Creator', T: 'Close control', A: 'Second striker', M: 'Burst', D: 'Pressing', P: 'Strength' },
  W: { M: 'Speed', T: 'Dribbler', A: 'Inside forward', C: 'Crosser', D: 'Tracking back', P: 'Strength' },
  ST: { A: 'Finisher', P: 'Target forward', M: 'Runner in behind', T: 'Link play', C: 'Deep-lying forward' },
};

/**
 * Rival recruitment (rules 11). Each club policy weighs a target differently: what he adds now, his youth, his
 * experience, what he might be sold for, what he costs and how badly the place needs filling. `doubt` is how
 * much an uncertain judgement counts against him, `feeShare` the most of its transfer money one deal may take,
 * and `cushion` the weeks of his wage a club wants left over its reserve.
 */
export const PHILOSOPHY = {
  academy: { now: 0.2, youth: 0.4, experience: 0, resale: 0.1, cost: 0.15, need: 0.15, doubt: 0.3, feeShare: 0.5, cushion: 52 },
  trader: { now: 0.15, youth: 0.15, experience: 0, resale: 0.4, cost: 0.2, need: 0.1, doubt: 0.5, feeShare: 0.6, cushion: 26 },
  challenger: { now: 0.5, youth: 0.25, experience: 0.05, resale: 0, cost: 0.05, need: 0.15, doubt: 0.7, feeShare: 0.9, cushion: 8 },
  veteran: { now: 0.2, youth: 0, experience: 0.35, resale: 0, cost: 0.25, need: 0.2, doubt: 1, feeShare: 0.4, cushion: 52 },
};
export const RECRUIT = {
  /** Targets kept per need, and contacted per need on one action day. */
  shortlist: 5, tries: 2, needs: 3,
  /** New approaches the manager can receive in one window. */
  offers: 2,
  /** The chance a computer club takes an unattached youngster when their time comes. */
  trialChance: 0.25,
  /** Rules 14, backups: how far behind the first choice a second choice may be, the least a club settles for, and the squad size at which it stops looking. */
  backup: { behind: 10, level: 50, squad: 24, keepers: 2 },
};
/**
 * Rules 14: what an academy record says about a player not yet seen in senior football. An average match mark is worth
 * `level` at `mark` and `age`, with `perMark` for a whole mark and `perYear` for each year since, up to `until`.
 * From the players clubs released on seeds 11-18, where it came within about four points two times in three.
 */
export const ACADEMY_RECORD = { seasons: 3, apps: 10, level: 47, mark: 6.3, perMark: 15, age: 19, perYear: 0.8, until: 23 };
