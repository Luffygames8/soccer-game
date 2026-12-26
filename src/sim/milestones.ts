import type { GameState } from './types';

export function addMilestone(s: GameState, personId: string, clubId: string, type: string, text: string, key = `${type}:${personId}:${clubId}:${s.day}`): boolean {
  if (s.done[`ms:${key}`]) return false;
  s.done[`ms:${key}`] = true;
  s.milestones.push({ id: `m${++s.serial}`, day: s.day, personId, clubId, type, text });
  return true;
}
