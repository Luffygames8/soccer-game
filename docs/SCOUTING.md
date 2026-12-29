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
| **Past calls**: counts and names, no rating. Settled from league minutes, or shown ability at your own club; otherwise "not known yet". Later reports never rewrite one | `pastCalls` |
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
| One look each | 12.9 | 1.16 | 75.2 | 28 of 93 | 2.03 MB |
| Watch each | 11.6 | 1.09 | 74.7 | 24 of 87 | 2.09 MB |
| Staff scouting | staff | 1.07 | 76.1 | 28 of 86 | 2.13 MB |

**Not achieved: watching every prospect did not make signings better** than one look each. The differences are within chance. Watching sharpens the advice on one doubtful player, but this manager gains nothing from doing it for all of them. The proposal's test ("signings after repeated watching turn out better") is therefore unmet for prospects, and whether scouting helps beat rivals to a player was not measured. Saves are 3% (watch) and 5% (staff) larger than with one look each.

No tuning was done on these.

## Checks
Typecheck, 539 unit tests (1 opt-in skipped), build, `tools/review` with its phone check, and the browser suites `e2e`, `e2e:two-league` and the new `e2e:scouting` (375 and 430 wide, Chromium emulation). `parity-late` (25 seasons, both worlds) passes on the earlier hashes. The other older long runs were not repeated. After the unit and two-league runs one line changed in `ui/App.tsx`: the double-tap guard now ends when the screen changes, because it had swallowed a quick signing in `e2e`.

## Questions for review
1. Watching improves single judgements but not a career's signings. Should a first look be less certain, or should watching matter in another way?
2. The headline estimate is still the latest report, whoever filed it. Should two scouts' views be blended instead?
3. Are the scouts' strengths (`SCOUT_EYE`) the right size? They are starting points.
4. A senior is watched once a match, so three visits take about 45 days. Is that the right cost?
5. "Made it" is 900 league minutes in a season, or reaching the stored bar at your club. "Did not" is four seasons and age 22 without either. Fair?
6. Should a watch that is still undecided after three visits offer a fourth?

## Specialists
Requested alias / self-reported model: football-architect (opus / `claude-opus-5-6`, design), mobile-ui-developer (sonnet / `claude-sonnet-5-6`, part 1 screens), code-auditor (opus / `claude-opus-5-6`, two audits; the fixes after the second were not re-audited). All ran as general-purpose agents following their role files. The lead session ran on `claude-opus-5-6`, not Sonnet, and wrote the sim, the tests and the later screens.

**Resume point.** Await review; verify findings and correct them here. Do not merge into the development branch before that.
