# Long-term debt: balance investigation

**Findings only. No gameplay, price or rule has been changed.** Measured on rules 11 (`src/` as at `3bdeb19`) by `tests/debt.longrun.ts`, seeds 31 and 32, 100 seasons each. The manager is a passive one: every offer for a player is declined and everything else is left to the staff. Every penny of each season's change in cash, at all eight clubs, is accounted for in the run.

## Short answer

The club sinks because its staff renew contracts up to the wage cap (£95k a week), while its dependable income pays for about £75–80k. Computer clubs work under the same income and the same cap but have a brake: when cash falls below their reserve they rebuild to a wage bill they can carry (`stretched` in `src/sim/planning.ts`, then `rebuildSquad`). That brake leaves out the manager's club, even when the manager has handed contracts to the staff. Nothing else in the game notices the debt except the transfer allowance, which goes to zero.

It is not a trap. Taking offers clears it in one to eight seasons. Cutting wages alone clears a new debt at once and a deep one slowly.

## Onset

| | Seed 31 | Seed 32 |
|---|---|---|
| Most cash | £17.4m, season 12 | £19.6m, season 17 |
| First season that loses money | 13 | 18 |
| Transfer allowance reaches zero | 35 | 53 |
| First season ending in debt | 36 | 54 |
| Seasons ending in debt, of 100 | 65 | 47 |
| Deepest, at a season's end | −£23.5m, season 73 | −£8.1m, season 97 |
| After 100 seasons | −£19.7m | −£8.1m |

The decline starts more than twenty seasons before the debt. The club is usually good meanwhile: its average finish is about third in seed 31 and fourth in seed 32.

## Cash flows

£m a season, averaged over ten seasons. Payments to staff, academy and venue are fixed at −0.94, the league's distribution at +3.12.

Seed 31 / seed 32.

| Seasons | Wages | Gates | Sponsor | Prizes | Net | Weekly wage bill | Other clubs' wages |
|---|---|---|---|---|---|---|---|
| 1–10 | −3.02 / −2.78 | 0.60 / 0.60 | 1.01 / 1.01 | 0.22 / 0.05 | 0.99 / 1.06 | £58k / £54k | −3.23 / −3.27 |
| 11–20 | −4.68 / −3.86 | 0.62 / 0.60 | 1.02 / 1.01 | 0.25 / 0.20 | −0.63 / 0.12 | £90k / £74k | −3.95 / −3.89 |
| 21–30 | −4.75 / −4.67 | 0.64 / 0.62 | 1.04 / 1.02 | 0.23 / 0.22 | −0.67 / −0.65 | £91k / £90k | −3.89 / −3.88 |
| 31–40 | −4.91 / −4.47 | 0.65 / 0.64 | 1.05 / 1.04 | 0.28 / 0.23 | −0.77 / −0.42 | £94k / £86k | −3.86 / −4.01 |
| 41–50 | −4.82 / −4.75 | 0.67 / 0.66 | 1.06 / 1.05 | 0.26 / 0.26 | −0.65 / −0.62 | £93k / £91k | −4.17 / −3.98 |
| 51–60 | −4.82 / −4.45 | 0.68 / 0.68 | 1.07 / 1.06 | 0.27 / 0.16 | −0.62 / −0.39 | £93k / £86k | −3.96 / −4.27 |
| 61–70 | −4.70 / −4.27 | 0.69 / 0.69 | 1.07 / 1.07 | 0.23 / 0.21 | −0.52 / −0.12 | £90k / £82k | −4.09 / −4.11 |
| 71–80 | −3.86 / −4.11 | 0.71 / 0.70 | 1.08 / 1.08 | 0.13 / 0.20 | 0.24 / 0.05 | £74k / £79k | −4.09 / −4.00 |
| 81–90 | −4.52 / −4.47 | 0.71 / 0.71 | 1.09 / 1.09 | 0.16 / 0.21 | −0.38 / −0.29 | £87k / £86k | −4.00 / −4.01 |
| 91–100 | −3.88 / −4.48 | 0.72 / 0.71 | 1.09 / 1.09 | 0.15 / 0.21 | 0.27 / −0.28 | £75k / £86k | −4.17 / −4.19 |

