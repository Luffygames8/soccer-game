import { REGIONS } from './data';
import type { GameState } from './types';
import { FIXTURE_SCHEMA, SCHEMA } from './generate';
import { isPrice } from './money';
import { COACHING, SPONSOR_RANGE, PROJECTS } from './rules';
import { APPROACH, FAMILIES, FORMATIONS, ROLES, ROUND_DAYS, RULES_VERSION, YEAR, TALK, WATCH, type Role } from './rules';

export class SaveError extends Error {}
/** Written by a newer version of the game: it must be left exactly as it is. */
export class NewerSaveError extends SaveError {}

export const serialize = (s: GameState): string => JSON.stringify(s);

const fail = (why: string): never => { throw new SaveError(why); };
type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const need = (ok: unknown, what: string): void => { if (!ok) fail(`Save is damaged: ${what}`); };

// JSON turns NaN and Infinity into null, so "is a number" also catches those.
const num = Number.isFinite as (v: unknown) => v is number;
const str = (v: unknown): v is string => typeof v === 'string';
const obj = (v: unknown, what: string): Obj => { need(isObject(v), what); return v as Obj; };
const list = (v: unknown, what: string): unknown[] => { need(Array.isArray(v), what); return v as unknown[]; };
/** Money that is posted or compared against a price must be whole pence; unlike a price it may be negative. */
const pence = (v: unknown, what: string): void => need(Number.isSafeInteger(v), what);
/** Deal terms are whole, non-negative pence: anything else would pay the wrong way or in fractions. */
const prices = (v: Obj, what: string, keys: string[]): void => { for (const k of keys) need(isPrice(v[k]), `${what} ${k}`); };
const rows = (v: unknown, what: string): Obj[] => list(v, what).map((x) => obj(x, what));
const fields = (v: Obj, what: string, numbers: string[], strings: string[] = []): void => {
  for (const k of numbers) need(num(v[k]), `${what} ${k}`);
  for (const k of strings) need(str(v[k]), `${what} ${k}`);
};
const numberMap = (v: unknown, what: string): void => need(Object.values(obj(v, what)).every((x) => num(x)), what);
const has = (o: Obj, k: unknown): boolean => str(k) && Object.hasOwn(o, k);

/** Parse and check a save. Throws SaveError and never touches anything already stored. */
export function parseSave(text: string): GameState {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { fail('That file is not a career save'); }
  if (!isObject(raw) || typeof raw.schema !== 'number') fail('That file is not a career save');
  const version = (raw as Obj).schema as number;
  // The two-league test world has its own numbering, so a build without it calls the save newer, not damaged.
  const expected = (raw as Obj).fixtureMode === 'two-league' ? FIXTURE_SCHEMA : SCHEMA;
  if (expected === FIXTURE_SCHEMA && version !== expected) throw new NewerSaveError('This test world was made by a different version of the game. Start a new one.');
  if (version > expected) throw new NewerSaveError('This save was made by a newer version of the game. Update before opening it.');
  if (version < 1) fail('This save is too old to migrate');
  need(Number.isInteger(version), 'schema');
  // Newer match rules mean a newer game too: leave the save alone rather than call it damaged.
  if (Number.isInteger((raw as Obj).rules) && ((raw as Obj).rules as number) > RULES_VERSION) {
    throw new NewerSaveError('This save was made by a newer version of the game. Update before opening it.');
  }
  try {
    repair(raw as Obj);
    check(raw as Obj);
    // An older build would play a newer career by the wrong rules, so what is stored from now on says so.
    (raw as Obj).schema = expected;
  } catch (e) {
    // Anything the checks did not anticipate is still a damaged save, never a crash.
    if (e instanceof SaveError) throw e;
    fail('Save is damaged');
  }
  return raw as unknown as GameState;
}

/**
 * Builds up to c84f9de filed an award under no club when the winner had already been released.
 * The award record itself names the club the season was played for, so put it back.
 */
