# Status

**Branch** `claude/nifty-dirac-2d5yn5` · **Save schema** 1 · **Rules version** 1 · `main` untouched.

## State
All five milestones of `03` are implemented and pass the checks below. Not independently reviewed yet.

| Check | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | pass |
| Unit and scenario tests | `npm test` | 37 pass |
| Build | `npm run build` | pass |
| Browser, 375×812 recruit path and 430×932 decline path | `npm run e2e` | pass: signing, debut, report, reload, season two, offline reload, overflow and clipping, fixture induction |
| 10 and 25 seasons, seeds 1–3 | `npm run longrun` | pass; table below |

## Long careers (measured, not balance approval)
Node 22.24.0, linux x64, Xeon 2.10 GHz, 4 cores. Runtime includes a reload-every-season twin for the first 10 seasons, which stayed byte-identical.

| Seed | Seasons | Runtime s | Save MB | People | Senior p10/median/p90/max | Champions | Inductions (user) | Emergency | Shortages |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 10 | 12.2 | 1.63 | 667 | 62.6/69.5/77.9/96.8 | ashford 3, kingsport 2, marlow 2, coldharbour 1, westbridge 1, harrowmere 1 | 0 (0) | 0 | 0 |
| 1 | 25 | 28.3 | 3.21 | 1252 | 59.9/67.8/79.2/87.4 | ashford 6, marlow 5, kingsport 3, coldharbour 3, westbridge 3, harrowmere 2, oakfield 2, stonewell 1 | 10 (2) | 0 | 0 |
| 2 | 10 | 12.0 | 1.63 | 663 | 62.7/70.6/77.5/89.1 | kingsport 4, ashford 2, westbridge 2, harrowmere 1, oakfield 1 | 0 (0) | 0 | 0 |
| 2 | 25 | 28.4 | 3.16 | 1255 | 61.7/70.6/79.3/86.8 | kingsport 6, westbridge 6, ashford 5, marlow 4, harrowmere 2, oakfield 1, coldharbour 1 | 12 (4) | 0 | 0 |
| 3 | 10 | 12.3 | 1.66 | 668 | 61.1/67.7/77.4/87.4 | kingsport 4, harrowmere 2, oakfield 1, coldharbour 1, ashford 1, marlow 1 | 2 (0) | 0 | 0 |
| 3 | 25 | 29.0 | 3.24 | 1262 | 61.8/70.6/79.6/91.6 | harrowmere 7, kingsport 5, oakfield 3, coldharbour 3, ashford 3, westbridge 2, marlow 1, stonewell 1 | 11 (0) | 1 | 0 |

## Known weaknesses
1. **Keepers dominate the league award**: 7, 14 and 10 of 25 winners across the three seeds. With about eight eligible keepers, the `08` percentile formula gives the best one very high merit. Needs a design decision; not tuned here.
2. **Cash accumulates** unevenly (0.3m to 24m after 25 seasons). Nothing yet to spend it on.
3. Save grows about 70 KB a season. Longer horizons (50/100/250) are untested.
4. Balance (difficulty, injury rate, transfer volume, enjoyment) has had no human play.
5. No real device, screen reader, large-text or landscape testing.

## Deviations and defaults
- Out-of-window senior **trial** signings are refused rather than queued (bids between clubs are queued).
- Academy trial signings are allowed all year.
- The "public transfer plea" story in `08` is not built.
- "Unexpected benching" frustration applies only to captains.
- Compare and attributes show the same skill set for estimates and known values, never a hidden one.
- Old match ledgers lose shot and duel detail at rollover; season totals, scores and milestones stay.
- Keyed random draws (seed + subsystem + id) replace stored stream positions.
- Injuries: 1.2% per appearance (+2% when tired), 8–60 days. Chosen here; `07` sets no rate.
- "Two rolling four-round measures" in `06` is read as the senior-minutes and youth fractions over the last four rounds.
- Fonts are bundled from the OFL `@fontsource` packages.
- Training focus has no delegation switch: "Balanced" is the delegated choice.

## Specialists (supplement 09)
Installed in `.claude/`. Configured: football-architect opus, code-auditor opus, simulation-developer sonnet, mobile-ui-developer sonnet, testing-specialist haiku; main default sonnet.
**Observed models: unverified.** The files were added mid-session and calling them returned "Agent type not found", so all work so far was done in the main session. No independent audit has run.

## Next action
1. In a new session on this branch, confirm the five agents are listed, then run `code-auditor` on `src/` and `tests/` and `football-architect` on the ID, calendar, save and event contracts.
2. `python3 .claude/scripts/agent-models.py <session dir>` to record observed models.
3. Read issue #1 for reviews; verify each finding and add a regression test.
4. Decide the keeper-award and cash questions.
