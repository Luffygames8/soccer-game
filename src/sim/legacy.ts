import { FAMILY_SKILLS, ROLE_WEIGHTS, FAMILIES, SKILLS, ROLE_LINE, YEAR } from './rules';
import type { GameState, Induction, LegacyScore, Milestone, Person } from './types';
import { age, fullName } from './ratings';
import { mean } from './rng';
import { performances } from './awards';
import { leagueIds } from './leagues';

export const clubsOf = (p: Person): string[] => [...new Set([...p.seasons.map((x) => x.clubId), ...Object.keys(p.trainingDays)])];

/** Each player's milestones, in the order they happened. */
export type MilestoneIndex = Map<string, Milestone[]>;
const milestonesOf = (s: GameState, personId: string, index?: MilestoneIndex): Milestone[] =>
  index ? index.get(personId) ?? [] : s.milestones.filter((m) => m.personId === personId);

/** `scores` are the player's best club-season performance scores, computed at each season close. */
export function legacyScore(s: GameState, p: Person, clubId: string, index?: MilestoneIndex): LegacyScore {
  const lines = p.seasons.filter((x) => x.clubId === clubId);
  const bySeason = new Map<number, number>();
  for (const l of lines) bySeason.set(l.season, (bySeason.get(l.season) ?? 0) + l.apps);
  const equivalents = [...bySeason.values()].reduce((t, apps) => t + Math.min(1, apps / 14), 0);
  const scores = lines.map((l) => l.score ?? 0).filter((v) => v > 0).sort((a, b) => b - a).slice(0, 5);
  while (scores.length < 5) scores.push(0);
  const titles = lines.filter((l) => l.title).length;
  const mine = milestonesOf(s, p.id, index).filter((m) => m.clubId === clubId);
  const moments = new Set(mine.filter((m) => ['record', 'first', 'decisive'].includes(m.type)).map((m) => m.day)).size;
  const awards = mine.reduce((t, m) => t + (m.type === 'award' ? 40 : m.type === 'award-youth' ? 20 : 0), 0);
  const weight = lines.reduce((t, l) => t + l.minutes, 0);
  const attachment = weight ? lines.reduce((t, l) => t + l.attachment * l.minutes, 0) / weight : 0;
  const cap = (v: number) => Math.min(100, v);
  const parts = {
    service: cap(equivalents * 10), performance: cap(mean(scores)), team: cap(25 * titles), moments: cap(25 * moments),
    awards: cap(awards), attachment: cap(attachment), academy: cap(((p.trainingDays[clubId] ?? 0) / (2 * YEAR)) * 100),
    leadership: cap(20 * lines.filter((l) => l.captain).length),
  };
  const total = 0.2 * parts.service + 0.2 * parts.performance + 0.15 * parts.team + 0.15 * parts.moments
    + 0.1 * parts.awards + 0.1 * parts.attachment + 0.05 * parts.academy + 0.05 * parts.leadership;
  return { total, parts };
}

export const tier = (v: number): string =>
  v >= 85 ? 'Immortal' : v >= 65 ? 'Legend' : v >= 50 ? 'Icon' : v >= 35 ? 'Fan favourite' : v >= 20 ? 'Recognised' : 'Remembered';

export function vote(score: LegacyScore, failed: number): { member: string; yes: boolean; why: string }[] {
  const x = score.parts;
  const relief = Math.min(10, failed * 2);
  const test = (member: string, checks: [string, number, number][]) => {
    const hit = checks.find(([, v, need]) => v >= need - relief);
    return { member, yes: !!hit, why: hit ? `${hit[0]} ${Math.round(hit[1])}` : checks.map(([n, v, need]) => `${n} ${Math.round(v)} of ${need - relief}`).join(', ') };
  };
  return [
    test('Club historian', [['Service', x.service, 70], ['Historic moments', x.moments, 75]]),
    test('Supporters', [['Attachment', x.attachment, 75]]),
    test('Former professional', [['Performance', x.performance, 70]]),
    test('Academy director', [['Academy', x.academy, 75], ['Leadership', x.leadership, 60]]),
    test('Executive', [['Team success', x.team, 50], ['Historic moments', x.moments, 50]]),
  ];
}

/** The skill a legend can help teach. */
export function benefitSkill(p: Person): number {
  const byValue = (ids: number[]) => [...ids].sort((a, b) => p.skills[b] - p.skills[a] || a - b);
  const outfield = byValue(SKILLS.map((_, i) => i).filter((i) => i < 24));
  if (ROLE_LINE[p.role] === 'MID' && outfield.slice(0, 3).includes(4)) return 4;
  const top = FAMILIES.reduce((a, f) => (ROLE_WEIGHTS[p.role][f] > ROLE_WEIGHTS[p.role][a] ? f : a), FAMILIES[0]);
  return byValue(FAMILY_SKILLS[top])[0];
}

