# Scouting expansion: what is built

**Awaiting review. Not approved.** Branch `claude/project-thread-yvrqht`, cut from `claude/awesome-thompson-el0eox`. Save schema 17, rules 12. It covers stages 1 to 3 of `SCOUTING_EXPANSION_PROPOSAL.md`. Stage 4 (hiring, network costs) is not started.

A career on rules 11 finishes its season unchanged and takes rules 12 at its next rollover. `tests/legacy-lane-11.test.ts` holds hashes and a save recorded on `4912c43`, including trips to players: never re-record. `parity.test.ts` and `parity-late` keep their earlier hashes; only the version numbers are mapped back, so a career that asks scouts for nothing new plays as before.

| Feature | Code |
|---|---|
| **Watch**: up to three visits to one player, a report after each, home early once the range is wholly above or below the bar. A senior is seen the day after his club's next match; one scout never counts a match twice | `scout.ts` `completeAssignments`, `nextVisit`, `settled` |
| The £2,000 fee covers the first real visit to a player. Return visits and second opinions cost days only. A recalled first trip is not refunded | `scoutFee`, `recall` |
| **Second opinion**: both scouts can watch one player. The report shows each scout's latest view, what changed since their last, and whether they agree | `opinions`, `lean`, `ui/Watch.tsx` |
| **Pass or reopen**: the file and shortlist place are kept, scouts come home, staff cover leaves the player alone. Any new interest reopens | `pass`, `reopen`, `evidence.ts` `leftForManager` |
| Advice is stored with the level it was judged against (`call`, `bar`). It uses the report and your own squad, never the player | `advice`, `bar` |
| **Scouts differ**: judgment changes with position, age and region | `SCOUT_EYE`, `judgmentOf` |
| **Past calls**: counts and names, no rating, each with what settled it. Made it: 900 league minutes in one season across all clubs, or the recorded bar reached at your club. Did not: left the game, or neither within four seasons and by age 22. Otherwise "not known yet". A settled call never changes | `pastCalls`, `wasRegular`, `noteReached` |
| **Staff scouting**: in Settings, off by default. Watches the shortlist, then prospects in doubt, then searches. Never signs, passes or shortlists. Recalling a scout ends it | `staffScouting` |
| **Your view and theirs**: a visited senior's report beside a range and price from what you can see too: age, league minutes, being without a club, and where the club finished last season. Match marks are left out, since rivals' are never shown | `publicView`, `ui/view.ts` `marketView` |

Extra visits use no id, so watching renumbers no future player. Computer clubs read none of this. Watches abroad are refused; single trips there still work in the test world. Schema 17 makes existing two-league test worlds unopenable, as every schema change does.

## Measured
`tests/watching.longrun.ts`, seeds 21 to 28. "Right" compares advice with the hidden ceiling and is for tests only. Players within ten points of the bar, so these are the hard cases.

| | Prospects | Rival seniors |
|---|---|---|
| Players / visits / days each | 178 / 3.0 / 21 | 48 / 2.9 / 46 |
| Estimate moved by 2 or more between first and last visit | 58% | 46% |
| Leaning changed from sign to pass or back | 15% | 10% |
| Still undecided for at least one scout after three visits | 28% | 42% |
| Scouts disagree, where both decided | 14% (18 of 129) | 18% (5 of 28) |
| Right on the first visit's best guess | 83% | 90% |
| Right at the end, better-suited / other scout | 92% / 87% | 93% / 82% |
| Right when both agree | 97% | 96% |

The end-of-watch rows leave out undecided scouts, so part of the gain over the first visit is that the hardest players drop out.

Careers of 10 seasons, one simple manager who signs any prospect whose likely future reaches the bar:

| Habit | Trips a season | Signed a season | Mean hidden ceiling of signings | Reached 900 minutes | Save, year 10 |
|---|---|---|---|---|---|
| No scouting | 0 | 0 | - | - | 1.87 MB |
| One look each | 12.9 | 1.16 | 75.2 | 24 of 93 | 2.03 MB |
| Watch each | 11.6 | 1.09 | 74.7 | 23 of 87 | 2.09 MB |
| Staff scouting | staff | 1.07 | 76.1 | 25 of 86 | 2.13 MB |

