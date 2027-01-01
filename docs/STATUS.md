# Status

**Branch** `claude/awesome-thompson-el0eox` · **Save schema** 16 · **Rules version** 11 · `main` untouched.

## Current state (read this first)
This is the trial combination branch `claude/project-thread-btv59l`: tonight's four branches joined for review, not approved or merged (`docs/TRIAL_COMBINATION.md`; schema 17, rules 12).

On branch `claude/project-thread-yvrqht` only: scouting stages 1 to 3 are built and await review (`docs/SCOUTING.md`; schema 17, rules 12). The rest of this page describes the development branch.

On branch `claude/project-thread-hsh0dq` only, awaiting review: match, tactics, club and history work, the goalkeeper investigation and balance proposals. See `docs/MATCH_AND_CLUB_UPDATE.md`. Newest there: players without a club (`docs/FREE_AGENTS.md`; schema 19, rules 14), on top of the trial combination.

Rival Recruitment Intelligence (owner-approved) and the three remaining Phase 2C matters are built and submitted for review on issue #1. The next milestone, `docs/SCOUTING_EXPANSION_PROPOSAL.md`, is a proposal only.

A career saved on an earlier version finishes its season as before and takes rules 11 at its next rollover (`tests/legacy-lane.test.ts`, `tests/legacy-lane-10.test.ts`: recorded on earlier builds, never re-record). The parity snapshots were re-recorded for this deliberate change.

| Rules 11 | Code |
|---|---|
| Computer clubs rate outsiders from senior minutes, marks, age, competition and contract length, with their own recruitment quality. No hidden figure is read; the estimate is wider for the young and unproven | `evidence.ts` |
| Each club has two dates of its own per window, up to three needs and a policy that weighs youth, experience, resale, cost and immediate improvement. One deal a day, two offers to the manager per window | `recruit.ts` |
| One spending limit for fees, whoever sells: policy share of transfer money, nothing when stretched, wage cushion and reserve kept | `market.ts` `buyerLimit` |
| Willingness to renew ignores squad numbers, for every club. Legality is kept by replacements or temporary cover | `season.ts`, `planning.ts` |
| Selling a player who had wanted to leave bars buying him back for the rest of that season and the next | `market.ts` `completeSale` |
| A full computer squad short of a line releases its weakest spare player | `season.ts` `coverSquad` |
| Public rival interest on the Scout, club and player screens; reasons for failed talks are not shown | `ui/Interest.tsx` |