export const benefit = (n: number): number => 0.1 * (1 - 0.8 ** n);

export function boostsFor(s: GameState, clubId: string): Record<number, number> {
  const bySkill = new Map<number, Set<string>>();
  for (const i of s.inductions) if (i.clubId === clubId) bySkill.set(i.skill, (bySkill.get(i.skill) ?? new Set()).add(i.personId));
  return Object.fromEntries([...bySkill].map(([skill, set]) => [skill, benefit(set.size)]));
}

export const inducted = (s: GameState, personId: string, clubId: string): boolean =>
  s.inductions.some((i) => i.personId === personId && i.clubId === clubId);

export function eligible(score: LegacyScore, p: Person, s: GameState, clubId: string, index?: MilestoneIndex): string | null {
  if (score.total >= 65) return `Legacy score ${Math.round(score.total)}`;
  const seasons = p.seasons.filter((l) => l.clubId === clubId && l.apps >= 7).length;
  const moments = milestonesOf(s, p.id, index).filter((m) => m.clubId === clubId && (m.type === 'first' || m.type === 'record')).length;
  return seasons >= 8 && moments >= 2 ? `${seasons} seasons and ${moments} club firsts` : null;
}

export function assess(s: GameState, personId: string, clubId: string, reason: string): boolean {
  if (inducted(s, personId, clubId) || s.done[`vote:${personId}:${clubId}:${s.season}`]) return false;
  s.done[`vote:${personId}:${clubId}:${s.season}`] = true;
  const p = s.people[personId];
  const score = legacyScore(s, p, clubId);
  let nom = s.nominations.find((n) => n.personId === personId && n.clubId === clubId);
  if (!nom) s.nominations.push((nom = { personId, clubId, failed: 0, lastVote: [], reason }));
  const votes = vote(score, nom.failed);
  nom.lastVote = votes.map((v) => `${v.member}: ${v.yes ? 'yes' : 'no'} (${v.why})`);
  if (votes.filter((v) => v.yes).length < 3) { nom.failed++; return false; }
  const lines = p.seasons.filter((l) => l.clubId === clubId);
  const sum = (k: 'apps' | 'goals' | 'assists') => lines.reduce((t, l) => t + l[k], 0);
  const induction: Induction = {
    id: `h${++s.serial}`, personId, clubId, season: s.season, day: s.day, score, votes, skill: benefitSkill(p),
    snapshot: {
      name: fullName(p), age: age(p, s.day), from: Math.min(...lines.map((l) => l.season)), to: Math.max(...lines.map((l) => l.season)),
      apps: sum('apps'), goals: sum('goals'), assists: sum('assists'), titles: lines.filter((l) => l.title).length,
      awards: s.milestones.filter((m) => m.personId === personId && m.clubId === clubId && m.type.startsWith('award')).length,
    },
  };
  s.inductions.push(induction);
  s.nominations = s.nominations.filter((n) => n !== nom);
  s.milestones.push({ id: `m${++s.serial}`, day: s.day, personId, clubId, type: 'induction', text: `Entered the ${s.clubs[clubId].short} Hall of Fame` });
  return true;
}

/** Annual pass over retired players. */
export function assessRetired(s: GameState): void {
  // Indexed once per pass. The pass only adds induction milestones, which neither test counts.
  const index: MilestoneIndex = new Map();
  for (const m of s.milestones) {
    const list = index.get(m.personId);
    if (list) list.push(m); else index.set(m.personId, [m]);
  }
  for (const p of Object.values(s.people)) {
    if (p.squad !== 'retired') continue;
    for (const clubId of clubsOf(p)) {
      if (inducted(s, p.id, clubId)) continue;
      const nom = s.nominations.find((n) => n.personId === p.id && n.clubId === clubId);
      const reason = nom?.reason ?? eligible(legacyScore(s, p, clubId, index), p, s, clubId, index);
      if (reason) assess(s, p.id, clubId, reason);
    }
  }
}

/** Freeze each player-season performance score so it survives ledger compaction. */
export function stampScores(s: GameState, measured = leagueIds(s).map((league) => performances(s, league))): void {
  for (const x of measured.flat()) {
    const line = s.people[x.personId].seasons.find((l) => l.season === s.season && l.clubId === x.clubId);
    if (line && x.minutes >= 180) line.score = Math.round(x.composite * 10) / 10;
  }
}