**Not achieved: watching every prospect did not make signings better** than one look each. The differences are within chance. Watching sharpens the advice on one doubtful player, but this manager gains nothing from doing it for all of them. The proposal's test ("signings after repeated watching turn out better") is therefore unmet for prospects, and that led to the comparison below. Saves are 3% (watch) and 5% (staff) larger than with one look each.

### One look, shortlist, selective follow-up, full watches
Same names, same days (`-t pools`; the habits are in `tests/pool-habits.ts`): 24 worlds (8 seeds, seasons 1, 3 and 5), two scouts, 84 days, then four more seasons, on rules 13. 578 prospects, 130 good enough (hidden ceiling at or above the bar). Each world is copied eight times: four habits, with **one place** to give or with the **four** weakest academy players released, the earlier case, which leaves five or more places open (130 in all).

- **One look**: one trip to each name, and the first report that says or leans "sign" is signed.
- **Shortlist**: the same trips, but those who lean "sign" wait. After every four reports, the best still available is signed: the higher middle of the reported future range, then the higher reported estimate today, then id. The last decision, the last stop before the deadline or when no names are left, fills every place still open. Written down in `3799b05` before it was run.
- **Follow up if close**: one trip, then a separate watch by the same scout when the range still covers the bar: up to four reports in all.
- **Watch each**: a full watch for every name.

| Last place (24 places) | One look | Shortlist | Follow up if close | Watch each |
|---|---|---|---|---|
| Signed / good enough | 23 / 14 (61%) | 23 / 16 (70%) | 22 / 20 (91%) | 16 / 14 (88%) |
| Places unfilled | 1 | 1 | 2 | 8 |
| Good ones wrongly passed while the place was open | 3 | 6 | 4 | 6 |
| Targets lost to a rival on the first trip or during a watch, place open / good | 1 / 1 | 2 / 1 | 0 | 1 / 0 |
| Shortlisted, then lost while waiting | - | 0 | - | - |
| Scout days until it was filled, or time ran out (of 4,032) | 973 | 1,155 | 2,254 | 2,912 |
| Regulars within four seasons / per place | 8 / 0.33 | 8 / 0.33 | 12 / 0.50 | 5 / 0.21 |
| *Unknown:* signed while the scout was undecided | 23 | 23 | 13 | 7 |
| *Unknown:* good ones never reported on in the 84 days | 31 | 31 | 70 | 91 |

| Four cleared (130 places) | One look | Shortlist | Follow up if close | Watch each |
|---|---|---|---|---|
| Signed / good enough | 88 / 67 (76%) | 89 / 66 (74%) | 48 / 41 (85%) | 33 / 28 (85%) |
| Places unfilled | 42 | 41 | 82 | 97 |
| Good ones wrongly passed, all 84 days | 11 | 12 | 11 | 6 |
| Targets lost to a rival on the first trip or during a watch / good | 6 / 1 | 6 / 1 | 4 / 1 | 3 / 0 |
| Shortlisted, then lost while waiting / good | - | 1 / 0 | - | - |
| Scout days used (of 4,032) | 3,227 | 3,227 | 3,983 | 4,032 |
| Regulars within four seasons / per place | 25 / 0.19 | 26 / 0.20 | 14 / 0.11 | 7 / 0.05 |
| *Unknown:* signed while the scout was undecided | 88 | 89 | 27 | 12 |
| *Unknown:* good ones never reported on | 31 | 31 | 70 | 91 |