function repair(s: Obj): void {
  // Before schema 5 a coaching pick carried no date. A locked place keeps its season; an open one
  // counts only from today, so nothing is credited for time it was not named.
  if ((s.schema as number) < 5 && Array.isArray(s.coaching)) {
    for (const x of s.coaching as Obj[]) if (isObject(x)) x.from = x.started ? (x.season as number) * YEAR : s.day;
  }
  // Before schema 9 staff never chose a focus, so any focus on your own player was your choice: keep it.
  if ((s.schema as number) < 9 && isObject(s.people)) {
    for (const p of Object.values(s.people as Obj)) if (isObject(p) && p.clubId === s.userClub && p.focus) p.planOwn = true;
  }
  // Before schema 14 no academy work was dated, so a promotion on file stands for it. See `honourPromotions`.
  if ((s.schema as number) < 14 && isObject(s.people) && Array.isArray(s.milestones)) {
    for (const m of s.milestones as Obj[]) {
      const p = m?.type === 'professional' && typeof m.clubId === 'string' ? (s.people as Obj)[m.personId as string] : undefined;
      if (!isObject(p) || typeof m.day !== 'number') continue;
      const held = (isObject(p.schooled) ? p.schooled : {}) as Obj;
      p.schooled = { ...held, [m.clubId as string]: Math.min(m.day, (held[m.clubId as string] as number | undefined) ?? m.day) };
    }
  }
  // The first schema 15 build kept the focus comparison's starting levels without saying when or for which
  // focus. It is only for display, so drop exactly that shape and let the next training start it again.
  if (s.schema === 15 && isObject(s.people)) {
    for (const p of Object.values(s.people as Obj)) {
      const x = isObject(p) ? p.skillStart : undefined;
      if (isObject(x) && Object.keys(x).sort().join() === 'means,season' && num(x.season)
        && Array.isArray(x.means) && x.means.length === FAMILIES.length && x.means.every((m) => num(m))) delete (p as Obj).skillStart;
    }
  }
  if (!Array.isArray(s.milestones) || !Array.isArray(s.awards)) return;
  for (const m of s.milestones as Obj[]) {
    if (m?.clubId !== null || !String(m.type).startsWith('award')) continue;
    const candidate = (s.awards as Obj[]).filter((a) => a?.day === m.day && Array.isArray(a.candidates))
      .flatMap((a) => a.candidates as Obj[]).find((c) => c?.personId === m.personId);
    if (candidate) m.clubId = candidate.clubId;
  }
}

