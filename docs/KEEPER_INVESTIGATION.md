# Why computer clubs gather goalkeepers, and what it costs young players

**Measurement only.** Nothing in `src/` changed, and nothing here is approved. Built on the trial branch at `ac6880b`, rules 13. Asked for in issue #1, comment 8204503180. The count of players turned away was corrected after comment 8241642465, and the two trials at the end were asked for in 8241646814 and 8245109956.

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
- **Places:** of 4,821 outfield academy players judged at 19 with five seasons to follow, 296 (6%) were turned away by spare keepers: refused, and accepted when the same decision was put again to a copy of the world without the club's third and lower keepers, their places and their wages. Over all 30 seasons there were 409: 21 in seasons 1-5, 45 in 6-10, 148 in 11-20, 195 in 21-30.

  | Refused for | Five seasons to follow | All 30 seasons |
  |---|---|---|
  | Below the bar the spares raised | 180 | 263 |
  | No place | 82 | 100 |
  | Both of those | 28 | 33 |
  | Wage cap, alone or with another | 6 | 13 |
  | Money held for agreed deals | 0 | 0 |
  | **Total** | **296** | **409** |

  Each is judged on his own. If those turned away before him at that club that summer had come in first, 286 and 398 would still have been taken.
- **Correction:** the first version counted anyone refused above the bar at a club with a third keeper, without asking whether he would have been refused anyway. That test was wrong, and the reviewer showed it. In these careers it had miscounted one player, refused at the wage cap either way (410, now 409). `tests/keeper-eligibility.test.ts` holds the controls, and the trace checks its reading of the rule against the game's decision for every player judged.
- **Regulars:** 619 of the 4,821 (13%) reached 900 league minutes in a season within five. Players promoted from within three points of the bar did so 16% of the time. If the 296 did as well, that would be about 47 more. This is a scenario, not a bound: they might do better or worse than that group, and they would compete with others for the same minutes.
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

## Trial 1: fill outfield places first

Cause 1 alone, in a test harness. `vitest.keeper-trial.config.ts` changes one line of `coverSquad` in memory: once a computer club has two fit permanent keepers, places up to 22 go to its thinnest outfield line. `src/` is unchanged, no other config loads it, and the manager's own club keeps the game's rule. Cover for a short line, upgrades, promotion and renewal are untouched. Seeds 1-8, 30 seasons, rules 13. Run it with `TRIAL=outfield`; `node scripts/keeper-trial.mjs outfield` prints every measure, seed by seed.

"Give or take" is a 95% interval over the eight paired differences. About 50 measures were compared, so one or two could pass that line by luck.

| Per career, seven computer clubs | Game | Trial | Difference | Give or take |
|---|---|---|---|---|
| Keepers signed or promoted to fill a squad that had two | 8.4 | 0 | -8.4 | 1.7 |
| Keepers a club, seasons 1-5 / 21-30 | 2.50 / 3.89 | 2.24 / 3.68 | -0.26 / -0.20 | 0.09 / 0.16 |
| Clubs with four or more, seasons 1-5 | 7.9% | 2.1% | -5.7 points | 4.0 |
| - seasons 21-30 | 56.3% | 50.7% | -5.5 points | 8.8 |
| Clubs that ever had four, of 7 | 6.63 | 6.63 | 0 | 0.63 |
| Seasons before first having four, all 56 clubs, capped at 30 | 9.8 | 13.6 | +3.8 | 2.5 |
| - conditional: only clubs that got there, not the same clubs in each arm | 8.7 | 12.6 | +3.9 | 1.9 |
| Times a club climbed to four or more | 15.5 | 11.3 | -4.3 | 2.0 |
| Clubs that did so more than once | 4.9 | 3.5 | -1.4 | 0.4 |
| Keepers bought from other clubs | 18.6 | 11.9 | -6.8 | 3.5 |
| Later cohorts' outfield U21 minutes a club, seasons 6 on | 1,666 | 1,690 | +24 | 75 |
| Graduates reaching 900 league minutes within five seasons | 77.4 | 83.3 | +5.9 | 6.4 |
| Academy players turned away by spare keepers | 37.0 | 37.0 | 0 | 12.3 |
| Sales between clubs | 217 | 223 | +6 | 28 |
| Fees between clubs, £m | 333 | 350 | +17 | 41 |
| Names worth a place the manager could scout, a season | 2.69 | 2.70 | +0.01 | 0.14 |

- **Timing, corrected (8245106950).** The first version averaged only the clubs that reached four, so one that never did vanished from its arm. Every matched club now counts, with 30 for never. Of the 56, 33 were later in the trial, 12 the same and 11 sooner; 3 never had four in each arm, one of them in both.
- **Cover held.** No computer club started a season short of a legal squad in either arm, and none needed an emergency keeper. Seasons begun with fewer than 22 players: 1.4 against 1.3.
- **Money held.** Every club's cash matched its ledger at every season end in both arms. No club was in debt at a season end. The lowest cash, club cash, wages and save size did not differ beyond the interval.
- **It delays the crowd and does not stop it.** Just as many clubs reach four in the end, because promotion and renewal still ignore position: 39 keepers a career are promoted at 19 in the game, 41 in the trial.
- **No youth gain is shown.** Minutes did not move. Regulars rose in six of eight worlds, but not beyond the interval.

## Trial 2: promote a third keeper only if he has a route to minutes

