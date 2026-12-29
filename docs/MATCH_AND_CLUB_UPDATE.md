# Matches, tactics, clubs and history

**Awaiting review.** Branch `claude/project-thread-hsh0dq`, cut from `4912c43`, with `3bdeb19` merged in. Rules version 11 and save schema 16 are unchanged. A career that uses neither new choice plays out byte for byte as before (`tests/parity.test.ts`, both legacy lanes, nothing re-recorded).

## What was built

| For the player | Code | Effect on the game |
|---|---|---|
| Match report: why it finished this way, each goal with the kind of chance and what it meant, half by half, your changes | `sim/explain.ts`, `ui/MatchReport.tsx` | none, read from the stored match |
| Match preview: the opponent's shape, form, scorers, injured regulars and recent meetings | `sim/preview.ts`, `ui/Preview.tsx` | none, public record only |
| League history: honours, champions, records, legends, notable runs, and a page for each club with its closest rival | `sim/world.ts`, `ui/World.tsx` | none, read from what a career already keeps |
| Dressing room: each player's mood in words with the reason, and who would refuse a new contract today | `sim/dressing.ts`, `ui/DressingRoom.tsx` | none, from trust, frustration and minutes |
| Finances: forecast to season's end, weekly balance, wages by line, contracts ending | `sim/outlook.ts`, `ui/Finances.tsx` | none, nothing is reserved |
| **Choose your captain**, once a season, before seven rounds are played | command `captain` | uses the captain rules that already exist (award ballot, legacy leadership). The old captain gets the +10 frustration a benched captain already gets |
| **Orders for the last half hour**: another approach when behind or ahead at 60', checked again at 75' | command `plan`, `match.ts` `approachAt` | uses the existing Attack and Defend figures. About +0.2 points a season at best (below) |

Privacy: rivals' ability, traits and match marks are not read or shown on the new screens. Tests change rivals' skills and ceilings, and everyone's traits, and require the same preview and moods. Moods do use a player's stated wish, which their own page already shows. The preview is the first screen to name rivals' injured regulars.

**For whoever merges.** `Club.plan` is one new optional saved field, on the manager's club only. It is checked on load. The schema number was not raised, because the scouting branch uses schema 17; the merged build should carry the higher number so an older build does not open a career with a plan and ignore it.

## Goalkeeper build-up (asked for on issue #1)

Computer clubs, seeds 21-28, 25 seasons, leaving out emergency signings, temporary cover and academy keepers (`tests/keepers.longrun.ts`):

| | Now | Trial fix |
|---|---|---|
| Senior keepers per club, year 5 / 15 / 25 | 3.05 / 3.68 / 4.04 | 2.48 / 2.55 / 2.68 |
| Club-seasons with four or more | 41.6% | 6.6% |
| Most at one club | 8 | 7 |
| Third keeper or lower: player-seasons | 2099 | 804 |
| Their minutes a season / share of wages | 4 / 4.0% | 8 / 1.3% |

**Cause.** At rollover, graduates are promoted and contracts renewed on overall ability against the squad's 18th player. Position is not considered. Only one keeper plays and the match engine never changes him, so good spare keepers pass that test every year: 85% of third keepers were still there a year later. Each academy also guarantees a keeper in its intake, which keeps the supply coming. Promotion was the largest route in (293 of 496 arrivals).

**Trial fix, not applied** (`docs/proposals/keeper-succession.patch`). By role and succession, not a cap: a keeper with two better ones ahead is not promoted or renewed, unless one of those two is 33 or older, or he is 23 or younger and within 5 of the second. The manager's own hand-run contracts are untouched; staff-run ones follow it.

Side effects on the same seeds (`tests/measure.longrun.ts`), now to trial: emergencies 4 to 0, shortages 0 to 0, debt 0 to 0, squads under 18 0 to 0, median cash £10.6m to £10.3m, median senior ability 68.4 to 68.5, goals a match 2.60 to 2.60, minutes for under-20s per club-season 331 to 308 (-7%). Player awards to keepers 39 to 26 of 200, which one run cannot separate from chance.

A trial that also stopped clubs shopping for a keeper when they had three gave the same totals (2.71 at year 25) with fewer keeper transfers (43 against 98 purchases). It is not needed.

## Proposals: balance changes to decide, none made

**1. Defend is never the right choice.** Real squads, seeds 41-46, two seasons each, 300 replays a fixture, rivals balanced (`tests/tactics.longrun.ts`). Points per 14-match season, ±0.08:

| | Strongest club | Middle club | Weakest club |
|---|---|---|---|
| Balanced | 25.75 | 19.20 | 14.20 |
| Attack | 26.48 | 19.66 | 14.24 |
| Defend | 24.99 | 18.91 | 13.93 |
| Balanced, attack when behind, defend when ahead | 26.01 | 19.39 | 14.37 |
| Attack, defend when ahead | 26.60 | 19.96 | 14.52 |

Attack adds 0.12 to your rate and 0.10 to theirs, so it is a small net gain at every strength. Raising the exposure to 0.14, mirrored for Defend, would give a real choice. Worked out from the rate formula, points a season against Balanced:

| Strength gap | -8 | -4 | 0 | +4 | +8 |
|---|---|---|---|---|---|
| Attack now / proposed | -0.20 / -0.69 | +0.05 / -0.49 | +0.39 / -0.14 | +0.70 / +0.24 | +0.90 / +0.54 |
| Defend now / proposed | +0.20 / +0.65 | -0.05 / +0.43 | -0.36 / +0.09 | -0.67 / -0.27 | -0.88 / -0.56 |

It needs a new rules version and a full simulated check before use.

**2. Rivals never change approach.** Every computer club plays Balanced for its whole career: nothing in the code sets it. After proposal 1, a rival could pick by policy and strength gap, and use the same last-half-hour orders. This matters most for making matches feel different from each other.

