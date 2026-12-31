// Past season 30: debt, save size, and whether retirements and history stay whole, under rules 12 and rules 13.
// The manager asks for more on every offer that allows it and otherwise declines, so the two arms can differ:
// with every offer declined they play out the same. Goes to test-output/late-world-<seed>-<rules>.json.
//   SEEDS=1 ARMS=12,13 YEARS=45 npx vitest run --config vitest.longrun.config.ts tests/late-world.longrun.ts
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 13 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { createCareer, dispatch, must, settle } from './helpers';
import { nextFixture } from '../src/sim/season';
import { parseSave, serialize } from '../src/sim/save';
import { stretched } from '../src/sim/planning';
import { members } from '../src/sim/squad';
import { age } from '../src/sim/ratings';
import { ASK, YEAR } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '1,2,3,4').split(',').map(Number);
const ARMS = (process.env.ARMS ?? '12,13').split(',').map(Number);
const YEARS = Number(process.env.YEARS ?? 45);
const million = (pence: number) => Math.round(pence / 1e6) / 100;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

test.each(SEEDS.flatMap((seed) => ARMS.map((rules) => [seed, rules])))('seed %i, rules %i', { timeout: 3_600_000 }, (seed, rules) => {
  held.rules = rules;
  let s: GameState = createCareer(seed);
  const asked = new Set<string>();
  const books = (x: GameState) => Object.values(x.clubs).map((c) => c.cash - (x.ledgerCarry[c.id] ?? 0) - sum(x.txns.filter((t) => t.clubId === c.id).map((t) => t.amount)));
  const opened = books(s);
  /** Every retired career, season of history, award and induction as first written. None may change or go missing. */
  const retired = new Map<string, string>(), history: string[] = [], awards = new Map<string, string>(), inductions = new Map<string, string>();
  const career = (id: string) => JSON.stringify([s.people[id].seasons, s.people[id].debut, s.people[id].born, s.people[id].last]);
  const rows: object[] = [];
  let sales = 0;
  for (let y = 0; y < YEARS; y++) {
    while (s.season === y) {
      for (const b of s.bids.filter((x) => x.seller === s.userClub && x.status === 'open' && !asked.has(x.id) && !x.firm)) {
        asked.add(b.id);
        const fee = rules >= 13 ? Math.ceil((b.fee * ASK) / 10_000) * 10_000 : Math.round((b.fee * 1.15) / 100_000) * 100_000;
        const out = dispatch(s, { type: 'answerBid', bidId: b.id, answer: 'counter', counter: fee > b.fee ? fee : b.fee + 1000 });
        if (!out.error) s = out.state;
      }
      s = must(settle(s), nextFixture(s) ? { type: 'play' } : { type: 'endSeason', letContractsLapse: true });
      if (s.season === y) for (const b of s.bids) if (b.seller === s.userClub && b.status === 'completed' && asked.has(b.id)) { sales++; asked.delete(b.id); }
    }
    expect(s.rules).toBe(rules);
    const text = serialize(s);
    expect(serialize(parseSave(text))).toBe(text);
    expect(books(s)).toEqual(opened);

    expect(s.history).toHaveLength(y + 1);
    history.push(JSON.stringify({ ...s.history[y], next: '' }));
    s.history.forEach((h, i) => expect(JSON.stringify({ ...h, next: '' })).toBe(history[i]));
    for (const h of s.history) if (h.topScorer) expect(s.people[h.topScorer.personId]).toBeDefined();
    for (const [id, was] of retired) { expect(s.people[id]?.squad).toBe('retired'); expect(career(id)).toBe(was); }
    let fresh = 0;
    for (const p of Object.values(s.people)) if (p.squad === 'retired' && !retired.has(p.id)) {
      retired.set(p.id, career(p.id)); fresh++;
      expect(p.clubId).toBeNull();
      expect(s.milestones.some((m) => m.personId === p.id && m.type === 'retired')).toBe(true);
    }
    for (const a of s.awards) { const was = awards.get(a.id); if (was) expect(JSON.stringify(a)).toBe(was); else awards.set(a.id, JSON.stringify(a)); }
    expect(s.awards).toHaveLength(awards.size);
    const key = (x: { personId: string; clubId: string }) => `${x.personId}:${x.clubId}`;
    for (const i of s.inductions) { const was = inductions.get(key(i)); if (was) expect(JSON.stringify(i)).toBe(was); else inductions.set(key(i), JSON.stringify(i)); }
    expect(s.inductions).toHaveLength(inductions.size);
    for (const m of s.milestones) expect(s.people[m.personId]).toBeDefined();

    const computers = s.fixtureClubs.filter((c) => c !== s.userClub), people = Object.values(s.people);
    const keepers = computers.map((c) => members(s, c, 'senior').filter((p) => p.role === 'GK' && !p.temporary).length);
    rows.push({
      season: y + 1, managerCash: million(s.clubs[s.userClub].cash), computersInDebt: computers.filter((c) => s.clubs[c].cash < 0).length,
      lowestComputerCash: million(Math.min(...computers.map((c) => s.clubs[c].cash))), stretched: computers.filter((c) => stretched(s, c)).length,
      saveMB: Math.round(new TextEncoder().encode(text).length / 1e4) / 100, people: people.length, retired: retired.size, retiredNow: fresh, inductions: s.inductions.length,
      sales, keepers: sum(keepers) / keepers.length, fourOrMore: keepers.filter((k) => k >= 4).length,
      youthMinutes: sum(people.map((p) => sum(p.seasons.filter((l) => l.season === y && computers.includes(l.clubId) && age(p, y * YEAR) <= 21).map((l) => l.minutes)))),
    });
  }
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/late-world-${seed}-${rules}.json`, JSON.stringify({ seed, rules, rows }));
});
