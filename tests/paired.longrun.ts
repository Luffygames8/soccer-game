// Measured, not asserted: the same seeds played by a manager who saves, buys the desk first, or buys
// coaching first. POLICY=save|desk|coaching SEEDS=21,22 npm run longrun -- paired
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, fullSeasonEnd, playMatch } from './helpers';
import { coached, headroom, placesOf } from '../src/sim/coaching';
import { projectQuote } from '../src/sim/projects';
import { sellerFloor, windowOpen } from '../src/sim/market';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
import { coverageGaps } from '../src/sim/generate';
import type { GameState, Person } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '21,22,23,24').split(',').map(Number);
const POLICY = process.env.POLICY ?? 'coaching';
const HORIZON = 15;
const ORDER = { save: [], desk: ['desk', 'coaching'], coaching: ['coaching', 'desk'] } as const;
const REGION = 'Iberia';

/** The manager: buys in the policy's order when affordable, keeps a scout in one region and signs what turns up. */
function manage(s: GameState, stats: { trips: number; tripDays: number; signings: number; deals: number }): GameState {
  // Once a season, between windows, try to agree a signing so there is money promised that could fail.
  const done = s.bids.some((b) => b.buyer === s.userClub && b.day >= s.season * 364) ;
  if (!done && !windowOpen(s) && s.day - s.season * 364 < 100) {
    for (const p of Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub).sort((a, b) => ovr(a) - ovr(b) || a.id.localeCompare(b.id))) {
      const out = dispatch(s, { type: 'bid', personId: p.id, fee: Math.ceil(sellerFloor(s, p) * 1.05) });
      if (!out.error && out.state.bids.some((b) => b.personId === p.id && b.status === 'agreed')) { s = out.state; stats.deals++; break; }
    }
  }
  for (const kind of ORDER[POLICY as keyof typeof ORDER]) {
    if (!projectQuote(s, s.userClub, kind, REGION).error) s = dispatch(s, { type: 'project', kind, region: REGION }).state;
  }
  for (const scout of s.scouts) {
    const out = dispatch(s, { type: 'scout', scoutId: scout.id, personId: null, region: REGION });
    if (out.error) continue;
    s = out.state;
    const a = s.assignments.at(-1)!;
    stats.trips++; stats.tripDays += a.due - a.start;
  }
  for (const id of Object.keys(s.dossiers).sort()) {
    const p = s.people[id];
    if (p.squad !== 'pool' || age(p, s.day) > 18) continue;
    const out = dispatch(s, { type: 'signTrial', personId: id, to: 'academy' });
    if (!out.error) { s = out.state; stats.signings++; }
  }
  return s;
}

test(`paired ${POLICY}`, () => {
  const runs = SEEDS.map((seed) => {
    let s = createCareer(seed);
    const stats = { trips: 0, tripDays: 0, signings: 0, deals: 0, failedDeals: 0, debtSeasons: 0, shortages: 0, graduates: 0 };
    // Each chosen prospect beside the unchosen teammate closest in age, ability and visible headroom then.
    const pairs: { chosen: string; control: string; bonus: number; chosenGain: number; controlGain: number }[] = [];
    for (let season = 0; season < HORIZON; season++) {
      s = manage(s, stats);
      const start = new Map(Object.values(s.people).filter((p) => p.squad === 'academy').map((p) => [p.id, ovr(p)]));
      const room = new Map(members(s, s.userClub, 'academy').map((p) => [p.id, headroom(s, p)]));
      for (let i = 0; i < 14; i++) { s = playMatch(s); s = manage(s, stats); }
      const club = s.userClub;
      const chosen = new Set(placesOf(s, club).filter((x) => x.started).map((x) => x.personId));
      const stay = members(s, club, 'academy').filter((p) => start.has(p.id));
      const taken = new Set<string>();
      const distance = (a: Person, b: Person) => Math.abs(age(a, s.day) - age(b, s.day)) * 3 + Math.abs(start.get(a.id)! - start.get(b.id)!) + Math.abs((room.get(a.id) ?? 0) - (room.get(b.id) ?? 0));
      for (const p of stay.filter((x) => chosen.has(x.id))) {
        const c = stay.filter((x) => !chosen.has(x.id) && !taken.has(x.id)).sort((a, b) => distance(a, p) - distance(b, p))[0];
        if (!c) continue;
        taken.add(c.id);
        pairs.push({ chosen: p.id, control: c.id, bonus: coached(s, p.id), chosenGain: ovr(p) - start.get(p.id)!, controlGain: ovr(c) - start.get(c.id)! });
      }
      stats.shortages += coverageGaps(members(s, club, 'senior')).length;
      // A reload changes nothing that follows.
      expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));
      s = fullSeasonEnd(parseSave(serialize(s)));
      stats.failedDeals += [...s.bids.filter((b) => b.buyer === club && b.status === 'withdrawn' && b.day >= season * 364), ...(s.signings ?? []).filter((x) => x.clubId === club && x.status === 'cancelled' && x.day >= season * 364)]
        .filter((d) => /fund|wage/.test(d.reason)).length;
      stats.debtSeasons += +(s.clubs[club].cash < 0);
    }
    const me = s.userClub;
    const minutes = (id: string) => s.people[id].seasons.filter((l) => l.clubId === me).reduce((t, l) => t + l.minutes, 0);
    const turnedPro = (id: string) => s.milestones.some((m) => m.personId === id && m.clubId === me && m.type === 'professional');
    stats.graduates = s.milestones.filter((m) => m.clubId === me && m.type === 'professional').length;
    // A player counts once: anyone who was ever coached is left out of the comparison group.
    const everChosen = new Set(pairs.map((x) => x.chosen));
    const ids = (k: 'chosen' | 'control') => [...new Set(pairs.map((x) => x[k]))].filter((id) => k === 'chosen' || !everChosen.has(id));
    const outcome = (k: 'chosen' | 'control') => ({ players: ids(k).length, turnedPro: ids(k).filter(turnedPro).length, seniorMinutes: ids(k).reduce((t, id) => t + minutes(id), 0) });
    return {
      seed, ...stats, emergencies: s.emergencies.filter((e) => e.clubId === me).length, cashM: Math.round(s.clubs[me].cash / 1e7) / 10,
      built: (s.projects ?? []).filter((x) => x.clubId === me).map((x) => `${x.kind}@${x.season}`), aiBuilt: (s.projects ?? []).filter((x) => x.clubId !== me).length,
      pairs: pairs.length, bonus: pairs.reduce((t, x) => t + x.bonus, 0), atCap: pairs.filter((x) => x.bonus >= 0.499).length,
      chosenGain: pairs.reduce((t, x) => t + x.chosenGain, 0), controlGain: pairs.reduce((t, x) => t + x.controlGain, 0),
      chosen: outcome('chosen'), control: outcome('control'),
    };
  });
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/paired-${POLICY}-${SEEDS[0]}.json`, JSON.stringify({ policy: POLICY, seeds: SEEDS, seasons: HORIZON, runs }));
});