function check(s: Obj): void {
  fields(s, 'career', ['rules', 'seed', 'rev', 'season', 'day', 'serial'], ['userClub']);
  need(Number.isInteger(s.rules) && (s.rules as number) >= 1 && (s.rules as number) <= RULES_VERSION, 'rules version');
  const season = s.season as number, day = s.day as number;
  need(season >= 0 && day >= season * YEAR && day < (season + 1) * YEAR, 'calendar');
  const clubs = obj(s.clubs, 'clubs'), people = obj(s.people, 'people');
  const club = (v: unknown, what: string) => need(has(clubs, v), `${what} club`);
  const person = (v: unknown, what: string) => need(has(people, v), `${what} player`);
  const clubOrNull = (v: unknown, what: string) => { if (v !== null) club(v, what); };
  const personOrNull = (v: unknown, what: string) => { if (v !== null) person(v, what); };

  const clubIds = list(s.fixtureClubs, 'fixtureClubs');
  need(clubIds.length >= 2 && new Set(clubIds).size === clubIds.length, 'league');
  for (const c of clubIds) club(c, 'league');
  need(has(clubs, s.userClub) && clubIds.includes(s.userClub), 'your club is missing');

  for (const [id, value] of Object.entries(clubs)) {
    const c = obj(value, `club ${id}`);
    need(c.id === id, `club ${id}`);
    fields(c, `club ${id}`, ['riskWeight', 'minStanding', 'coaching', 'strength', 'capacity', 'cash', 'board', 'sponsor'], ['name', 'short']);
    pence(c.cash, `club ${id} cash`); pence(c.board, `club ${id} board`);
    // Both scale weekly income: outside these a club would be charged for its own sponsor or crowd.
    need((c.sponsor as number) >= SPONSOR_RANGE[0] && (c.sponsor as number) <= SPONSOR_RANGE[1], `club ${id} sponsor`);
    need(Number.isSafeInteger(c.capacity) && (c.capacity as number) > 0, `club ${id} capacity`);
    for (const k of ['reach', 'establishedReach', 'reachGain']) { numberMap(c[k], `club ${id} ${k}`); fields(c[k] as Obj, `club ${id}`, ['home', 'neutral', 'foreign']); }
    need(has(FORMATIONS, c.formation) && has(APPROACH, c.approach), `club ${id} tactics`);
    if (c.plan !== undefined) {
      const orders = Object.entries(obj(c.plan, `club ${id} match plan`));
      need(id === s.userClub && orders.length > 0 && orders.every(([k, v]) => (k === 'behind' || k === 'ahead') && has(APPROACH, v)), `club ${id} match plan`);
    }
    list(c.colors, `club ${id} colours`);
    personOrNull(c.captainId, `club ${id} captain`);
  }

  const squads = ['senior', 'academy', 'pool', 'free', 'retired', 'departed'];
  const counters: [RegExp, string[]][] = [[/^p(\d+)$/, Object.keys(people)]];
  for (const [id, value] of Object.entries(people)) {
    const what = `player ${id}`;
    const p = obj(value, what);
    need(p.id === id, what);
    fields(p, what, ['born', 'appearance', 'ceiling', 'fitness', 'injuredUntil', 'confidence', 'frustration', 'trust', 'reputation', 'standing', 'attention', 'unattachedSeasons', 'attnSum', 'attnWeeks'], ['first', 'last', 'nat']);
    need(Array.isArray(p.skills) && p.skills.length === 30 && p.skills.every((x) => num(x)), what);
    need((ROLES as readonly unknown[]).includes(p.role) && list(p.secondary, what).every((r) => (ROLES as readonly unknown[]).includes(r)), `${what} role`);
    need(squads.includes(p.squad as string), `${what} squad`);
    clubOrNull(p.clubId, `registration of ${id}`);
    need((p.clubId !== null) === (p.squad === 'senior' || p.squad === 'academy'), `registration of ${id}`);
    if (p.squad === 'senior' || p.contract !== null) {
      const contract = obj(p.contract, `${what} contract`);
      fields(contract, `${what} contract`, ['until']);
      prices(contract, `${what} contract`, ['wage']);
    }
    if (p.cost !== undefined) prices(p, what, ['cost']);
    need(p.focus === null || (FAMILIES as readonly unknown[]).includes(p.focus), `${what} focus`);
    if (p.planOwn !== undefined) need(p.planOwn === true, `${what} plan`);
    if (p.retrain !== undefined) {
      const r = obj(p.retrain, `${what} position training`);
      fields(r, `${what} position training`, ['done', 'from']);
      need(ROLES.includes(r.role as Role) && r.role !== 'GK' && p.role !== 'GK' && (r.done as number) >= 0 && (r.done as number) <= 1, `${what} position training`);
    }
    if (p.youth !== undefined) for (const row of list(p.youth, `${what} academy record`)) {
      const l = obj(row, `${what} academy record`);
      fields(l, `${what} academy record`, ['season', 'apps', 'minutes', 'goals', 'assists', 'ratingSum'], ['clubId']);
      club(l.clubId, `${what} academy record`);
      need(['season', 'apps', 'minutes', 'goals', 'assists'].every((k) => Number.isInteger(l[k]) && (l[k] as number) >= 0) && (l.ratingSum as number) >= 0, `${what} academy record`);
    }
    if (p.schooled !== undefined) for (const [c, d] of Object.entries(obj(p.schooled, `${what} academy time`))) {
      club(c, `${what} academy time`);
      need(Number.isInteger(d) && (d as number) >= 0 && (d as number) <= day, `${what} academy time`);
    }
    if (p.spell !== undefined) {
      const x = obj(p.spell, `${what} development`);
      fields(x, `${what} development`, ['season', 'start']);
      need((x.k === 1 || x.k === -1) && (x.half === 0 || x.half === 1), `${what} development`);
    }
    if (p.growthLog !== undefined) for (const row of list(p.growthLog, `${what} progress`)) need(Array.isArray(row) && row.length === 3 && row.every((x) => num(x)), `${what} progress`);
    if (p.skillStart !== undefined) {
      const x = obj(p.skillStart, `${what} skills at the start`);
      fields(x, `${what} skills at the start`, ['season', 'day']);
      need(x.focus === null || (FAMILIES as readonly unknown[]).includes(x.focus), `${what} skills at the start`);
      const means = list(x.means, `${what} skills at the start`);
      need(means.length === FAMILIES.length && means.every((m) => num(m)), `${what} skills at the start`);
    }
    if (p.chances !== undefined) {
      const x = obj(p.chances, `${what} chances`);
      club(x.club, `${what} chances`);
      const minutes = list(x.minutes, `${what} chances`);
      need(minutes.length <= TALK.window && minutes.every((m) => Number.isInteger(m) && (m as number) >= 0 && (m as number) <= 120), `${what} chances`);
    }
    if (p.temporary !== undefined) need(p.temporary === true && p.squad === 'senior', `${what} temporary cover`);
    for (const k of ['reach', 'approval']) fields(obj(p[k], what), what, ['home', 'neutral', 'foreign']);
    fields(obj(p.traits, what), what, ['professionalism', 'impulsiveness', 'outspokenness', 'media', 'empathy', 'resilience']);
    for (const k of ['attachment', 'trainingDays', 'debut']) numberMap(p[k], `${what} ${k}`);
    const recent = obj(p.recent, what);
    for (const k of ['form', 'minutes', 'youth']) if (k !== 'youth' || recent[k] !== undefined) need(list(recent[k], what).every((x) => num(x)), `${what} recent`);
    for (const l of rows(p.seasons, `${what} seasons`)) {
      fields(l, `${what} season`, ['season', 'apps', 'starts', 'minutes', 'goals', 'assists', 'shots', 'onTarget', 'chances', 'duels', 'duelsWon', 'faced', 'saves', 'xgFaced', 'conceded', 'onPitchConceded', 'cleanSheets', 'ratingSum', 'attachment']);
      club(l.clubId, `${what} season`);
    }
    if (p.apology !== undefined) club(obj(p.apology, what).clubId, `${what} apology`);
  }

  const xi = list(s.lineup, 'lineup');
  need(xi.length <= 11, 'lineup');
  for (const id of xi) personOrNull(id, 'lineup');

  fields(obj(s.delegation, 'delegation'), 'delegation', []);
  for (const k of ['lineup', 'interviews', 'contracts', 'training', 'squad']) need(typeof (s.delegation as Obj)[k] === 'boolean', `delegation ${k}`);
  numberMap(s.lots, 'lots');
  numberMap(s.cooldowns, 'cooldowns');
  numberMap(s.ledgerCarry, 'ledger');
  for (const v of Object.values(s.ledgerCarry as Obj)) pence(v, 'ledger');
  obj(s.done, 'done');

  for (const x of rows(s.scouts, 'scouts')) fields(x, 'scout', ['judgment'], ['id', 'name']);
  const scoutIds = (s.scouts as Obj[]).map((x) => x.id);
  need(scoutIds.length > 0, 'scouts');
  for (const [id, value] of Object.entries(obj(s.dossiers, 'dossiers'))) {
    const d = obj(value, 'dossier');
    person(id, 'dossier');
    need(d.personId === id, 'dossier');
    fields(d, 'dossier', ['knowledge', 'lastObserved'], ['strength', 'risk']);
    if (d.attrs !== null) need(list(d.attrs, 'dossier').length === 30, 'dossier attributes');
    if (d.estimate !== null) fields(obj(d.estimate, 'dossier'), 'estimate', ['current', 'low', 'high', 'potLow', 'potHigh']);
    need(d.passed === undefined || (Number.isInteger(d.passed) && (d.passed as number) >= 0 && (d.passed as number) <= day), 'passed player');
    for (const o of rows(d.observations, 'observations')) {
      fields(o, 'observation', ['day', 'minutes', 'knowledge', 'currentMid'], ['scout', 'note', 'source']);
      for (const k of ['current', 'potential']) need(list(o[k], 'observation').length === 2, 'observation range');
      for (const k of ['pro', 'reached']) need(o[k] === undefined || o[k] === true, 'observation');
      need(o.reached === undefined || o.bar !== undefined, 'observation');
      need(o.match === undefined || str(o.match), 'observation match');
      need((o.call === undefined) === (o.bar === undefined), 'scout advice');
      if (o.call !== undefined) need(['sign', 'pass', 'again'].includes(o.call as string) && num(o.bar), 'scout advice');
    }
  }
  const busy = new Set<unknown>();
  for (const a of rows(s.assignments, 'assignments')) {
    need(!busy.has(a.scoutId) && !busy.has(a.id), 'assignment scout');
    busy.add(a.scoutId).add(a.id);
    fields(a, 'assignment', ['start', 'due'], ['id']);
    need(scoutIds.includes(a.scoutId), 'assignment scout');
    personOrNull(a.personId, 'assignment');
    if (a.visit === undefined) continue;
    need(typeof a.personId === 'string' && Number.isInteger(a.visit) && (a.visit as number) >= 1 && (a.visit as number) <= WATCH.visits, 'watching brief');
  }

  checkLeagues(s, clubIds as string[], clubs, people, club, person);

  for (const t of rows(s.txns, 'transactions')) { fields(t, 'transaction', ['day', 'amount'], ['key', 'kind']); pence(t.amount, 'transaction amount'); club(t.clubId, 'transaction'); }
  const done = s.done as Obj;
  const settled = (key: string) => has(done, `txn:${key}`);
  const bidIds: unknown[] = [];
  for (const b of rows(s.bids, 'bids')) {
    fields(b, 'bid', ['day', 'deadline'], ['id', 'reason']);
    prices(b, 'bid', ['fee', 'wage']);
    person(b.personId, 'bid'); club(b.buyer, 'bid'); club(b.seller, 'bid');
    need(['open', 'agreed', 'completed', 'rejected', 'withdrawn', 'expired'].includes(b.status as string), 'bid status');
    obj(b.dossier, 'bid');
    need(b.firm === undefined || typeof b.firm === 'boolean', 'bid');
    // A settlement key that already exists would make one side of the deal pay nothing.
    if (b.status === 'open' || b.status === 'agreed') need(!settled(`fee:${b.id}`) && !settled(`sale:${b.id}`), 'bid already paid');
    bidIds.push(b.id);
  }
  need(new Set(bidIds).size === bidIds.length, 'duplicate bid');
  const signings = s.signings === undefined ? [] : rows(s.signings, 'signings');
  for (const x of signings) {
    fields(x, 'signing', ['day', 'seq'], ['id', 'reason']);
    prices(x, 'signing', ['fee', 'wage']);
    person(x.personId, 'signing'); club(x.clubId, 'signing');
    need(['queued', 'completed', 'cancelled'].includes(x.status as string), 'signing status');
    if (x.status === 'queued') need(!settled(`queued:${x.id}`), 'signing already paid');
  }
  need(new Set(signings.map((x) => x.id)).size === signings.length, 'duplicate signing');
  const interest = s.interest === undefined ? [] : rows(s.interest, 'interest');
  for (const x of interest) {
    fields(x, 'interest', ['season', 'window', 'day'], ['id', 'clubId', 'role']);
    club(x.clubId, 'interest');
    need(x.clubId !== s.userClub && x.season === s.season && (x.window === 0 || x.window === 1) && (x.day as number) <= (s.day as number)
      && (ROLES as readonly unknown[]).includes(x.role) && x.id === `${x.season}:${x.window}:${x.clubId}:${x.role}`, 'interest');
    need(['gap', 'expiry', 'age', 'upgrade', 'prospect', 'depth'].includes(x.reason as string) && ['watching', 'bid', 'signed', 'walked'].includes(x.status as string), 'interest');
    need(x.status === 'walked' ? ['price', 'wages', 'player', 'unavailable'].includes(x.walk as string) : x.walk === undefined, 'interest');
    for (const id of list(x.tried, 'interest')) person(id, 'interest');
    personOrNull(x.personId, 'interest');
    need((x.personId === null) === (x.status === 'watching'), 'interest');
  }
  need(new Set(interest.map((x) => x.id)).size === interest.length, 'duplicate interest');
  const built = s.projects === undefined ? [] : rows(s.projects, 'projects');
  for (const x of built) {
    club(x.clubId, 'project');
    need(has(PROJECTS as unknown as Obj, x.kind), 'project kind');
    need(x.kind === 'desk' ? (REGIONS as readonly unknown[]).includes(x.region) : x.region === undefined, 'project region');
    need(Number.isInteger(x.season) && Number.isInteger(x.day) && (x.day as number) <= day
      && (x.day as number) >= (x.season as number) * YEAR && (x.day as number) < ((x.season as number) + 1) * YEAR, 'project date');
  }
  // Each upgrade once, and at most one a season.
  need(new Set(built.map((x) => `${x.clubId}:${x.kind}`)).size === built.length, 'duplicate project');
  need(new Set(built.map((x) => `${x.clubId}:${x.season}`)).size === built.length, 'two projects in a season');
  // Money spent on a project must have something to show for it, or it could be bought again.
  for (const t of s.txns as Obj[]) if (t.kind === 'project') need(built.some((x) => t.key === `project:${x.clubId}:${x.kind}`), 'project payment');
  need(s.pauseReports === undefined || typeof s.pauseReports === 'boolean', 'report pause');
  if (s.finds !== undefined) {
    need(Array.isArray(s.finds), 'search results');
    const out = new Set<unknown>();
    const ids = new Set<unknown>((s.assignments as Obj[]).map((a) => a.id));
    for (const f of s.finds as Obj[]) {
      need(isObject(f) && typeof f.id === 'string' && (s.scouts as Obj[]).some((x) => x.id === f.scoutId) && !out.has(f.scoutId), 'search result');
      need(!ids.has(f.id), 'search result');
      out.add(f.scoutId);
      ids.add(f.id);
      need((REGIONS as readonly unknown[]).includes(f.region) && Number.isInteger(f.day) && (f.day as number) >= 0 && (f.day as number) <= (s.day as number), 'search result date');
      need(Array.isArray(f.personIds) && (f.personIds as unknown[]).every((id) => typeof id === 'string' && Object.hasOwn(s.people as Obj, id)), 'search result names');
    }
  }
  if (s.pledges !== undefined) for (const row of list(s.pledges, 'promises to players')) {
    const x = obj(row, 'promise to a player');
    fields(x, 'promise to a player', ['made', 'roundsLeft', 'minutes'], ['id']);
    person(x.personId, 'promise to a player');
    // Players only ever ask the manager, and the counts only ever run down from the agreed terms.
    need(x.clubId === s.userClub && Number.isInteger(x.minutes) && (x.minutes as number) >= 0 && (x.minutes as number) <= TALK.rounds * 120
      && Number.isInteger(x.roundsLeft) && (x.roundsLeft as number) >= 0 && (x.roundsLeft as number) <= TALK.rounds, 'promise to a player');
    need((x.kind === 'minutes' || x.kind === 'promotion') && ['open', 'kept', 'broken', 'void'].includes(x.status as string), 'promise to a player');
  }
  if (s.youth !== undefined) {
    const y = obj(s.youth, 'academy season');
    need(Number.isInteger(y.season) && (y.season as number) >= 0 && (y.season as number) <= (s.season as number), 'academy season');
    const played = new Set((s.fixtures as Obj[]).map((f) => f.id));
    for (const [id, score] of Object.entries(obj(y.results, 'academy results'))) need(played.has(id) && Array.isArray(score) && score.length === 2 && score.every((n) => Number.isInteger(n) && (n as number) >= 0), 'academy result');
  }
  if (s.youthHistory !== undefined) for (const row of list(s.youthHistory, 'academy history')) {
    const h = obj(row, 'academy history');
    fields(h, 'academy history', ['season'], ['champion']);
    club(h.champion, 'academy history'); personOrNull(h.best, 'academy history');
    need(h.userRank === null || Number.isInteger(h.userRank), 'academy history');
  }
  const offers = (s.delegation as Obj).coaching;
  need(offers === undefined || typeof offers === 'boolean', 'delegation coaching');
  const away = (s.delegation as Obj).scouting;
  need(away === undefined || typeof away === 'boolean', 'delegation scouting');
  const places = s.coaching === undefined ? [] : rows(s.coaching, 'coaching');
  // Sums of rounded skill points, so allow for the last decimal.
  const cap = COACHING.cap + 1e-3;
  const totals = new Map<string, number>(), taken = new Map<string, number>();
  for (const x of places) {
    club(x.clubId, 'coaching'); person(x.personId, 'coaching');
    need(Number.isInteger(x.season) && (x.season as number) >= 0 && (x.season as number) <= (s.season as number), 'coaching season');
    need(num(x.bonus) && x.bonus >= 0 && typeof x.started === 'boolean', 'coaching place');
    need(Number.isInteger(x.from) && (x.from as number) >= (x.season as number) * YEAR && (x.from as number) < ((x.season as number) + 1) * YEAR && (x.from as number) <= (s.day as number), 'coaching date');
    need(built.some((b) => b.clubId === x.clubId && b.kind === 'coaching' && (b.season as number) <= (x.season as number)), 'coaching without the project');
    const who = `${x.personId}:${x.season}`, where = `${x.clubId}:${x.season}`;
    totals.set(who, (totals.get(who) ?? 0) + (x.bonus as number));
    taken.set(where, (taken.get(where) ?? 0) + 1);
  }
  need(new Set(places.map((x) => `${x.clubId}:${x.season}:${x.personId}`)).size === places.length, 'duplicate coaching place');
  need([...taken.values()].every((n) => n <= COACHING.places), 'too many coaching places');
  need([...totals.values()].every((v) => v <= cap), 'coaching over its limit');
  for (const t of rows(s.transfers, 'transfers')) { fields(t, 'transfer', ['day', 'fee']); person(t.personId, 'transfer'); clubOrNull(t.from, 'transfer'); clubOrNull(t.to, 'transfer'); }
  for (const p of rows(s.promises, 'promises')) {
    fields(p, 'promise', ['made'], ['id', 'fixtureId']);
    person(p.personId, 'promise'); club(p.clubId, 'promise');
    need(['open', 'kept', 'broken'].includes(p.status as string), 'promise status');
  }
  for (const x of rows(s.stories, 'stories')) {
    fields(x, 'story', ['day'], ['id', 'type', 'headline', 'body']);
    personOrNull(x.personId, 'story'); clubOrNull(x.clubId, 'story');
    list(x.reactions, 'story'); list(x.effects, 'story');
    if (x.decision !== undefined) {
      const d = obj(x.decision, 'decision');
      fields(d, 'decision', ['deadline']);
      rows(d.options, 'decision');
      person(x.personId, 'decision'); club(x.clubId, 'decision');
      if (x.type === 'talk') need(d.chosen === null || d.chosen === 'staff' || (d.options as Obj[]).some((o) => o.id === d.chosen), 'decision');
    }
  }
  for (const a of rows(s.awards, 'awards')) {
    fields(a, 'award', ['season', 'day'], ['id', 'kind', 'note']);
    for (const w of list(a.winners, 'award')) person(w, 'award winner');
    for (const c of rows(a.candidates, 'award')) {
      person(c.personId, 'candidate'); club(c.clubId, 'candidate');
      fields(c, 'candidate', ['merit', 'total', 'minutes', 'goals', 'assists']);
      numberMap(c.shares, 'candidate shares');
    }
  }
  const milestoneIds: string[] = [];
  for (const m of rows(s.milestones, 'milestones')) {
    fields(m, 'milestone', ['day'], ['id', 'type', 'text']);
    person(m.personId, 'milestone'); club(m.clubId, 'milestone');
    milestoneIds.push(m.id as string);
  }
  for (const n of rows(s.nominations, 'nominations')) { person(n.personId, 'nomination'); club(n.clubId, 'nomination'); list(n.lastVote, 'nomination'); }
  for (const i of rows(s.inductions, 'inductions')) {
    fields(i, 'induction', ['season', 'day', 'skill']);
    person(i.personId, 'induction'); club(i.clubId, 'induction');
    fields(obj(i.score, 'induction'), 'induction', ['total']);
    fields(obj(i.snapshot, 'induction'), 'induction', ['age', 'from', 'to', 'apps', 'goals', 'assists', 'titles', 'awards'], ['name']);
    rows(i.votes, 'induction');
  }
  for (const h of rows(s.history, 'history')) {
    fields(h, 'history', ['season', 'userRank'], ['surprise', 'decision', 'next']);
    club(h.champion, 'history');
    for (const r of rows(h.table, 'history')) club(r.clubId, 'history');
    if (h.topScorer !== null) person(obj(h.topScorer, 'history').personId, 'history');
  }
  for (const m of rows(s.inbox, 'inbox')) fields(m, 'inbox', ['day', 'rank'], ['id', 'title', 'body']);
  for (const e of rows(s.emergencies, 'emergencies')) { person(e.personId, 'emergency'); club(e.clubId, 'emergency'); }

  // New ids are issued from `serial`, so it must be ahead of every id already issued.
  counters.push([/^b(\d+)$/, bidIds as string[]], [/^m(\d+)$/, milestoneIds], [/^q(\d+)$/, signings.map((x) => x.id as string)]);
  for (const [pattern, ids] of counters) {
    for (const id of ids) { const n = pattern.exec(id); need(!n || Number(n[1]) <= (s.serial as number), 'id counter'); }
  }
}

