// Paired measurement for the counter-offer and fee-limit trial: the same seeds under rules 12 and under rules 13.
// The rules are held for whole careers, rollover included, by standing in for the current rules version.
// The manager asks for more on every offer that allows it, and otherwise declines.
import { expect, test, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';

const held = vi.hoisted(() => ({ rules: 13 }));
vi.mock('../src/sim/rules', async (original) => {
  const real = await original<Record<string, unknown>>();
  return { ...real, get RULES_VERSION() { return held.rules; } };
});

import { createCareer, dispatch, must, settle } from './helpers';
import { settledRight } from './settlement';
import { ASK, YEAR } from '../src/sim/rules';
import { age } from '../src/sim/ratings';
import type { Bid, GameState, Txn } from '../src/sim/types';

const SEEDS = 40, SEASONS = 3;
/** What the screen asks for under each set of rules. */
const ask = (rules: number, b: Bid) => (rules >= 13 ? Math.ceil((b.fee * ASK) / 10_000) * 10_000 : Math.round((b.fee * 1.15) / 100_000) * 100_000);

function career(rules: number, seed: number) {
  held.rules = rules;
  let s: GameState = createCareer(seed);
  /** Every offer for the manager's player, as last seen. The ledger is compacted each season, so entries are kept as they appear. */
  const offers = new Map<string, { asked: boolean; firm: boolean; refused: string | null; status: Bid['status']; fee: number; buyer: string; seller: string }>();
  const ledger = new Map<string, Txn>();
  const look = () => {
    for (const x of s.txns) ledger.set(x.key, x);
    for (const b of s.bids) {
      const known = offers.get(b.id);
      if (known) { known.status = b.status; known.fee = b.fee; }
    }
  };
  while (s.season < SEASONS) {
    for (const b of s.bids.filter((x) => x.seller === s.userClub && x.status === 'open' && !offers.has(x.id))) {
      const row = { asked: false, firm: !!b.firm, refused: null as string | null, status: b.status, fee: b.fee, buyer: b.buyer, seller: b.seller };
      offers.set(b.id, row);
      if (b.firm) continue;
      const fee = ask(rules, b);
      const out = dispatch(s, { type: 'answerBid', bidId: b.id, answer: 'counter', counter: fee > b.fee ? fee : b.fee + 1000 });
      // A counter the game will not take is counted with its reason, never dropped.
      if (out.error) { row.refused = out.error; continue; }
      s = out.state;
      row.asked = true;
      look();
    }
    s = must(settle(s), s.fixtures.some((f) => f.season === s.season && !f.result && (f.home === s.userClub || f.away === s.userClub)) ? { type: 'play' } : { type: 'endSeason', letContractsLapse: true });
    expect(s.rules).toBe(rules);
    look();
  }
  const computers = s.fixtureClubs.filter((c) => c !== s.userClub);
  const rows = [...offers];
  // A completed sale must show as the same fee leaving the buyer and reaching the manager.
  let income = 0, unmatched = 0;
  for (const [id, o] of rows) {
    if (!settledRight(id, o, ledger)) unmatched++;
    else if (o.status === 'completed') income += o.fee;
  }
  const pool = [...ledger.values()].filter((x) => x.key.startsWith('trial:') && x.clubId !== s.userClub);
  const people = Object.values(s.people);
  const agreedAsk = rows.filter(([, o]) => o.asked && (o.status === 'completed' || o.status === 'agreed'));
  return {
    seed, reasons: rows.flatMap(([, o]) => (o.refused ? [o.refused] : [])), offers: rows.length, firm: rows.filter(([, o]) => o.firm).length, asked: rows.filter(([, o]) => o.asked).length,
    refused: rows.filter(([, o]) => o.refused).length,
    agreed: agreedAsk.length,
    completed: rows.filter(([, o]) => o.status === 'completed').length,
    failed: rows.filter(([, o]) => o.asked && o.status === 'withdrawn').length,
    outstanding: rows.filter(([, o]) => o.status === 'agreed').length,
    income, unmatched,
    poolSigned: pool.length, poolSpend: -pool.reduce((t, x) => t + x.amount, 0),
    computerCash: computers.reduce((t, c) => t + s.clubs[c].cash, 0),
    computerSeniors: people.filter((p) => p.squad === 'senior' && computers.includes(p.clubId!)).length,
    computerKeepers: people.filter((p) => p.squad === 'senior' && p.role === 'GK' && !p.temporary && computers.includes(p.clubId!)).length,
    // League minutes for computer clubs by players 21 or younger when the season began.
    youthMinutes: people.reduce((t, p) => t + p.seasons.filter((l) => l.season < SEASONS && computers.includes(l.clubId) && age(p, l.season * YEAR) <= 21).reduce((m, l) => m + l.minutes, 0), 0),
  };
}

test('counter-offers and development spending, old rules against new on the same seeds', () => {
  const seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
  const arms = { rules12: seeds.map((x) => career(12, x)), rules13: seeds.map((x) => career(13, x)) };
  const keys = Object.keys(arms.rules12[0]).filter((k) => k !== 'seed' && k !== 'reasons') as Exclude<keyof typeof arms.rules12[0], 'seed' | 'reasons'>[];
  const total = (rows: typeof arms.rules12) => Object.fromEntries(keys.map((k) => [k, rows.reduce((t, r) => t + r[k], 0)]));
  const paired = Object.fromEntries(keys.map((k) => {
    const d = seeds.map((_, i) => arms.rules13[i][k] - arms.rules12[i][k]);
    return [k, { mean: +(d.reduce((a, b) => a + b, 0) / SEEDS).toFixed(2), higher: d.filter((x) => x > 0).length, lower: d.filter((x) => x < 0).length }];
  }));
  mkdirSync('test-output', { recursive: true });
  const reasons = Object.fromEntries(Object.entries(arms).map(([name, rows]) => [name, rows.flatMap((r) => r.reasons)]));
  writeFileSync('test-output/offers.json', JSON.stringify({ reasons, totals: { rules12: total(arms.rules12), rules13: total(arms.rules13) }, paired, arms }, null, 2));
  for (const r of [...arms.rules12, ...arms.rules13]) {
    expect(r.unmatched).toBe(0);
    // Every offer was marked firm, countered or refused.
    expect(r.firm + r.asked + r.refused).toBe(r.offers);
  }
});
