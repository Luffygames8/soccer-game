import type { Fixture, GameState } from './types';
import { Rng } from './rng';
import { DOMESTIC, clubsIn, keyTail } from './leagues';

export interface Row { clubId: string; played: number; won: number; drawn: number; lost: number; gf: number; ga: number; gd: number; points: number; form: ('W' | 'D' | 'L')[] }

export function makeFixtures(seed: number, season: number, clubIds: string[], league = DOMESTIC): Fixture[] {
  const order = new Rng(seed, 'schedule', season, ...keyTail(league)).shuffle(clubIds);
  const competition = league === DOMESTIC ? {} : { competition: league };
  const n = order.length;
  const out: Fixture[] = [];
  const ring = order.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const list = [order[0], ...ring.slice(r), ...ring.slice(0, r)];
    for (let i = 0; i < n / 2; i++) {
      let [a, b] = [list[i], list[n - 1 - i]];
      if ((i === 0 && r % 2 === 1) || (i > 0 && i % 2 === 1)) [a, b] = [b, a];
      for (const [round, home, away] of [[r, a, b], [r + n - 1, b, a]] as const) {
        out.push({ id: `s${season}r${round}-${home}-${away}`, season, round, day: season * 364 + 21 + 24 * round, home, away, result: null, ...competition });
      }
    }
  }
  return out.sort((a, b) => a.round - b.round || a.id.localeCompare(b.id));
}

export function table(s: GameState, beforeRound = Infinity, league = DOMESTIC): Row[] {
  const rows: Record<string, Row> = {};
  for (const id of clubsIn(s, league)) rows[id] = { clubId: id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0, form: [] };
  for (const f of s.fixtures) {
    if (!f.result || f.season !== s.season || f.round >= beforeRound || (f.competition ?? DOMESTIC) !== league) continue;
    const h = f.result.home.goals, a = f.result.away.goals;
    for (const [id, gf, ga] of [[f.home, h, a], [f.away, a, h]] as const) {
      const r = rows[id];
      r.played++; r.gf += gf; r.ga += ga; r.gd = r.gf - r.ga;
      if (gf > ga) { r.won++; r.points += 3; r.form.push('W'); }
      else if (gf === ga) { r.drawn++; r.points += 1; r.form.push('D'); }
      else { r.lost++; r.form.push('L'); }
    }
  }
  return Object.values(rows).sort((a, b) =>
    b.points - a.points || b.gd - a.gd || b.gf - a.gf || b.won - a.won || s.lots[a.clubId] - s.lots[b.clubId] || a.clubId.localeCompare(b.clubId));
}