/** One league, unless this is the two-league test world, where nothing may cross between them. */
function checkLeagues(s: Obj, domestic: string[], clubs: Obj, people: Obj, club: (v: unknown, what: string) => void, person: (v: unknown, what: string) => void): void {
  const all = rows(s.fixtures, 'fixtures');
  const persons = Object.values(people) as Obj[];
  const awards = rows(s.awards, 'awards');
  if (s.fixtureMode !== 'two-league') {
    need(s.leagues === undefined && persons.every((p) => p.league === undefined)
      && all.every((f) => f.competition === undefined) && awards.every((a) => a.competition === undefined), 'a second league');
    checkFixtures(s, all, domestic, club, person);
    return;
  }
  const extra = rows(s.leagues, 'leagues');
  need(extra.length > 0, 'leagues');
  const home = new Map<unknown, string | undefined>(domestic.map((c) => [c, undefined]));
  for (const l of extra) {
    fields(l, 'league', [], ['id', 'name', 'region']);
    need(l.id !== 'domestic' && !String(l.id).includes(':'), 'league id');
    for (const c of list(l.clubIds, 'league clubs')) { club(c, 'league'); need(!home.has(c), 'a club in two leagues'); home.set(c, l.id as string); }
  }
  need(Object.keys(clubs).every((c) => home.has(c)), 'a club in no league');
  const ids = extra.map((l) => l.id as string);
  need(new Set(ids).size === ids.length, 'duplicate league');
  for (const p of persons) {
    need(p.league === undefined || ids.includes(p.league as string), 'player league');
    if (p.clubId !== null) need(p.league === home.get(p.clubId), 'registration across leagues');
  }
  checkCrossings(s, persons, home);
  // The one deal that may wait across leagues is the manager buying from the player's present club.
  const bids = rows(s.bids, 'bids');
  const pending = [
    ...rows(s.signings ?? [], 'signings').filter((x) => x.status === 'queued').map((x) => ({ x, buyer: x.clubId, open: false })),
    ...bids.filter((x) => x.status === 'open' || x.status === 'agreed').map((x) => ({ x, buyer: x.buyer, open: x.status === 'agreed' })),
  ];
  for (const { x, buyer, open } of pending) {
    person(x.personId, 'deal'); club(buyer, 'deal');
    const p = people[x.personId as string] as Obj;
    if (p.league !== home.get(buyer)) need(open && buyer === s.userClub && x.seller === p.clubId, 'deal across leagues');
  }
  for (const a of awards) for (const c of rows(a.candidates, 'award')) {
    // A nominee may have left since: their season must have been played in this award's league.
    need(home.get(c.clubId) === a.competition, 'award candidate from another league');
  }
  const appeared = new Set<string>();
  for (const f of all) {
    if (f.result === null) continue;
    for (const m of rows(obj(f.result, 'result').players, 'result')) {
      const key = `${m.personId as string}:${f.season as number}:${f.round as number}`;
      need(!appeared.has(key), 'two appearances in one round');
      appeared.add(key);
    }
  }
  need(all.every((f) => f.competition === undefined || ids.includes(f.competition as string)), 'fixture league');
  need(awards.every((a) => a.competition === undefined || ids.includes(a.competition as string)), 'award league');
  need(new Set(awards.map((a) => a.id)).size === awards.length, 'duplicate award');
  need(new Set(all.map((f) => f.id)).size === all.length, 'duplicate fixture');
  const inLeague = (id: string | undefined) => all.filter((f) => f.competition === id);
  for (const id of [undefined, ...ids]) {
    const mine = inLeague(id);
    need(mine.every((f) => home.get(f.home) === id && home.get(f.away) === id), 'fixture across leagues');
    checkFixtures(s, mine, id === undefined ? domestic : [...home].filter(([, l]) => l === id).map(([c]) => c as string), club, person);
  }
  // The leagues share a calendar: a round is played everywhere or nowhere.
  const played = new Map<string, boolean>();
  for (const f of all) {
    const key = `${f.season as number}:${f.round as number}`;
    need(!played.has(key) || played.get(key) === (f.result !== null), 'leagues out of step');
    played.set(key, f.result !== null);
  }
  for (const l of extra) {
    const past = rows(l.history, 'league history');
    need(past.length === (s.season as number), 'league history');
    past.forEach((h, i) => {
      need(h.season === i, 'league history');
      const table = rows(h.table, 'league history');
      for (const r of table) need(home.get(r.clubId) === l.id, 'league history club');
      need(table.length > 0 && h.champion === table[0].clubId, 'league champion');
      if (h.topScorer !== null) person(obj(h.topScorer, 'league history').personId, 'league history');
    });
  }
}