| Shortlist minus the other, seeds 21 to 28 | One look | Follow up if close | Watch each |
|---|---|---|---|
| Last place: good signings | +1 0 +1 0 0 0 0 0 | 0 0 -1 0 -1 -1 0 -1 | 0 +1 +1 0 0 0 +1 -1 |
| Last place: unfilled | 0 0 0 0 0 0 0 0 | 0 0 0 -1 0 -1 +1 0 | 0 -1 -1 -1 -1 -2 -1 0 |
| Last place: regulars | 0 0 0 0 0 0 0 0 | -1 0 -1 0 -1 -1 0 0 | 0 +1 +1 0 0 0 +1 0 |
| Four cleared: good signings | +1 -1 0 -1 +1 -2 -1 +2 | +4 +2 +4 +3 +4 +2 +2 +4 | +4 +5 +6 +4 +7 +3 +4 +5 |
| Four cleared: unfilled | 0 -2 -1 0 -1 +2 0 +1 | -6 -5 -7 -6 -5 -3 -1 -8 | -6 -8 -11 -7 -8 -3 -5 -8 |
| Four cleared: regulars | +2 0 0 0 0 0 -1 0 | +3 +2 +2 0 +1 +1 0 +3 | +3 +4 +3 0 +2 +2 +1 +4 |

**Breadth helps when there are plenty of places.** One look and the shortlist are level, and both found more good signings than following up in all eight seeds. **With one place left, choosing among more names closed only part of the gap**: the shortlist signed 16 good players, one look 14 and following up 20. Following up was ahead of the shortlist in four seeds and level in four. It also used about twice the scout days. Watching everyone left a third of the last places empty. Waiting cost almost nothing: one shortlisted player was lost, and not a good one.

Limits. Treat the 24 worlds as eight groups: the three worlds of a seed share a career. With one place the gaps are two to six players, and later regulars are too few to tune from. The shortlist length was fixed at four and no other length was tried, so this does not say what a longer shortlist would do with the follow-up's scout days. Where a club had more than one place open, the one-place manager still gave only one.

**Correction.** The first version of this table set the follow-up's visit number by hand, so it stopped after two more visits instead of three. It gave 63 signed, 50 good and 20 regulars; those figures are withdrawn. Every step is now a command a manager can give, and `tests/pool-habits.test.ts` replays each habit from its commands with a save and reload every time, and checks the follow-up's visits, dates and free scout against one played by hand. One look and watch each came out exactly as before. All three also came out the same on rules 13 as on rules 12.

No tuning was done on these.

## Review corrections (after `853928a`)
- Confirmed (issue #1): two 450-minute spells in one season left a call open, and `watching.longrun.ts` added separate seasons together. Both now use `wasRegular`.
- Each past call says what settled it. The Player screen shows when a full watch would end.
- From our audit: a settled call could change after ageing, a sale or a late season; the end date was wrong across a rollover; the tap guard survived Back.
- The public range (`publicView`, `marketView`) is being corrected on `claude/project-thread-hsh0dq`, not here.

## Checks
After the shortlist was added (tests and notes only, on top of trial `23f5a65`): typecheck, 628 unit tests (1 opt-in skipped), build and `tools/review`. Before that, on `75934e8`: typecheck, 541 unit tests, build, `tools/review` with its phone check, and the browser suites `e2e`, `e2e:two-league` and `e2e:scouting` (375 and 430 wide, Chromium emulation). `parity-late` (25 seasons, both worlds) and every legacy lane pass on the earlier hashes. The other older long runs were not repeated on this branch.

## Settled in review
Three visits, the scouts' strengths, first-look uncertainty and the senior watch duration stay for now. The latest dated view stays the headline with the other scout's beside it; no averaging. 900 minutes or the recorded bar stands. The prospect pool and rival timing also stay (issue #1): the comparison above is evidence, not a reason to tune.

## Specialists
Requested alias / self-reported model: football-architect (opus / `claude-opus-5-6`, design), mobile-ui-developer (sonnet / `claude-sonnet-5-6`, part 1 screens), code-auditor (opus / `claude-opus-5-6`, three audits; the fixes after the third were not re-audited). The first three assignments ran as general-purpose agents following their role files, the third audit as the named agent. The lead session ran on `claude-opus-5-6`, not Sonnet, and wrote the sim, the tests and the later screens.

**Resume point.** Await review; verify findings and correct them here. Do not merge into the development branch before that.