Cause 2 alone, against the unchanged game: squad filling and renewal are as in the game. Run with `TRIAL=promotion`.

**The rule** (`tests/keeper-route.ts`) is asked only of a computer club's 19-year-old keeper who passes every test the game sets and has two better, fit, permanent keepers ahead who are staying. He is promoted unless a better keeper is in his way. One is in his way when he is under 32 and more than 6 points better, or more than 8 if his contract ends next summer. A prospect rated 69 or more, the best twentieth at that age, is always promoted. A club without two fit permanent keepers ahead of him is judged as in the game. No hidden ceiling is read.

The numbers were fixed on seeds 11-18 and committed before seeds 1-8 were run. There, 164 third or lower keepers were promoted, and 12 reached 900 league minutes in a season for that club within five. Six points is about their usual growth over five seasons and eight about the best tenth's.

**A reading to check:** the reviewer asked for no automatic rejection or release. No one is refused for being third, and nobody already in a squad is released. But one refused here leaves as every graduate who is not promoted does in the game, as a free agent.

| Per career, seven computer clubs | Game | Trial | Difference | Give or take |
|---|---|---|---|---|
| Keepers a club, seasons 6-10 | 3.08 | 2.81 | -0.26 | 0.19 |
| - seasons 21-30 | 3.89 | 2.86 | -1.03 | 0.42 |
| Clubs with four or more, seasons 21-30 | 56.3% | 23.0% | -33.2 points | 12.8 |
| Clubs that ever had four, of 7 | 6.63 | 5.13 | -1.50 | 1.00 |
| Seasons before first having four, all 56 clubs, capped at 30 | 9.8 | 15.2 | +5.4 | 3.0 |
| Times a club climbed to four or more | 15.5 | 8.1 | -7.4 | 2.5 |
| Third or later keepers promoted at 19 | 20.4 | 5.5 | -14.9 | 5.0 |
| Keepers signed or promoted to fill a squad that had two | 8.4 | 10.9 | +2.5 | 1.6 |
| Later cohorts' outfield U21 minutes a club, seasons 6 on | 1,666 | 1,725 | +60 | 37 |
| Outfield graduates promoted | 164.6 | 176.5 | +11.9 | 11.2 |
| - reaching 900 league minutes within five seasons | 77.4 | 82.4 | +5.0 | 5.1 |
| Outfield players turned away by spare keepers | 37.0 | 21.6 | -15.4 | 5.4 |
| Keepers judged at 19 who reached 900 | 9.5 | 9.4 | -0.1 | 2.1 |
| Sales between clubs | 217 | 227 | +11 | 14 |
| Mean club cash, £m | 13.2 | 13.8 | +0.6 | 0.5 |
| Names worth a place the manager could scout, a season | 2.69 | 2.58 | -0.11 | 0.10 |
| Free-agent keepers of 21 or under, a season | 9.5 | 10.4 | +0.9 | 0.2 |

- **It works on the crowd.** Of the 56 matched clubs, 24 first had four later, 29 at the same point and 3 sooner. Clubs that never had four rose from 3 to 15.
- **Outfield youth gained a little.** Minutes rose in all eight worlds, by about 4%. The rise in regulars does not clear its interval.
- **The refused keepers' careers end there.** With five seasons to follow, 100 were refused for want of a route. 99 were never signed by any club and none played a league minute. They stay open to the manager as free agents: 99 of the 100 were still unsigned at the next season start. In the game 121 like them were promoted, 9 reached 900 minutes somewhere (6 at that club), and they averaged 183 minutes over five seasons. Others took those places: as many young keepers became regulars overall.
- **They also grow less.** Five seasons on they averaged 62.0, against 65.2 for those promoted in the game (58.5 and 59.7 when judged). Of those promoted in the game, 25 of 121 were rated 70 or more by then; of those refused, 5 of 100.
- **Never-crowded clubs:** 3 of the 56 never had four in the game, and none did in the trial. From season 6 their keepers went from 2.47 to 2.41 a club and later cohorts' minutes from 1,581 to 1,882. Three clubs are too few to read anything into.
- **Cover held.** No club started a season short of a legal squad and none needed an emergency keeper, in either arm.
- **Money held.** Every club's cash matched its ledger at every season end in both arms, with no debt. Mean cash was slightly higher and wages about 1% lower.
- **Scouting:** the fall in names worth a place is 4% and only just beyond its interval. With about 60 measures compared, a few this size are expected by luck.
- **Cause 1 pushes back.** With fewer keepers promoted, clubs fill more squads with a third keeper.

**The harness:** a first re-run of trial 1 silently reused trial 2's cached code, because Vitest keeps transformed files and does not notice `TRIAL` changing. The files' names gave it away. The cache is now off for this config, and the trace fails if the change loaded is not the one asked for. All trial 1 figures were then reproduced exactly.

## For the reviewer to decide

1. Promotion does most of what is wanted, but it ends the careers of about 12 young keepers a world in 25 seasons. Is that believable, or should another club be likelier to pick them up?
2. If it is worth taking further, is the rule itself right: 6 and 8 points, age 32, and 69 for exceptional?
3. Renewal (cause 4) has not been tried, nor the two trials together.
4. Nothing here is a proposal to adopt. A change to the game would need a new rules version and the owner's approval.

Not independently audited. The other long runs were not repeated, since `src/` is unchanged. Aged saves in real browsers are handled separately.