/**
 * Every move between leagues must be a purchase by the manager, backed by its completed bid, and nothing may be
 * recorded for a player at a club in a league they never moved to or from.
 */
function checkCrossings(s: Obj, persons: Obj[], home: Map<unknown, string | undefined>): void {
  const moves = new Map<unknown, Obj[]>();
  for (const t of rows(s.transfers, 'transfers')) {
    const list = moves.get(t.personId);
    if (list) list.push(t); else moves.set(t.personId, [t]);
  }
  const bought = rows(s.bids, 'bids').filter((b) => b.status === 'completed');
  const done = obj(s.done, 'done');
  const ledger = new Map<unknown, Obj[]>();
  for (const x of rows(s.txns, 'transactions')) {
    const list = ledger.get(x.key);
    if (list) list.push(x); else ledger.set(x.key, [x]);
  }
  /** One row, for the right club, day and signed amount, and the flag that stops it being paid again. */
  const paid = (key: string, clubId: unknown, amount: number, day: unknown) => {
    const found = ledger.get(key) ?? [];
    return done[`txn:${key}`] === true && found.length === 1 && found[0].clubId === clubId && found[0].amount === amount && found[0].day === day;
  };
  for (const p of persons) {
    const been = new Set<unknown>();
    let last: unknown = null;
    for (const t of moves.get(p.id) ?? []) {
      if (t.from !== null && last !== null) need(home.get(t.from) === home.get(last), 'move between leagues without a transfer');
      const from = t.from ?? last;
      if (from !== null && t.to !== null && home.get(from) !== home.get(t.to)) {
        const bid = bought.find((b) => b.personId === p.id && b.seller === t.from && b.buyer === t.to && b.fee === t.fee);
        need(t.to === s.userClub && !!bid, 'move between leagues without a transfer');
        // Earlier seasons' ledger rows have been folded into the clubs' balances.
        if ((t.day as number) >= (s.season as number) * YEAR) {
          const id = bid!.id as string, fee = bid!.fee as number;
          need(paid(`fee:${id}`, t.to, -fee, t.day) && paid(`sale:${id}`, t.from, fee, t.day), 'unpaid transfer');
        }
      }
      for (const c of [t.from, t.to]) if (c !== null) { been.add(c); last = c; }
    }
    if (p.clubId === null && last !== null) need(p.league === home.get(last), 'market of an unattached player');
    const known = (c: unknown) => need(home.get(c) === p.league || been.has(c), 'history from a league never played in');
    for (const l of rows(p.seasons, 'seasons')) known(l.clubId);
    for (const k of ['debut', 'trainingDays', 'attachment']) for (const c of Object.keys(obj(p[k], k))) known(c);
  }
}