**Open design questions**
1. Settled: from rules 11 releasing a player who wanted to leave bars a return as a sale does (design handoff on issue #1); the release dialog says so.
2. Computer clubs pay a pool youngster's development cost on every signing path. It is not held to the fee limit, so a stretched club can still pay one.
3. Countering a computer offer almost always loses it, because the offer opens at the buyer's ceiling. This predates rules 11 and is left for a balance decision.
4. Saving is asynchronous: a reload within a few milliseconds of a tap can lose that one change (28 of 40 immediate reloads, none after 10 ms in a new career).

**Known limits.** A manager's squad at 26 with a line short and delegated contracts is left as it is: no player is released for them. With squad delegation off and many contracts lapsing, the manager's squad can fall below 18, as before. Surplus goalkeepers (up to seven) were seen in long computer squads under rules 10 and 11; not investigated. Phone checks are emulation.

**To investigate separately: goalkeepers.** Long computer careers reach up to eight senior keepers, under rules 10 as well. Count them without emergency cover and academy keepers first. The review prefers fixing it through role need and succession over a hard cap. The offer rate to the manager (2.1 a season) stays until there is paired evidence on eligible players, seasons with no offer and how realistic offers are.

**Requested by review, not yet done.** A CI job for unit tests and the browser paths; approved screenshot references; longer paired and 100-season measures. See the design handoff on issue #1.

**Measured** (`tests/recruit-balance.longrun.ts`, seeds 21–28, 25 seasons, current build, rules 10 → 11):

| | Rules 10 | Rules 11 |
|---|---|---|
| Computer signings / moves between them, per season | 12.7 / 9.0 | 13.9 / 7.7 |
| Offers to the manager, per season | 3.5 | 2.2 |
| Signing age: academy / trader / challenger / veteran | 26.3 / 26.4 / 26.5 / 26.9 | 20.2 / 22.2 / 23.8 / 26.9 |
| Under-22 share of senior minutes | 10.5% | 11.2% |
| Clubs in debt / lowest cash | 0 / £1.7m | 0 / £1.3m |
| Top club's share of cash / champions per career | 0.25 / 7.4 | 0.25 / 7.5 |
| Median senior ability (simulation only) | 67.1 | 66.9 |
| Save size, year 25 | 3.46 MB | 3.53 MB |

No tuning was done on these. Fewer offers to the manager and fewer moves between computer clubs are the main changes to judge.

**Checks, on the code of `4912c43`.** Typecheck, 521 unit tests (1 opt-in skipped), build, both browser suites, `tools/review` checks and phone check (Chromium only here), Game review run green, and all 13 long-run files (16 tests) pass.

**Specialists** (requested alias / self-reported model; no transcript records to confirm): football-architect (opus / `claude-opus-5-6`, design), mobile-ui-developer (sonnet / `claude-sonnet-5-6`, screens), testing-specialist (haiku / `claude-haiku-5-5`, tests and measurement), code-auditor (opus / `claude-opus-5-6`, audit of `9ba2f2c`: no critical or high, four medium). A second code-auditor pass (same model, on `8182b51`) found no critical or high; its offer-status, release-warning, mid-season-mover and full-stretched-squad findings were fixed afterwards and not audited a third time. The lead wrote the sim.

**Resume point.** Await review on issue #1; verify findings and correct them. Do not start the scouting expansion without approval.

## Review toolkit
`codex/mobile-review-kit` (`b194406`) is integrated in `tools/review` with `.github/workflows/game-review.yml`; `CLAUDE.md` says when to run it. Changed on integration, after an independent audit (general-purpose agent with the code-auditor brief, requested alias opus, observed model unverified):
- The property check now compares the whole league table and its order with a separate tally. Before, 11 of 13 injected table faults passed; the nine retried now all fail.
- The phone check now measures `.screen`, which hides its own sideways overflow, pins the career seed and catches console errors.
- The StatsBomb benchmark left CI, because this repository is public.

After the review of `c5d5d6e`: the phone check fails clipped or covered controls, opens Projects in landscape and buys the desk through a reload; the benchmark accepts only a complete 2022 group stage.

Limits: phone checks are emulation and cover only Home and Club Projects; `diff.mjs` has no stored baselines; the benchmark compares ten first seasons with 48 tournament matches and supports no tuning.

## Wider automated checks (awaiting review, branch `claude/project-thread-8xa3eh`)
Answers the check requests in the design handoff on issue #1. No change to `src/`. How each works: `tools/review/README.md`.

| Asked for | Built |
|---|---|
| Separate CI job for unit tests and browser suites, `scripts/**` trigger, separate ports | `.github/workflows/game-tests.yml`; every browser check has its own port |
| Command chains with exact replay | `tools/review/chains.mjs`; all 27 commands must be accepted at least once |
| Small and large screens; scouting, focus, contract, match, awards, retirement, old saves | `tools/review/tour.mjs`: 44 screens at three sizes, Chromium and WebKit in CI |
| Old-save migration | `tests/old-saves.test.ts`: a save written by the build of every schema 1–15, played past a rollover |
| Picture references, reproduced twice, per-frame diffs | `tools/review/visual.mjs` against `c5d5d6e`. Report only. The stored frames could not be downloaded here, so the reference is a commit rebuilt in the same browser. No frame differs |
| 100-season soak | `tests/soak.longrun.ts`, by hand |
| Paired cohorts | Already covered by `cohort`, `paired` and `recruit-balance`; nothing added |

Existing browser suites reloaded at once after a tap and failed at random when the save had not landed (seen on GitHub as a lost club project; likely also the lost focus change). They now wait for the stored career. They therefore no longer look for open question 4; `tools/review/saves.mjs` does (below).

**Soak, seeds 31–32, 100 seasons.** Books balance, reloads are identical, no squad falls short of cover, and published awards never change.

| | Years 1–25 | 26–50 | 51–75 | 76–100 |
|---|---|---|---|---|
| Median senior ability | 67.9 / 67.4 | 68.8 / 68.9 | 68.8 / 68.9 | 68.3 / 67.9 |
| Lowest computer club cash, £m, mean | 3.5 / 4.2 | 4.7 / 2.6 | 2.8 / 2.6 | 2.9 / 3.6 |
| Manager's club cash, £m, mean | 12.8 / 16.4 | −1.8 / 8.4 | −17.5 / −1.7 | −20.5 / −4.6 |
| Most goalkeepers at one club, mean | 5.3 / 4.4 | 6.5 / 5.8 | 6.6 / 6.9 | 6.2 / 6.0 |
| Save size, mean | 3.3 MB | 6.4 MB | 9.4 MB | 12.4 MB |
| Time to play a season, mean | 1.2 s | 3.2 s | 5.0 s | 7.6 s |

**For a design decision, nothing changed:** the manager here refuses every offer and leaves the rest to staff. That club goes into debt from year 36 and 54 and stays there with nothing to stop it. No computer club ever did. Cause, flows and ways out: `docs/DEBT_INVESTIGATION.md`. Save size and season time keep growing with everyone who ever played.

**After the review of `da36410`** (QA only, no change to `src/`)
- `tools/review/saves.mjs`, Chromium and WebKit: reloads straight after a tap, three quick changes, slow, late, failed and recovered saves. Faults it finds in this build, listed in `known-save-faults.json` until the save fix lands on the trial branch: a change lost by an immediate reload (GitHub's Chromium: 10 of 15 after one change, 15 of 15 after three; here 1 to 2 and 4 to 5; WebKit none in 15 of each); an older save that opens late replaces a newer one, and a late failure is shown after a newer change was saved (both engines). There is no pending, saved or failed mark.
- `hiddenFigures` finds players by ID (`scripts/players.mjs`), each with a namesake listed first.
- `phone.mjs` and `visual.mjs` photograph Projects unbuilt and built. No frame differs from `c5d5d6e`. No rebaseline.
- `tests/debt.longrun.ts` and `docs/DEBT_INVESTIGATION.md`.
- Next: run these on the corrected trial branch commit when its lead sends it. Schema 16 fixtures live there.

**Audit** (general-purpose agent with the code-auditor brief, requested opus, self-reported `claude-opus-5-6`): two high, four medium and five low findings, all about these checks, all fixed; the fixes were not re-audited. No other specialist was used.

## Phase 2C: academy and player development
Built in five checkpoints on issue #1, then audited. A career saved before 2C finishes its season exactly as before (`tests/legacy-lane.test.ts`, hashes recorded from the schema-8 build: never re-record) and takes the new rules at its next rollover. Every new behaviour is gated on `s.rules`.

| Rules | What it adds | Code |
|---|---|---|
| 5 | Position-named training focuses (move growth, add none); second-position training (a quarter of growth forgone, −1 in own position meanwhile); staff plans each season | `plans.ts` |
| 6 | Breakthroughs and stalls drawn each half season (×2.2 / ×0.25 growth); 45+ day injuries cost some pace and strength; peak a year early or late | `spells.ts` |
| 7 | Academy results from the senior fixtures, table, records, player of the season; form tips a close promotion by at most 1 ability; no growth, money or injuries | `youth.ts` |
| 8 | Stated wishes; at most two talks a season; promises of 240 minutes or promotion; renewal and step-down refusals | `personality.ts` |
| 9 | One career timeline, arrival, first goal and milestones, alumni, academy standing (a label only) | `careers.ts` |

Hidden figures: spells, ambition, peak shift and traits are never shown; progress is shown in whole points; other clubs' academy players show no average mark.

**Review of `a5b430b` (three medium findings, corrected).** `tests/phase2c-review.test.ts`.

| Finding | Fix | SHA |
|---|---|---|
| Position training credited and charged for days before it was chosen | Only fit days under the plan count; staff plans set at the opening count from the opening | `3208813` |
| An academy side could record more than 990 player-minutes; a reserve keeper never played | Spare players share a starter's minutes, a reserve keeper takes half a match in turn, a guest keeps goal if nobody can | `bec5b2c` |
| Academy credit without training; a same-day departure missing from the timeline | Membership and earned credit are separate: credit needs a completed interval, a match or a recorded promotion, and counts only what followed. Every arrival and exit is listed. Schema 14 | `154a666` |

**Balance decisions (`9e5c540`, rules 10, schema 15).** Existing careers take them at their next season. Chances are the last 14 club matches since joining that the player was fit for; a refusal or an established place needs at least 7. Computer clubs meet the same refusals in bids and rebuilds, except where the squad would otherwise not be legal. A promotion promise earns +2 then +6 trust, a minutes promise +4 then +12. The plan screen compares the focused skill group with another. Natural role, neutral focus, no intensity setting and descriptive academy standing are confirmed decisions.

Refusals, 8 seeds × 20 seasons, `tests/phase2c-balance.longrun.ts` (rules 9 → rules 10): expiring players unwilling to renew 0 → 5 (2 left); paid moves to a clearly weaker club by ambitious players, regular or not, 60 → 18; short squads 0 → 0; emergency signings 2 → 2; clubs in debt 0 → 0. Passive careers make no promises, so talks are not measured here.

**Audit of the corrections (`5124e2d`, before posting).** `code-auditor` read `a5b430b..9e5c540` and found three medium and four low defects, all fixed: a player who refused to renew could be signed straight back at the same rollover; staff position training could be dated before the player arrived; signing and promoting on one day earned academy credit (a promotion now counts only from older saves); the focus comparison kept its old baseline after a focus change; and two wording faults and a stale baseline after a move. 

**Further review and handoff (issue #1, after `5124e2d`).**

| Item | Fix | SHA |
|---|---|---|
| A brief stay also read “Was in” | Written only where the membership had no record | `983160a` |
| High: saves from the first schema 15 build did not load | That one shape of the display baseline is dropped; `tests/fixtures/schema15-9e5c540-save.json.gz` | `51b8136` |
| Medium: first academy credit dated to the season's start | Dated to the day of the match | `51b8136` |
| Low: median cash reported 100× too high | Corrected, with a test | `51b8136` |
| Design: a refusal holds for the following season | Manager and computer clubs alike: no signing, queued signing or bid; squad cover only as a last resort. Lifts at the next rollover | `51b8136` |

The position-training cancellation rule stays: stopping before a round forfeits that interval's progress and cost together.

Final checks: typecheck, 437 unit tests (1 opt-in measure skipped), build, both browser suites, all 12 long-run files (15 tests). Against the pre-2C build (seeds 21–28, 25 seasons, `tests/phase2c-career.longrun.ts`):

| | Before 2C | `a5b430b` | Now |
|---|---|---|---|
| Senior median ability | 70.2 | 69.8 | 69.8 |
| Best player | 88.7 | 89.9 | 89.2 |
| Players at 80+, mean per season | 11.9 | 12.2 | 11.9 |
| Youngster's season gain, mean / spread | 2.87 / 1.03 | 2.96 / 1.45 | 2.96 / 1.45 |
| Median club cash (£m) | 8.47 | 8.14 | 7.96 |
| Save size, year 25 | 3.42 MB | 3.56 MB | 3.61 MB |

**2C specialists** (requested aliases per their definitions; observed models unverified): football-architect (plan), mobile-ui-developer (screens and browser paths), testing-specialist (tests), code-auditor (integrated audit: three medium and four low findings; the lead fixed all but the computer-club refusal gap, listed above). The lead wrote the sim. For the corrections and balance decisions the lead wrote the code and tests; code-auditor (requested: opus; observed: unverified) reviewed them once.

## State (before 2C)
Phase 1.1 (corrections and balance) answers the independent review of `c84f9ded` on issue #1, plus an internal audit of the fixes. The independent re-review of `5c7d066` found two more medium issues, fixed below; that patch has not yet been re-reviewed.

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | pass |
| Unit and scenario tests | `npm test` | 224 pass (was 37) |
| Build | `npm run build` | pass |
| Browser, 375×812 and 430×932, real Home path | `npm run e2e` | pass |
| 10 and 25 seasons, seeds 1–3; awards and money, 8 seeds × 25 | `npm run longrun` | pass; every intermediate state validates |

## Review findings

| # | Finding | Fix | Regression tests |
|---|---|---|---|
| 1 | Offers vanished during Play | Offers and interviews that would lapse pause Play and are shown with deadlines; "Decline all" and an optional auto-decline setting | `phase11-career`, `phase11-pause`, `e2e` |
| 2 | Queued deals reserved nothing | Holds for fee, wage and squad place derived from the agreed deals; settled in agreement order; one agreement per player; rollover keeps them funded | `phase11-career`, `phase11-saves` |
| 3 | Invalid imports replaced careers | Full reference and schedule validation; opening writes nothing; only a valid save becomes the backup; newer saves never overwritten; raw download when a save will not open | `phase11-saves`, `e2e` |
| 4 | Match injuries broke promises and training | Participation fixed at lineup lock; only missed days charged; training credited day by day to the registered club | `phase11-career` |
| 5 | Benched seniors got youth growth | Academy sessions recorded separately; bench-only seniors get none | `phase11-career` |
| 6 | Scouting used hidden ceilings | Opening trialists are a seeded draw from affordable school-age players; media incident shown to change a buyer's price and answer | `phase11-career` |

Also: out-of-window senior trials can be agreed and queued; the public transfer plea exists (bids of at least 75% of the price only, once per player per window, no skill change); Playwright is a pinned dev dependency.

### Found while correcting
- A winner released before season end made the award milestone clubless, which the new validator refused. Fixed, and older saves are repaired on load.
- Emergency cover re-signed players the manager had just let go (renewals undelegated).
- A double tap on Play could answer an offer that appeared under the thumb.
- Two old overcommitted deals could fail the wrong one of the two.

## Second review (of `5c7d066`)
| Finding | Fix |
|---|---|
| An imported deal with a negative fee paid the buyer | Bid, signing and contract terms and prospect costs must be whole, non-negative pence; commands and settlement check again. Free deals stay legal |
| Prize money raised the recurring-income allowance | One `isRecurring` filter excludes transfers and prizes. Prize cash is kept |

The audit of that patch found related gaps, also closed: sponsor and capacity could make income negative; fractional cash or board could leave a career unable to save; duplicate or already-paid deal keys could settle one side only. Tests: `phase11-review2`. Saves carrying an inflated allowance correct at their next rollover.

## Awards
Keepers have one shot-stopping measure (goals prevented per on-target shot, 80%) and clean sheets (20%). Award performance is 60% a role-standardised score and 40% the old composite (`RESCALE` in `awards.ts`). Legacy scoring keeps the composite, so its thresholds mean what they did. No quota.

| Seeds (25 seasons each) | | GK | DEF | MID | FWD |
|---|---|---|---|---|---|
| 1–3 | eligible | 612 | 2359 | 2149 | 1708 |
| 1–3 | shortlisted before → after | 86 → 56 | 105 → 112 | 88 → 102 | 96 → 105 |
| 1–3 | won before → after | 31 → 10 | 11 → 17 | 10 → 13 | 23 → 35 |
| 11–15 (held out) | eligible | 1018 | 3918 | 3571 | 2954 |
| 11–15 | shortlisted before → after | 154 → 87 | 168 → 192 | 126 → 163 | 177 → 183 |
| 11–15 | won before → after | 44 → 13 | 24 → 35 | 15 → 27 | 42 → 50 |

"Before" is the reviewed build playing its own careers, so eligible counts differ slightly. Metric change alone left keeper wins unchanged; a full rescale cut them to about 1%.

**Changed by rules 2 (below).** The figures above are rules 1, where in `match.ts` keeper quality only reduces the opponent's shot volume. An on-target shot scores with probability quality / 0.40 (as `07` specifies) whoever is in goal, so a keeper's save record is chance. Giving keeper skill a small effect on conversion would make the award measure skill; it changes every match and the written formula, so it is not done.

## Rules 2: goalkeepers influence saves
Half the keeper's old effect on shot volume now acts on each shot on target (`07`, `match.ts`). New careers start on it; an existing career changes over at its next rollover and stored results are not recomputed. Save schema 2 stops an older build playing such a career by the old rule.

Seeds 21–28 (not used before), 25 seasons, `tests/measure.longrun.ts`:

| | Before (`ac13dc4`) | Rules 2 |
|---|---|---|
| Goals / shots / saves per match | 2.62 / 21.9 / 6.16 | 2.59 / 22.8 / 6.55 |
| Goals per shot on target | 0.298 | 0.284 |
| Draws / home wins | 25.3% / 40.1% | 25.7% / 39.6% |
| Correlation of keeper ability with saves above expected | 0.04 | 0.20 |
| Shortlist places GK / DEF / MID / FWD | 151 / 318 / 274 / 257 | 152 / 304 / 270 / 274 |
| Player awards GK / DEF / MID / FWD | 28 / 51 / 42 / 79 | 31 / 48 / 41 / 80 |
| Emergency signings / roster shortages | 5 / 1 | 0 / 0 |
| Club-seasons ending in debt, of 1600 | 0 | 2 |

The 0.6 award adjustment is unchanged and stays provisional. Slightly more shots and fewer goals per shot follow from average keepers being above 65. Emergency and debt counts are small enough to be chance.

## Club projects
Optional, from the Club screen: one a season, each once ever. **Regional scouting desk** £25k (on trial; £500k before, and desks already bought keep what was paid): trips to, and reports on players from, one region take 6 days instead of 7. **Academy coaching** £750k: two individual places a season (below; +5 for every academy player under rules 2). A confirm step shows cost, effect and what stays in the bank.

Money that must stay in the bank: the larger of eight weeks' payroll and overhead and the projected shortfall of the next 52 weeks, across the season end (certain income only: smallest gates, and only the fewest home games next season's rounds can hold). While deals are agreed: their fees, plus the eight weeks, plus the shortfall, also measured to the day they are paid. The board allowance is not reduced; `project` spending is not recurring. Computer clubs use the same check after rollover and build half the time they can afford it. They send no scouts, so they never buy the desk.

Seeds 21–28, 25 seasons, against the rules 2 build above:

| | Rules 2 | With projects |
|---|---|---|
| Coaching projects built by 56 computer clubs | – | 56 |
| Academy ability gained per player per season | 3.08 | 3.13 |
| Youth (19 and under) minutes per club per season | 324 | 328 |
| Senior median ability at year 25 | 69.4 | 69.3 |
| Cash at year 25, £m min / median / max | 0.3 / 11.1 / 34.3 | 1.0 / 8.9 / 49.1 |
| Club-seasons in operating deficit / ending in debt, of 1600 | 779 / 2 | 833 / 1 |
| Emergency signings / roster shortages | 0 / 0 | 5 / 1 |

Emergency signings are back to the corrected baseline's level (5 and 1 at `ac13dc4`). Saving delays coaching but every computer club built it in the end, so it is not yet much of an identity choice. The desk and a manager's own purchases are not covered by these runs.

## Individual coaching (rules 3)
The coaching project now names two academy players a season (18 or under when it opens). Each gets +10% of the training growth they actually earn, at most +0.5 overall a season across clubs. No instant points, ceiling change or senior benefit. A place locks at the player's first fit training interval, whether or not they grow. Staff pick from what the manager can also see; choosing yourself turns that off, with a reminder each season. Computer clubs build when they can afford it, have two prospects worth it, have recently promoted someone and have the cushion their policy wants. Careers started earlier keep +5 until their next rollover.

**Timing correction (review of `a44adf5`).** A pick now records the day it was made and, like a purchase, counts only from the next training interval unless made at season opening. Unchanged picks keep their day; removing a name and naming it again starts afresh. The Academy screen says which match the training counts at. Saves are schema 5; a schema 4 save keeps locked places, and its open ones count only from the day it is loaded.

Cohorts (`cohort`, 8 seeds, forks in seasons 1, 4 and 7, the same 346 named players with coaching on and off, followed 4 seasons):

| | On | Off |
|---|---|---|
| Ability gained in the coached season, mean | 3.17 | 2.88 |
| League minutes over 4 seasons | 34020 | 30855 |
| Debuts / turned professional | 31 / 42 | 29 / 41 |

Only 10 players' minutes or status differed at all, so the minutes gap is a few careers. In `measure`, 1035 of 1309 graduates of clubs with coaching went on to play a league match for them.

Seeds 21–28, 25 seasons, computer clubs (`measure`), against the funding-corrected build:

| | Blanket +5 | Two places |
|---|---|---|
| Coaching built by 56 computer clubs | 56 | 56 (38 in seasons 0–1, 17 in 2–4, 1 later) |
| Academy ability gained per player per season | 3.13 | 3.13 |
| Youth minutes per club per season | 328 | 313 |
| Senior median ability, year 25 | 69.3 | 69.5 |
| Emergency signings / shortages / debt club-seasons | 5 / 1 / 1 | 4 / 0 / 0 |
| Player awards to keepers, of 200 | 37 | 21 |

Paired manager runs (`paired`, 8 seeds × 15 seasons; manager signs prospects, scouts Iberia, agrees one waiting transfer a season, reloads yearly):

| | Save | Desk first | Coaching first |
|---|---|---|---|
| Days per trip | 7.0 | 6.0 | 6.1 |
| Academy trial signings | 73 | 70 | 73 |
| Players turned professional | 111 | 124 | 116 |
| Waiting deals agreed / failed for money | 87 / 0 | 84 / 0 | 86 / 0 |
| Debt seasons / shortages / emergencies | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Mean extra ability per coached player-season | – | 0.29 | 0.29 |

The extra 0.29 (about a tenth of a season's growth) is the measured effect; none reached the cap. Matched-teammate comparisons (senior minutes, graduation) are printed by the run but are confounded by who gets picked and too small to support a claim.

**The desk barely matters.** A manager can only act on match days or when play pauses, so a report arriving a day sooner almost never changes a choice: the same number of trips and no more signings.

## Regional scouting trial
With a desk, a search in its region lists the names found, each with a follow-up: the returning scout watches that player at the usual £2k and six days. It closes when that scout is sent out again. A setting, off by default and open to everyone, stops Play on the day a search returns names. Nothing is sent or spent automatically. Saves are schema 6.

The follow-up is a shortcut: the same assignment was already possible from the player screen, desk or not. The desk's real edge stays one day per trip.

**Availability (review of `0c9b011`).** A regional search is not sold when the region has nobody unseen ("No new leads"), or when trips already out will take the last ones ("Search underway"). Booking and return use the same test. A trip that arrives to nothing is refunded once. The coaching screen also asks before any change drops a named player.

Measured (`desk`, seeds 21–44, 8 seasons, Iberia, counting only players first found by these searches; a control that never searches shows none). *Quick* acts on match days, *active* stops for results.

| | None quick | Desk quick | None active | Desk active |
|---|---|---|---|---|
| Leads found | 227 | 230 | 222 | 227 |
| Reports before a rival signed / lost | 156 / 10 | 151 / 9 | 164 / 0 | 176 / 0 |
| Unique signings / turned professional | 36 / 18 | 31 / 13 | 51 / 18 | 42 / 15 |
| First report of a season, mean day | 32.9 | 31.9 | 15.5 | 13.4 |
| Scouting fees, £k (desk £500k extra) | 650 | 638 | 672 | 702 |

No gain from the desk beyond about a day; the arms share only about 70% of their leads, so the signing gap is noise. This supersedes the first trial's figures, which included the two opening trialists.

## Wider shared pool (rules 4)
The pool of unattached youngsters is now kept at 12 in the home counties and 6 in each other region (at least 4 of the 6 aged 18 or under in a new career), topped up at two intakes a season: the rollover and day 168. Nobody is removed to make room. An intake player is made from season, intake, region and slot, and academy intakes from season, club and place, so trips elsewhere cannot reroll them. Existing careers change at their next rollover. Saves are schema 7, and a save with newer match rules is now reported as newer rather than damaged.

The wider pool raised computer clubs' wage bills and put 16 club-seasons in debt, so computer clubs below their reserve restrain themselves (rules 4). After review this became one rebuild at rollover (`planning.ts`): renewals and cover are decided and signed in the same pass, against what the club can really sign. An affordable good player stays unless an equal (within 3) is signed for less over a year (fee plus 52 weeks of wages); gaps in the line minimums and the 18 total go to whichever of the old player or a new one is cheaper over a year; nobody else is kept or added, agreed departures do not count, and a release is not taken back that window. The manager's club is untouched.

Same seeds (8 × 25 seasons), previous thrift rules → rebuild: debt 0 → 0, emergencies 8 → 8, shortages 1 → 1, squads under 18 0 → 0, same-window re-signings by any club 42 → 37, median club cash £6.8m → £6.5m.

Seeds 21–28, 25 seasons, computer clubs (`measure`):

| | Before | Wider pool |
|---|---|---|
| Regions with nobody unseen, per season opening (of 6) | 0.67 | 0 |
| Unseen leads / academy-age, per opening | 22.5 / 10.6 | 40 / 18.2 |
| Debt club-seasons / shortages / emergencies | 0 / 0 / 4 | 0 / 1 / 8 |
| Median cash, year 25 | £8.8m | £6.8m |
| Senior median ability, year 25 | 69.5 | 70.1 |
| Save size, year 25 | 3196 KB | 3343 KB |

Clubs register about 76 pool players per 25-season career, through squad cover (which needs no scouting) and, for players the manager has found, rival signings. These runs never scout, so a manager who finds players and signs none can still see "No new leads" until some leave.

## Desk local tips (rules 4)
At each intake a club with a desk hears of one unseen player in its region, chosen by seed with nothing about ability read. It is a basic file and an inbox note: no scout travels, nothing is spent, rivals can still sign them, and it never stops Play or the wait for a report. Scout marks them "Local tip". Keyed once per season and intake.

Measured (`desk`, both arms own the desk, tips on or off; 12 fresh seeds in each of Iberia, West Africa and the Nordics, 8 seasons; a control with no searches and no tips shows nothing):

| | Quick, no tips | Quick, tips | Active, no tips | Active, tips |
|---|---|---|---|---|
| Regional leads (of which tips) | 1199 (0) | 1203 (481) | 1180 (0) | 1199 (458) |
| Paid searches | 746 | 468 | 728 | 481 |
| First lead / first report of a season, day | 12.9 / 40.9 | 5.9 / 23.5 | 12.5 / 24.1 | 7.8 / 20.4 |
| Unique signings / turned professional / debuts | 138 / 50 / 31 | 146 / 53 / 31 | 191 / 70 / 39 | 188 / 65 / 43 |
| Scouting fees per signing | £22.9k | £18.4k | £17.3k | £15.1k |
| Scouting fees, all careers | £3.16m | £2.69m | £3.30m | £2.83m |

Tips bring reports earlier and replace paid searches, but add no leads: supply sets the total, so signings are unchanged. The fees saved (about £13k a career over 8 seasons) are nowhere near the desk's £500k.

## Desk price trial: £25k
Future desks cost £25k; desks already bought keep their ledger entry. Same worlds with no desk, £25k and £500k (`desk`; fresh seeds 201–236, 12 in each of Iberia, West Africa and the Nordics, 8 seasons, 36 careers per arm; control with no searches or desk shows nothing). Cost is desk price plus scouting fees plus development costs.

| | Quick: none | Quick: £25k | Active: none | Active: £25k |
|---|---|---|---|---|
| First report of a season, day | 35.2 | 20.3 | 25.8 | 15.6 |
| Scout days used | 11690 | 8532 | 12719 | 8616 |
| Stops for search results | – | – | 573 | 436 |
| Signings (turned pro / debuts) | 164 (67/41) | 161 (61/39) | 224 (79/46) | 204 (81/48) |
| Cost per career (included opening-trial development fees) | £243k | £249k | £291k | £289k |
| Seasons with no academy-age tip, of 288 | – | 36 | – | 40 |

- £500k gave identical results to £25k and cost exactly £475k more per career: the price never changed a decision.
- Against no desk, £25k is cost-neutral (paired: quick +£7k ± 12k, active −£2k ± 12k a career), reports arrive 10–15 days earlier and there are about 90–115 fewer scout days a career.
- It does not add signings. Quick is level (−0.1 ± 0.3 a career); active is slightly lower (−0.6 ± 0.3), where following up tips replaced searches. Academy places limit signings in every arm.
- Not measured: the season's project slot the desk takes from academy coaching.

## Squad maximum at rollover
Deferred renewals could leave a stretched club with 28 seniors. Promotions, renewals, replacements and agreed arrivals now share one count of 26, keeping places for any gap in a line or the 18 total; computer and delegated renewals no longer carry an emergency extra over. The long `measure` run now fails if any computer or user squad exceeds 26 after rollover: over 8 × 25 seasons the largest is 26, squads under 18 0, shortages 0, debt 0. The desk harness reports regional and whole-career cost separately, and its no-search control must show zero regional cost.

Match-day cover above the maximum is now temporary (next section).

## Phase 2A: two-league test world (reviewed)
Open from Club settings or `?fixture=two-league`. It has its own database (`football-annual-two-league`), so the real career is never opened or written; deleting that database removes it. **Ordinary careers are not expanded**, and nothing can add a league to an existing career. Do not enable that before review.

- Eight fictional Iberian clubs with squads, academies, a 12-place local pool, 56 fixtures on the same 14 dates, their own table, awards, prizes, titles and history. Apart from the purchase below, nothing crosses the border.
- Saves use schema 2000 + `SCHEMA` (2B) and open only at that exact number: no migration, start a new one instead.
- `tests/parity.test.ts` holds ordinary careers byte for byte to what they were before the second league (seeds 1-3; hashes in `tests/fixtures/`). Record new ones only for a deliberate rules change.
- Measured, seed 1, one league -> two: save after round 14, year 1 1.4 -> 2.8 MB, year 25 4.4 -> 8.6 MB; rollover year 25 0.4 -> 1.2 s before the speed work below, on the build machine, not a phone (`tests/two-league.longrun.ts`).
- Known limits: "last five appearances" is empty at the start of a season (match detail is cleared at rollover); the domestic league's later ids and names can differ from an ordinary career of the same seed; not tried on a real phone.

## What a manager learns about other players' money
Nothing on the page before scouting: no price or unsigned wage, a blank offer, and the club's general budget. After scouting, ranges from the saved report and public facts (`moneyEstimate`, `src/ui/view.ts`); the seller's true floor is never shown. The manager types the weekly wage for any external senior signing; it binds, and affordability is judged on it alone. Too low is refused without a figure and pauses that player's talks for 7 days (`cooldowns['wage:<id>']`, kept across the changeover). Offers confirm the typed figures first. Fees of sales the manager was no party to show as undisclosed. Screens must use `publicSignError`, not the real check, to enable signing.

A report's skill estimates share its headline error, so averaging them is no sharper than the headline; Compare shows ranges. Still follows ability: a public transfer plea implies the bid was near the floor.

## Season changeover speed (2A.1)
Year 25, two leagues, seed 1, same build machine, median of 15: 1220 -> 714 ms (one league 364 -> 197 ms); a completed round is unchanged (439 -> 441 ms; an earlier 215 ms figure only timed the stop before the match). Results are byte-identical: `tests/parity-late.longrun.ts` holds two-league and 25-year careers, `tests/perf.longrun.ts` times the steps. The expensive signing checks now stop at the first candidate that passes, so `signTrialError` and `promoteError` must stay pure. `members()` scanning everyone who ever played is the largest remaining cost.

## Temporary match-day cover (schema 8)
A club must always field eleven. A player brought in for a match when 26 permanent places are taken is **temporary**: marked on the player and squad screens, holding no place, not renewable, sellable or promisable, and left out of wage-cap and funding checks so he cannot cancel a signed deal (his wage is still paid). He leaves the day the club can field eleven without him, or at season end; appearances and history stay. Register him permanently only with a free place and the usual wage and funding checks. Cover below the maximum is an ordinary signing, as before. Old saves keep the contracts they have: extras already signed or renewed stay, but while over the maximum an emergency signing cannot be renewed.

Wages settle weekly, so cover who leaves before the next settlement is not paid for that part week, like any departure.

## Funding rules (third review, of `531f912`)
While a deal waits for a window, anything that adds wages or spends cash (promotion, renewal, signing, scouting, a second deal) is refused if certain income would no longer pay it. A surplus is never counted in advance; a deficit is. Cuts are always allowed, and so is anything needed for 18 seniors and line cover. A deal that will wait must itself survive the wait, which also lowers the largest offer shown. At season end, staff keep a good player on current terms when a rise would take promised money. The project reserve looks 52 weeks ahead, across the season end. The internal audit found seven further faults in the first fix, all closed. Tests: `funding`. Computer clubs deal only inside open windows, so the eight-seed figures are unchanged, with no agreed deal failing for money.

## Money (8 seeds × 25 seasons, £m per club)
| | Seeds 1–3 before → after | Seeds 11–15 before → after |
|---|---|---|
| Median recurring operating balance per season | −0.1 → −0.1 | −0.1 → 0.0 |
| Median seasons in operating deficit, of 25 | 17 → 15 | 15 → 13 |
| Median total prizes | 4.4 → 4.6 | 4.5 → 4.6 |
| Median total net transfer flow | −0.2 → −0.7 | −0.3 → −0.7 |
| Cash min / median / max at year 25 | 0.3 / 5.9 / 23.8 → −1.0 / 6.6 / 35.3 | −1.2 / 7.0 / 27.0 → 1.8 / 8.6 / 37.7 |
| Median spendable at year 25 | 3.5 → 4.1 | 4.3 → 4.8 |

No tax or cap added. Typical clubs lose money on operations in about half of seasons or more and rely on prizes; many still end at the £4.8m allowance ceiling, so the open question is what to invest in. `npm run longrun` writes `test-output/balance.json`.

## Long careers (seeds 1–3, 25 seasons)
36–40 s each on the build container (includes validating every state); save 3.15–3.24 MB; 10–19 inductions; 0 roster shortages; 0–1 emergency signings per run.

## Known gaps and weaknesses
1. No real device, screen reader, large-text or landscape testing. Browser runs never produced an interview decision (unit-tested only) or used the auto-decline toggle.
2. Every save is validated before writing: about 7 ms for 1.2 MB here, unmeasured on a phone.
3. Emergency cover can take a club past 26 seniors, and expiry or retirement can leave the user below 18 (both predate this phase).
4. A plea by your own player changes attachment and attention but no price you face.
5. Old saves caught mid-round-interval may miss a few days of training credit once. Awards already published are not recalculated.
6. Two tabs on an old save can still overwrite each other (not the newer-format case).
7. Balance and enjoyment have had no human play.

## Phase 2B: first international transfer (test world only; reviewed)
The manager, and only the manager, may bid for a contracted senior in Liga Ibérica. It is the ordinary bid: same scouting, offered wage, funding, squad, seller-cover, floor and window rules, settling now or when the window opens. No cross-border trials, free or academy signings, loans, AI bids or further leagues.

- `Person.league` is current registration, changed only by `move()`; a free agent stays in the last club's market. Id, nationality, discovery, academy credit, history and old season lines are untouched. Goals count in the table where scored; votes follow current registration.
- A save is refused if any move between leagues lacks its completed manager bid and (this season) both ledger sides, if a player has history in a league they never reached, or if they appear twice in a round.
- Old test worlds (schema 1008) are not migrated: start a new one. Ordinary careers and `SCHEMA` are unchanged; `parity-late` two-league hashes still match apart from the schema number and one inbox sentence.
- 25 seasons, seeds 1-3, buying each season with money topped up: 117 agreed, 110 completed, every save reloads.
- Awards are judged league by league (design handoff): 504 minutes and the merit in one league, from that league's matches only, so both can be earned in one season. Player ballots are cast where currently registered.
- A save needs exactly one payment row on each side of this season's crossings; earlier seasons' rows are folded away.
- Another club's actual wage is never shown, in either league: nothing before scouting, the report's range after. Your own players' wages and agreed terms are shown.
- "Left this season" comes from the transfer record as well as season lines, so it includes departures before any appearance.
- Known limits: a manual lineup does not pick the arrival.

## Wage offers and report errors (2A.1 follow-up)
See "What a manager learns". Reports saved before the fix keep independent skill errors until the player is watched again. A player of 18 or under who refuses a senior wage can still join the academy at once, but voluntary senior terms (signing, promotion, registering cover) wait out the same seven days. Forced graduation, promotion of someone who would be lost at the changeover (once no match is left), and cover for an otherwise illegal side do not wait.

## Deviations and defaults
- Academy trial signings are allowed all year.
- "Unexpected benching" frustration applies only to captains.
- Old match ledgers lose shot and duel detail at rollover.
- Keyed random draws (seed + subsystem + id) replace stored stream positions.
- Injuries: 1.2% per appearance (+2% when tired), 8–60 days. Chosen here; `07` sets no rate.
- Transfer plea probability is chosen here; `08` gives the effects only.
- The delegation setting "Development plans each season" covers training; a plan you set yourself is left alone.

## Specialists
For the two changes above the project agents were registered and used by name: football-architect (design review), mobile-ui-developer (projects screen and browser path), code-auditor (audit; both its findings fixed). Earlier in Phase 1.1:
The project agents in `.claude/agents` were still not registered in the session ("Agent type not found"), so each was run as a general-purpose agent told to follow its definition file, with its configured model alias. football-architect (opus): design review. testing-specialist (haiku): `phase11-career`. mobile-ui-developer (sonnet): `e2e` and phone fixes. code-auditor (opus): audit of the finished diff, four of whose items led to fixes. simulation-developer was not used. The lead re-ran checks and reintroduced eight defects to confirm the tests fail.

## Next action
1. Wait for integrated review of Phase 2C on issue #1 (two open design questions above), then the owner's decision on the proposal and a playtest. No wider market, merge or release.
2. No second league in regular careers, AI cross-border bids, more leagues, merge or release without a new handoff.
3. Emergency cover and promotions or renewals needed for a legal squad may still spend money an agreed deal was waiting for. This is deliberate.
4. Not yet tried on a real phone.

**2B specialists** (observed models unverified): football-architect (design), testing-specialist (transfer tests), mobile-ui-developer (wage and transfer screens), code-auditor (audits). The lead wrote the sim and save changes.
