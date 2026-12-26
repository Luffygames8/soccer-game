import type { GameState } from './types';
import { SCHEMA } from './generate';

export class SaveError extends Error {}

export const serialize = (s: GameState): string => JSON.stringify(s);

const fail = (why: string): never => { throw new SaveError(why); };
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Parse and check a save. Throws SaveError and never touches anything already stored. */
export function parseSave(text: string): GameState {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { fail('That file is not a career save'); }
  if (!isObject(raw) || typeof raw.schema !== 'number') fail('That file is not a career save');
  const s = raw as unknown as GameState;
  if (s.schema > SCHEMA) fail('This save was made by a newer version of the game. Update before opening it.');
  if (s.schema < 1) fail('This save is too old to migrate');
  for (const k of ['clubs', 'people', 'dossiers', 'done', 'lots', 'delegation'] as const) if (!isObject(s[k])) fail(`Save is damaged: ${k}`);
  for (const k of ['fixtures', 'txns', 'bids', 'transfers', 'promises', 'stories', 'awards', 'milestones', 'inductions', 'nominations', 'history', 'inbox', 'assignments', 'lineup', 'fixtureClubs', 'scouts', 'emergencies'] as const) {
    if (!Array.isArray(s[k])) fail(`Save is damaged: ${k}`);
  }
  for (const k of ['seed', 'rev', 'season', 'day', 'serial'] as const) if (!Number.isFinite(s[k])) fail(`Save is damaged: ${k}`);
  if (!s.clubs[s.userClub]) fail('Save is damaged: your club is missing');
  for (const c of s.fixtureClubs) if (!s.clubs[c] || !Number.isFinite(s.clubs[c].cash)) fail('Save is damaged: clubs');
  for (const [id, p] of Object.entries(s.people)) {
    if (!isObject(p) || p.id !== id || !Array.isArray(p.skills) || p.skills.length !== 30 || !p.skills.every(Number.isFinite)) fail(`Save is damaged: player ${id}`);
    if (p.clubId !== null && !s.clubs[p.clubId]) fail(`Save is damaged: registration of ${id}`);
  }
  for (const f of s.fixtures) if (!s.clubs[f.home] || !s.clubs[f.away]) fail('Save is damaged: fixtures');
  return s;
}
