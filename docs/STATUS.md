# Status

**Branch** `claude/awesome-thompson-el0eox` · **Save schema** 1 (unchanged) · **Rules version** 1 · `main` untouched.

## State
Phase 1.1 (corrections and balance) answers the independent review of `c84f9ded` on issue #1, plus an internal audit of the fixes. Not yet re-reviewed independently on GitHub.

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | pass |
| Unit and scenario tests | `npm test` | 71 pass (was 37) |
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

## Awards
Keepers have one shot-stopping measure (goals prevented per on-target shot, 80%) and clean sheets (20%). Award performance is 60% a role-standardised score and 40% the old composite (`RESCALE` in `awards.ts`). Legacy scoring keeps the composite, so its thresholds mean what they did. No quota.

| Seeds (25 seasons each) | | GK | DEF | MID | FWD |
|---|---|---|---|---|---|
| 1–3 | eligible | 611 | 2352 | 2107 | 1773 |
| 1–3 | shortlisted before → after | 86 → 56 | 105 → 134 | 88 → 95 | 96 → 90 |
| 1–3 | won before → after | 31 → 12 | 11 → 22 | 10 → 15 | 23 → 26 |
| 11–15 (held out) | eligible | 1018 | 3923 | 3497 | 3036 |
| 11–15 | shortlisted before → after | 154 → 89 | 168 → 199 | 126 → 152 | 177 → 185 |
| 11–15 | won before → after | 44 → 19 | 24 → 40 | 15 → 21 | 42 → 45 |

"Before" is the reviewed build playing its own careers, so eligible counts differ slightly. Metric change alone left keeper wins unchanged; a full rescale cut them to about 1%.

**For design:** in `match.ts` keeper quality only reduces the opponent's shot volume. An on-target shot scores with probability quality / 0.40 (as `07` specifies) whoever is in goal, so a keeper's save record is chance. Giving keeper skill a small effect on conversion would make the award measure skill; it changes every match and the written formula, so it is not done.

## Money (8 seeds × 25 seasons, £m per club)
| | Seeds 1–3 before → after | Seeds 11–15 before → after |
|---|---|---|
| Median recurring operating balance per season | −0.1 → 0.0 | −0.1 → 0.0 |
| Median seasons in operating deficit, of 25 | 17 → 15 | 15 → 14 |
| Median total prizes | 4.4 → 4.6 | 4.5 → 4.5 |
| Median total net transfer flow | −0.2 → −0.1 | −0.3 → −0.2 |
| Cash min / median / max at year 25 | 0.3 / 5.9 / 23.8 → −1.1 / 9.2 / 29.3 | −1.2 / 7.0 / 27.0 → −0.7 / 9.1 / 37.7 |
| Median spendable at year 25 | 3.5 → 4.8 | 4.3 → 4.8 |

No tax or cap added. Typical clubs lose money on operations in more than half of seasons and rely on prizes; the typical club also ends at the £4.8m allowance ceiling, so the open question is what to invest in. `npm run longrun` writes `test-output/balance.json`.

## Long careers (seeds 1–3, 25 seasons)
28–32 s each on the build container (includes validating every state); save 3.16–3.28 MB; senior median ability 68–69, p10 58.6–60.4; 12–14 inductions; 0 roster shortages; 0 emergency signings.

## Known gaps and weaknesses
1. No real device, screen reader, large-text or landscape testing. Browser runs never produced an interview decision (unit-tested only) or used the auto-decline toggle.
2. Every save is validated before writing: about 7 ms for 1.2 MB here, unmeasured on a phone.
3. Emergency cover can take a club past 26 seniors, and expiry or retirement can leave the user below 18 (both predate this phase).
4. A plea by your own player changes attachment and attention but no price you face.
5. Old saves caught mid-round-interval may miss a few days of training credit once. Awards already published are not recalculated.
6. Two tabs on an old save can still overwrite each other (not the newer-format case).
7. Balance and enjoyment have had no human play.

## Deviations and defaults
- Academy trial signings are allowed all year.
- "Unexpected benching" frustration applies only to captains.
- Old match ledgers lose shot and duel detail at rollover.
- Keyed random draws (seed + subsystem + id) replace stored stream positions.
- Injuries: 1.2% per appearance (+2% when tired), 8–60 days. Chosen here; `07` sets no rate.
- Transfer plea probability is chosen here; `08` gives the effects only.
- Training focus has no delegation switch: "Balanced" is the delegated choice.

## Specialists
The project agents in `.claude/agents` were still not registered in the session ("Agent type not found"), so each was run as a general-purpose agent told to follow its definition file, with its configured model alias. football-architect (opus): design review. testing-specialist (haiku): `phase11-career`. mobile-ui-developer (sonnet): `e2e` and phone fixes. code-auditor (opus): audit of the finished diff, four of whose items led to fixes. simulation-developer was not used. The lead re-ran checks and reintroduced eight defects to confirm the tests fail.

## Next action
1. Independent re-review of this branch on issue #1.
2. Design decisions: keeper effect on shot conversion; what clubs can spend money on.
