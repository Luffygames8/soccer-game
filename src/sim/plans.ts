/**
 * Individual development plans (rules 5). A focus moves growth between skill families without adding any.
 * Learning a second position forgoes a share of growth and costs a little in the player's own position.
 * Staff recommendations read only what the manager can also see: current skills, age and the squad.
 */
import { RETRAIN, ROLE_WEIGHTS, ROLES, SECONDARY_ROLES, FAMILIES, type Family, type Role } from './rules';
import type { GameState, Person } from './types';
import { age, ovr, familyMean } from './ratings';
import { members } from './squad';
import { addMilestone } from './milestones';
import { fullName } from './ratings';

export const planned = (s: GameState): boolean => s.rules >= 5;

/** Why this player cannot start learning this position, or null. */
export function retrainError(s: GameState, p: Person, role: Role): string | null {
  if (!planned(s)) return 'Position training starts next season';
  if (p.squad !== 'senior' && p.squad !== 'academy') return 'Not in a squad';
  if (!ROLES.includes(role) || role === 'GK' || p.role === 'GK') return 'Goalkeepers stay in goal';
  if (role === p.role || p.secondary.includes(role)) return 'They already play there';
  if (p.secondary.length >= RETRAIN.maxSecondary) return 'They already cover two other positions';
  return null;
}

/** How many fit rounds the move takes without match practice in the new position. */
export const retrainRounds = (from: Role, to: Role): number => (SECONDARY_ROLES[from].includes(to) ? RETRAIN.near : RETRAIN.far);

/**
 * One round's progress. `share` is the part of the interval the player was fit for; match minutes in the
 * new position count it twice. Professionalism is deliberately absent: visible progress would reveal it.
 */
export function learn(s: GameState, p: Person, share: number, minutesThere: number): void {
  const r = p.retrain;
  if (!r) return;
  r.done = Math.min(1, r.done + (share * (minutesThere >= 45 ? 2 : 1)) / retrainRounds(p.role, r.role));
  if (r.done < 1 - 1e-9) return;
  p.secondary = [...p.secondary, r.role];
  delete p.retrain;
  if (p.clubId) addMilestone(s, p.id, p.clubId, 'retrained', `Learned to play ${r.role}`);
  if (p.clubId === s.userClub) s.inbox.push({ id: `in-role-${p.id}-${r.role}`, day: s.day, rank: 3, link: `player:${p.id}`, title: `${fullName(p)} can now play ${r.role}`, body: 'Their new position counts as a second position from the next match.' });
}

export interface StaffPlan { focus: Family | null; retrain: Role | null; why: string }

/** The weakest part of the player's own position, if it is clearly behind the rest. */
function weakest(p: Person): Family | null {
  const weights = ROLE_WEIGHTS[p.role];
  const level = ovr(p);
  let best: Family | null = null, worst = 0;
  for (const f of FAMILIES) {
    if (weights[f] < 15) continue;
    const lag = weights[f] * (level - familyMean(p.skills, f));
    if (lag > worst) { worst = lag; best = f; }
  }
  return worst >= 100 ? best : null;
}

/**
 * A second position is suggested only to a young outfield player with none, who is not first choice in their
 * own, where the club has fewer than two who can play a neighbouring one.
 */
function gap(s: GameState, p: Person): Role | null {
  if (!p.clubId || p.role === 'GK' || p.secondary.length || age(p, s.day) > 23) return null;
  const seniors = members(s, p.clubId, 'senior');
  const rivals = seniors.filter((x) => x.id !== p.id && x.role === p.role && ovr(x) >= ovr(p));
  if (rivals.length < 2) return null;
  const cover = (role: Role) => seniors.filter((x) => x.role === role || x.secondary.includes(role) || x.retrain?.role === role).length;
  return SECONDARY_ROLES[p.role].find((role) => cover(role) < 2) ?? null;
}

export function staffPlan(s: GameState, p: Person): StaffPlan {
  const short = p.retrain ? null : gap(s, p);
  const retrain = p.retrain?.role ?? short;
  const focus = weakest(p);
  const why = short ? `We are short at ${short} and they are behind others at ${p.role}.`
    : focus ? 'This is the weakest part of their position.' : 'Their game is even: a balanced plan suits them.';
  return { focus, retrain, why };
}

export function applyStaffPlan(s: GameState, p: Person, from = s.day): void {
  const plan = staffPlan(s, p);
  p.focus = plan.focus;
  if (plan.retrain && !p.retrain && !retrainError(s, p, plan.retrain)) p.retrain = { role: plan.retrain, done: 0, from };
  delete p.planOwn;
}

/** At the start of a season the staff set plans for computer clubs, and for the manager's unless they chose. */
export function seasonPlans(s: GameState, from: number): void {
  for (const p of Object.values(s.people)) {
    if (!p.clubId || (p.squad !== 'senior' && p.squad !== 'academy') || p.temporary) continue;
    if (p.clubId === s.userClub && (p.planOwn || !s.delegation.training)) continue;
    // Set at the opening, though this runs at the first match: the interval counts from then, or from arrival.
    const arrived = s.transfers.reduce((day, t) => (t.personId === p.id && t.to === p.clubId && t.day > day ? t.day : day), from);
    applyStaffPlan(s, p, arrived);
  }
}
