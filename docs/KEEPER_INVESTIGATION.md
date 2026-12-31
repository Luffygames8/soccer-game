# Why computer clubs gather goalkeepers, and what it costs young players

**Measurement only.** Nothing in `src/` changed, and nothing here is approved. Built on the trial branch at `ac6880b`, rules 13. Asked for in issue #1, comment 8204503180.

- `tests/keeper-trace.longrun.ts`: seeds 1-8, 30 seasons, 56 club careers, every offer for the manager's players declined. It reads the state where the rollover makes its decisions. With `CHECK=1` it proves the career is byte for byte the same without it (run on seed 1, 6 seasons). `node scripts/keeper-trace.mjs` prints every figure below and more.
- `tests/late-world.longrun.ts`: seeds 1-4, 45 seasons, rules 12 against 13.

"Permanent" means senior and not temporary cover. No keeper in these runs came from emergency cover.

## Short answer

Clubs judge goalkeepers like any other player, though only one can play. Good spare keepers therefore keep passing. The crowd costs young outfield players a little, mostly from season 11 on. It does not explain the fall in youth minutes after the first seasons: that is the opening generation growing up.

## The first fourth keeper

53 of 56 clubs reached four at some point: 19 in seasons 1-5, 14 in 6-10, 11 in 11-15, 9 later. It happened at rollover in 32 and in a window in 21.

| Arrival that made four | Clubs |
|---|---|
| Academy keeper promoted at 19 on overall ability (two at once in 4) | 32 |
| Bought because the first keeper was ageing, out of contract or worth improving on | 16 |
| Bought as a prospect | 1 |
| Trialist signed in season | 4 |

| The four at that moment | 1st | 2nd | 3rd | 4th |
|---|---|---|---|---|
| Age | 27.9 | 27.8 | 24.2 | 22.1 |
| Ability | 73.5 | 68.6 | 63.5 | 56.2 |
| Already renewed at least once | 77% | 66% | 40% | 25% |
| League minutes last season | 1,061 | 158 | 36 | 3 |

By first origin, across all keepers at those clubs: opening seniors 84, opening academies 22, opening trialists 11, later intakes 75, later trialists 21. So the starting cohort begins the crowd and later intakes keep it going.

## Four causes, in order along the way

1. **Filling the squad adds a third keeper.** 80 of the 214 keepers who joined a club with two came this way. `coverSquad` tops a squad up to 22 by adding to the line that is thinnest against its minimum. Outfield lines are first filled one above their minimum, so a club with exactly two keepers always counts goalkeeper as thinnest.
2. **Promotion ignores position.** 227 of the 357 keepers who joined a club with three or more were its own 19-year-olds, judged against the squad's 18th player.
3. **Buying a new first keeper does not move the old one on.** 99 of those 357 were bought to replace or improve on the first keeper.
4. **Renewal ignores position.** Contracts running out were renewed for 99% of first and second keepers, 92% of third and 91% of fourth or lower.

## Clubs that clear it and clubs that do not

Cleared means three or fewer at some season start within five seasons.

| | Cleared (30) | Stayed crowded (22) |
|---|---|---|
| Ability of the 3rd / 4th keeper at the start | 62.8 / 54.9 | 66.1 / 61.1 |
| Keepers who left in five seasons, per club | 2.0 | 0.8 |
| - retired / released / sold | 23 / 21 / 16 | 12 / 3 / 3 |
| Keepers who arrived, per club | 1.9 | 1.4 |
| Empty senior places | 1.91 | 1.49 |
| Outfield U21 minutes a season | 1,753 | 1,460 |
| - the same worlds' other clubs, same seasons | 1,592 | 1,624 |
| Outfield academy players promoted at 19 | 29% | 25% |
| - reaching 900 league minutes in a season within five | 12% | 11% |
| - turned away by spare keepers (below) | 5% | 16% |

Clubs clear because their spares are weak enough to fall below the bar, not because they have too many. 27 of the 30 had four again later. One more club reached four too late to follow.

## Season by season