/** Whole double round robins, played in order, with the calendar between the last result and the next match. */
function checkFixtures(s: Obj, fixtures: Obj[], clubIds: string[], club: (v: unknown, what: string) => void, person: (v: unknown, what: string) => void): void {
  const season = s.season as number, day = s.day as number;
  const rounds = 2 * (clubIds.length - 1);
  const bySeason = new Map<number, Obj[]>();
  const ids = new Set<unknown>();
  for (const f of fixtures) {
    fields(f, 'fixture', ['season', 'round', 'day'], ['id', 'home', 'away']);
    club(f.home, 'fixtures'); club(f.away, 'fixtures');
    need(!ids.has(f.id), 'duplicate fixture');
    ids.add(f.id);
    need((f.season as number) <= season && f.day === (f.season as number) * YEAR + ROUND_DAYS[f.round as number], 'fixture date');
    bySeason.set(f.season as number, [...(bySeason.get(f.season as number) ?? []), f]);
    if (f.result === null) continue;
    const r = obj(f.result, 'result');
    for (const side of ['home', 'away']) fields(obj(r[side], 'result'), 'result', ['goals', 'shots', 'onTarget', 'xg', 'possession']);
    for (const m of rows(r.players, 'result')) {
      person(m.personId, 'result'); club(m.clubId, 'result');
      fields(m, 'result', ['minutes', 'goals', 'assists', 'rating']);
    }
    for (const g of rows(r.goals, 'result')) { person(g.scorer, 'goal'); club(g.clubId, 'goal'); }
    for (const k of ['stints', 'shots', 'duels', 'notes']) list(r[k], 'result');
  }
  need(bySeason.has(season), 'current schedule');
  for (const [year, all] of bySeason) {
    need(all.length === rounds * clubIds.length / 2, 'schedule length');
    need(new Set(all.map((f) => `${f.home}:${f.away}`)).size === all.length, 'schedule pairings');
    let unplayed = false;
    for (let round = 0; round < rounds; round++) {
      const games = all.filter((f) => f.round === round);
      need(new Set(games.flatMap((f) => [f.home, f.away])).size === clubIds.length && games.length * 2 === clubIds.length, 'schedule round');
      const played = games.filter((f) => f.result !== null).length;
      need(played === 0 || played === games.length, 'half-played round');
      if (played) need(!unplayed && (games[0].day as number) <= day, 'results out of order');
      else { need(year === season && (games[0].day as number) >= day, 'missing results'); unplayed = true; }
    }
  }
}