**3. A season-by-season money record.** The books are folded into one balance each rollover, so a player cannot see how the club's finances changed over the years. One short row a season per club would allow it. It needs a save field.

**4. Head-to-head records.** Results are kept for two seasons, so a rivalry can only be told from league finishes. A won-drawn-lost tally per pair of clubs would be 28 small rows for the whole league. It needs a save field.

**5. Friendships and mentoring** are in the vision but would change development, so they are a design decision, not a gap to fill here.

## Independent audit

A separate Opus agent (self-reported `claude-opus-5-6`, run as a general-purpose agent with the code-auditor brief) read `0ab39fa`. No critical finding. Fixed, each with a test: substitutions paired wrongly when two players in one position left together (high); fees due next season taken from this season's forecast (medium); a broken promise of a start shown as frustration with results (medium); and four low ones (an open talk shown as "No complaints", tied title runs, filling the armband after the last match, one overstated verdict). Rules 10 and earlier careers now use the renewal button's own test. 

**Second audit**, of those fixes at `7e90827` (same arrangement, a fresh agent). Nothing critical or high. Six of the seven hold; the broken-promise reason was only partly fixed. Corrected since:

- **Promises:** the reason went by the day a promise was made, so a start promised later and kept could hide a promise of minutes broken after it. It now goes by when each was settled. A break within the last four matches explains any trouble; an older one explains only trust not yet won back, so it is no longer blamed for later defeats.
- **Forecast wages (medium):** the forecast took the fee for an agreed signing but not the wages, so real cash could end £16k to £106k below the cautious figure. Wages now count from the day a deal settles, in both directions.
- **Agreed sales:** a sale can still fall through, so the cautious figure no longer counts on one.
- **Double tap:** a second tap on the Dressing room link opened a player's page. The new screen ignores taps for its first half second.

The new unit tests and the browser check were each seen to fail without their fix. These corrections have not been audited in turn. When a promise from a talk ran over matches the player missed injured, the screen can treat it as older than it is, because the save does not record the day it was settled.

## Checks on the final code

- Unit tests: 547 passed, 1 skipped, run with a 60-second limit. At the default 5 seconds, `projects.test.ts` "cannot be bought again after rollovers" timed out once on the untouched baseline, on a slow container.
- `npm run e2e`, `npm run e2e:two-league`, `scripts/e2e-insight.mjs` and `tools/review/phone.mjs` (Chromium). `e2e` first failed here: the match orders pushed the lineup too far down the Squad screen, so they now sit below the bench. It then timed out once while two long simulations shared the machine, and passed when run alone.
- Late careers (`tests/parity-late.longrun.ts`): all 24 hashes from this branch (seeds 1-3, one and two leagues, years 1, 3, 10 and 25) equal those from `4912c43` and the snapshot recorded in `3bdeb19`. This branch was cut one commit before that snapshot; `3bdeb19` is now merged in.

## After the review of `143aa86`

This branch now continues from the trial combination `143aa86` (schema 17, rules 12), because both items need the scouting work. No balance, save or rules change.

**Rivals' match marks moved the public range (confirmed, fixed).** With the report held at 62-72 and only a well-sampled rival's marks changed from 6 to 7, the range moved from 62-74 to 65-77 in our reproduction, and the price with it. `publicView` now reads no marks. Computer clubs' own judgement still does, and is unchanged. `tests/public-view.test.ts` holds the range, price and verdict still while that player's marks, everyone's marks and all hidden figures change, checks that the clubs' judgement does move, and fails on the old code.

The card says what the public side rests on: appearances and minutes as plain totals, with recent minutes counting more, age, and the club's last finish. It always says match marks are left out, and calls the range wide when the weighted minutes are few, so an old full season no longer reads as plenty. Position is not claimed, since only the marks were read by position.

Leaving the marks out costs little. Rivals with senior minutes, seeds 21-28, five seasons each; share whose true ability lies in the range:

| Weighted minutes | Players | With marks | Without |
|---|---|---|---|
| Under 200 | 791 | 96% | 96% |
| 200-600 | 1,499 | 92% | 92% |
| 600-1,200 | 1,059 | 86% | 84% |
| 1,200 and over | 1,586 | 76% | 74% |

So the width was left alone. It is narrow for regulars either way; widening it by 1.5 would give 86% there. The reviewer chose to keep the widths.

**Staff scouting cost (added).** With scouting delegated, Finances shows a separate guess: net fees of the last 12 weeks, carried over the weeks left. It needs eight weeks of the season and three paid trips, and otherwise says it is too early. It is in no commitment, reserve, forecast or ledger figure. A refunded trip counts for nothing, a free return visit adds nothing, and each season starts afresh. The ledger does not record who sent a scout, so trips the manager paid for in those weeks count too, and the screen says so.

It tends to run high, because staff run out of names. The reviewer chose to keep it unscaled, with that note, and to call the result "Cash if that pace continues". Same seeds, 40 career-seasons:

| Asked | Mean guess | Mean spent after | Guess at or above the spend |
|---|---|---|---|
| After 6 matches | £27k | £17k | 65% |
| After 10 matches | £15k | £6.5k | 90% |

## Limits

- Forecasts assume current wages, the season's average gate and the present league position. They are not a promise.
- "Why it finished this way" describes the chances and the goalkeeping. The engine also logs duels, but they do not affect goals, so the report does not claim they did.
- When two players in the same position go off together, the stored match does not say who replaced whom, so the report names them as a pair.
- Forecast fees and wages count only deals that settle this season.
- Phone checks are emulation (`scripts/e2e-insight.mjs`, 375 and 430 wide, a new career and a ten-season one).