| Seasons | Keepers a club | Four or more | Empty places | Full squads | Outfield U21 minutes a club | of which opening cohort |
|---|---|---|---|---|---|---|
| 1-5 | 2.50 | 8% | 2.64 | 14% | 2,228 | 2,098 |
| 6-10 | 3.08 | 30% | 1.80 | 26% | 1,581 | 121 |
| 11-20 | 3.46 | 41% | 1.87 | 26% | 1,623 | 0 |
| 21-30 | 3.89 | 56% | 1.72 | 28% | 1,811 | 0 |

Second keepers play 66-97 minutes a season; third and lower, 0-7. In seasons 21-30 the average ages by place are 28.6, 26.8, 27.1 and 26.8. For scale, clubs also carry about six outfield seniors who play no minutes in a season.

## What it costs young players

- **Minutes:** in the same world and season, clubs with four or more keepers gave outfield players of 21 or under 102 fewer minutes than the rest. The eight seeds ran from -725 to +356, so this is not distinguishable from none.
- **Places:** of 4,821 outfield academy players judged at 19 with five seasons to follow, 296 (6%) were turned away with spare keepers in the way. Either the spares raised the bar above them, or they reached it but found no place at a club with a third keeper. Over all 30 seasons there were 410: 21 in seasons 1-5, 45 in 6-10, 148 in 11-20, 196 in 21-30.
- **Regulars:** 619 of the 4,821 (13%) reached 900 league minutes in a season within five. Players promoted from within three points of the bar did so 16% of the time. At that rate the 296 would have given about 47 more, 8% on top. That is an upper estimate: they would compete with the others for the same minutes.
- **Cohorts:** outfield graduates of the opening academies reached 900 minutes 17% of the time, those of later intakes 12%. From season 6 on it does not fall further as keepers pile up.

These are first-order counts. They do not replay the career without the spare keepers. The earlier trial of a role-and-succession rule (`docs/proposals/keeper-succession.patch`, older rules, seeds 21-28) did, and youth minutes there went *down* 7% while keepers fell to 2.7 a club. Clearing keepers alone should not be expected to raise youth minutes.

## Past season 30

Seeds 1-4, 45 seasons. The manager asks for more on every offer that allows it, else declines.

| Season 45, seeds 1 / 2 / 3 / 4 | Rules 12 | Rules 13 |
|---|---|---|
| Counted sales | 0 / 1 / 1 / 0 | 18 / 30 / 15 / 23 |
| Manager's cash, £m | -0.7 / 2.0 / -3.7 / 0.9 | 31.4 / 75.6 / 31.1 / 61.0 |
| First season in debt | 44 / - / 34 / - | none |
| Save size, MB | 6.17 / 6.16 / 6.13 / 6.14 | 6.11 / 6.14 / 6.14 / 6.13 |
| Keepers per computer club | 3.57 / 4.86 / 3.71 / 3.86 | 3.43 / 4.71 / 3.57 / 3.86 |

- **Debt:** no computer club was in debt at any season end. The lowest cash was £20,000. The manager who effectively cannot sell runs down from about £16m at season 10 to under £1m by season 45 in three of four worlds and £2m in the other, going into debt in two; the one whose counters are accepted ends with £31m or more. Selling is the obvious difference between the arms, but the fee limit was not tested apart from it.
- **Save size** grows steadily, about 0.12 MB a season, from 1.9 MB at season 10 to 6.1 MB at 45. It does not level off, because about 47 people a season are added and none are dropped.
- **History:** at every season end in all eight careers, every past season, award, induction and retired player's record was exactly as first written, no milestone or top scorer pointed at a missing person, the books balanced, and the save reopened unchanged.
- Keepers do not keep climbing: from season 30 to 45 they fell in some worlds and rose in others.

## For the reviewer to decide

1. Is the crowd worth fixing for believability, given the small cost to young players?
2. If so, the narrowest place to start looks like cause 1, an arithmetic side effect and not a choice anyone made. Causes 2 and 4 are where a role-and-succession rule would act. Each should be tried alone, on paired seeds.
3. The save grows without limit. Is 6 MB at season 45 acceptable on a phone?

Not independently audited. The other long runs were not repeated, since `src/` is unchanged.
