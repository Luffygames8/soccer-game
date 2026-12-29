# Proposed next milestone: rival recruitment

**Status: approved and built** (rules 11; see `STATUS.md`). Kept as the record of what was proposed. Next proposal: `SCOUTING_EXPANSION_PROPOSAL.md`.

## Why this one
`07` §4 describes an AI recruitment cycle that is only partly built. Today a computer club fills one weakest role per window, ignores its own recruitment policy, and judges every player as true ability ±3 however little they have played (`src/sim/market.ts`). Better rivals give the manager's scouting and academy decisions real competition.

## What the player would see
- Clubs that plan around gaps, ageing players and expiring contracts, and sometimes walk away.
- Public interest in a player or role with a short reason, with no extra taps and no new pauses.
- Rivals going after the same prospects.

No ratings, estimates or potential are shown.

## Alternatives
| Option | Size | Why not first |
|---|---|---|
| Scouting depth (specialisms, evidenced personality, comparisons) | Small to medium | Likely to feel thin while rivals are simple |
| Loans | Large | Highest save risk: one `clubId` now means employer, registration, wage payer and training club |

Suggested order: rival recruitment, scouting depth, loans.

## Checkpoints
| # | Work | Who |
|---|---|---|
| 0 | Move the computer-club market code to `src/sim/recruit.ts` with identical results; add four empty interest sections to the screens | Lead |
| 1 | Data shape, rules 11, schema 16, save checks, interest fixture | Lead (football-architect reviews first) |
| 2 | Needs, shortlists and evidence-based estimates | Parallel |
| 3 | Deals follow the plans; policy weights; walking away | simulation-developer |
| 4 | Contested targets | Sequential: touches the manager's bid |
| 5 | Multi-season balance, browser checks, audit | testing-specialist, code-auditor |

## Parallel assignments after checkpoint 1
| Specialist | Owns, and nobody else edits |
|---|---|
| simulation-developer | `src/sim/recruit.ts`, later `src/sim/planning.ts` |
| mobile-ui-developer | new `src/ui/Interest.tsx` |
| testing-specialist | new `tests/recruit-*.test.ts` and `.longrun.ts` |
| Lead only | `types.ts`, `rules.ts`, `save.ts`, `season.ts`, `market.ts`, `commands.ts`, `view.ts`, shared screens, parity fixtures |

Interest record for the screens to start from: club, day, a player or a role, and a reason code (short of the role, contract ending, replacing a departure).

## Ways to go faster
- Checkpoint 0 removes the two main file conflicts before anyone starts.
- The long runs are the slowest check. Run them once per checkpoint while the next one is being written, on a copy of the tree so results are not mixed.
- Cache one played season per test file and clone it, after profiling shows it helps.

## Invariants and risks
- Hidden ceiling, traits and curves are never read by recruitment. Interest and its order must not follow true ability.
- New draws use new random keys. A new career does not create recruitment records, so the never-re-recorded legacy hashes still hold.
- Every new route keeps the return restriction, squad limits, funding rules and `move()` as the only transfer writer.
- Watch talent and cash concentration, wage inflation, youth minutes and save size (completed bids are kept for good).

## Decisions needed before building
1. Contested bids: rivals act only in their own window timing (recommended, smallest), or bids wait a few days. Waiting needs a funding hold.
2. What counts as evidence for a computer club's estimate (recommended: senior minutes and public facts).
3. Whether the two-league test world may be restarted when the save schema changes.