- **Wages are the whole story.** They rise from about £55k to £90k a week by the second decade (seed 31) or the third (seed 32), and mostly stay in the 80s and 90s. Everything else moves by a few hundred thousand.
- **Success does not pay for itself.** First place earns £350,000 and each place below it £50,000 less. Gate money grows by about £0.1m in a century. Ten thousand pounds a week more in wages costs £520,000 a season.
- **No fees come in,** because every offer is declined. Spending on transfers is close to nothing.
- **Other clubs** average about £4m a season in wages, a tenth to a fifth less than this club at its dearest, and roughly break even. None was in debt in the earlier 100-season soak.

What the wage bill can be before the club loses money: £62k a week from league and sponsor money alone, after fixed costs; about £75k with the usual gates; up to £82k with a title every year.

## Ways out that already exist

Each was followed for ten seasons from the end of the first season in debt, and from the deepest point. "Cut wages" releases the best-paid players the rules allow, once a season, until the bill is £62k a week.

Cash after ten seasons, average finish, and seasons until out of debt.

| | From | Carry on | Take every offer | Cut wages | Both |
|---|---|---|---|---|---|
| Seed 31, season 36 | −£0.2m | −£7.4m, 3.3 | £26.4m, 2.2, clear in 1 | £9.3m, 5.4, clear in 1 | £18.4m, 6.6, clear in 1 |
| Seed 31, season 73 | −£23.5m | −£18.6m, 5.0 | £7.3m, 5.0, clear in 8 | −£12.2m, 6.0, not clear | £3.4m, 5.6, clear in 9 |
| Seed 32, season 54 | −£0.4m | −£1.4m, 4.6 | £18.5m, 4.7, clear in 1 | £9.7m, 4.6, clear in 1 | £23.1m, 5.9, clear in 1 |
| Seed 32, season 97 | −£8.1m | −£8.1m, 2.0 (3 seasons) | £14.8m, 4.1, clear in 2 | £2.9m, 4.6, clear in 8 | £27.9m, 4.1, clear in 3 |

- **Taking offers** is the quickest and costs nothing in league position here. About one player a season is sold.
- **Cutting wages** always turns the club round, by about £1m a season. It cost one to two places in seed 31 and none that shows in seed 32. Releases are free, so it works from the first season, but from £23m down it takes far longer than ten.
- **From the first day,** a manager who takes every offer never goes into debt and has £69m (seed 31) and £91m (seed 32) after 55 seasons, with league finishes about half a place lower. That is the opposite worry: money stops mattering.

## Is the missing brake the cause?

Tried in a throwaway copy that is not on any branch: the brake was made to cover the manager's club while staff hold the contracts, and the same two careers were played for 70 seasons.

| | Seed 31 | Seed 32 |
|---|---|---|
| Lowest cash at a season's end | £0.3m (was −£21.2m) | £0.1m (was −£3.0m) |
| Cash after 70 seasons | £0.7m | £1.0m |
| Average finish, seasons 36–70 | 3.4 (was 3.0) | 3.7 (was 3.9) |

So yes, in both careers. The club still slides from riches to a small balance, and then holds there. This is evidence for question 1 below, not a proposed patch: it has had no save-compatibility or parity work.

## For the reviewer to decide

1. **Should staff who hold the contracts obey the same brake as computer clubs?** The smallest change, and it touches only managers who delegate. It would need a new rules version, taking effect at a rollover.
2. **Should the manager be told earlier?** The club loses money for over twenty seasons before the first debt. A note when the wage bill passes what dependable income carries would leave the choice with the manager.
3. **Should debt have a consequence?** At present a club can owe £23m and still renew its players up to the wage cap.
4. **Is about £1.2m a season from sales too generous over decades?** Not looked into beyond the two careers above.

Recommended: 1 and 2 together, measured on more seeds first. 3 only if debt still lasts after them.

## Limits

Two seeds, one passive style, and ways out followed for ten seasons. Rules 12 on the trial branch adds staff scouting fees, off by default, and has not been measured here. The last weeks of each season are rebuilt from fixed income, with wages as the remainder, because the rollover clears the ledger; the totals are checked against each club's cash.

Repeat with `npx vitest run --config vitest.longrun.config.ts tests/debt.longrun.ts` (about 15 minutes; `SEEDS`, `YEARS` and `AFTER` shorten it).
