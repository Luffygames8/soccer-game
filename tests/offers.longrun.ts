// Paired measurement for the counter-offer and fee-limit trial: the same seeds with the rules held at 12 and at 13.
// The manager asks for more on every offer that allows it, and otherwise declines.
import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, dispatch, must, settle } from './helpers';
import { ASK } from '../src/sim/rules';
import type { Bid, GameState } from '../src/sim/types';

const SEEDS = 40, SEASONS = 3;
/** What the screen asks for under each set of rules. */
const ask = (rules: number, b: Bid) => (rules >= 13 ? Math.ceil((b.fee * ASK) / 10_000) * 10_000 : Math.round((b.fee * 1.15) / 100_000) * 100_000);

function arm(rules: number) {
  const t = { offers: 0, firm: 0, asked: 0, agreed: 0, income: 0, poolSigned: 0, poolSpend: 0, stretchedPool: 0, cash: 0, squads: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    let s: GameState = { ...createCareer(seed), rules };
    const seen = new Set<string>();
    while (s.season < SEASONS) {
      for (const b of s.bids.filter((x) => x.seller === s.userClub && x.status === 'open' && !seen.has(`${s.season}:${x.id}`))) {
        seen.add(`${s.season}:${b.id}`);
        t.offers++;
        if (b.firm) { t.firm++; continue; }
        const fee = ask(rules, b);
        const out = dispatch(s, { type: 'answerBid', bidId: b.id, answer: 'counter', counter: fee > b.fee ? fee : b.fee + 1000 });
        if (out.error) continue;
        s = out.state; t.asked++;
        const now = s.bids.find((x) => x.id === b.id)!;
        if (now.status === 'completed' || now.status === 'agreed') { t.agreed++; t.income += now.fee; }
      }
      const season = s.season, at = s.txns.length;
      s = must(settle(s), s.fixtures.some((f) => f.season === s.season && !f.result && (f.home === s.userClub || f.away === s.userClub)) ? { type: 'play' } : { type: 'endSeason', letContractsLapse: true });
      // The ledger is compacted at rollover, so count what each step added before that.
      const added = s.season === season ? s.txns.slice(at) : s.txns;
      for (const x of added.filter((x) => x.key.startsWith('trial:') && x.clubId !== s.userClub && (s.season === season || x.day === s.day))) {
        t.poolSigned++; t.poolSpend -= x.amount;
        if (s.clubs[x.clubId].cash < 0) t.stretchedPool++;
      }
      s = { ...s, rules };
    }
    for (const c of s.fixtureClubs.filter((c) => c !== s.userClub)) { t.cash += s.clubs[c].cash; t.squads += Object.values(s.people).filter((p) => p.clubId === c && p.squad === 'senior').length; }
  }
  const computers = SEEDS * 7;
  return { rules, ...t, meanComputerCash: Math.round(t.cash / computers), meanSeniors: +(t.squads / computers).toFixed(2) };
}

test('counter-offers and development spending, old rules against new on the same seeds', () => {
  const out = [arm(12), arm(13)];
  mkdirSync('test-output', { recursive: true });
  writeFileSync('test-output/offers.json', JSON.stringify(out, null, 2));
});
