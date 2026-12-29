# Mobile game review

Run from the repository root with Node 24. Install the game's locked dependencies with `npm ci`, then `npm ci --prefix tools/review`. Review tools have an isolated lockfile and are never bundled with the game.

- `npm test --prefix tools/review` runs 500 generated seasons through the fixture list and league table, comparing every row and the table order with a separate tally. Override FC_SEED to vary coverage. Keep the failure log for the seed and minimized counterexample.
- After `npm run build`, install browsers with `tools/review/node_modules/.bin/playwright install chromium webkit`. Run `node tools/review/phone.mjs --both` for portrait, landscape and return in a single touch session. It opens Club Projects in landscape, cancels and then buys the scouting desk, reloads and checks the stored career. A control fails if it is off screen, clipped or covered. Omit --both for Chromium only. CHROME_PATH optionally selects a system Chromium. These checks emulate mobile layouts. They cannot confirm real iOS behavior.
- `node tools/review/diff.mjs approved.png candidate.png` writes a visual diff and fails on any visible change. Use same-size, same-engine, deterministic captures. Avoid treating live animations as stable baselines.
- A green Game review run does not replace `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e` or `npm run e2e:two-league`.
- Every browser check has a port of its own, so they can run side by side: `e2e` 4173, `phone.mjs` 4174, `tour.mjs` 4178, `visual.mjs` 4176, `e2e:two-league` 4177. `E2E_PORT`, `TOUR_PORT` and `VISUAL_PORT` move them.
- GitHub Actions collects reports and screenshots for seven days on matching pushes. Open the Game review run for that commit and download its artifact. Only files in tools/review/reports from that clean run are packaged. Local reports stay ignored.

## Wider checks

These run in the Game tests workflow, beside the unit tests and both browser suites.

- `node tools/review/chains.mjs` sends random runs of manager commands (40 by default, `FC_RUNS`), nonsense prices included. After each command: a refusal changed nothing, a reload changes nothing and answers the same, cash equals the ledger, every fee is one debit and one credit, squads keep to their limits and past seasons, awards and results stand. With 40 runs or more it also fails if some kind of command was never once accepted. A failure prints a shortened failing chain and a `FC_SEED=… FC_PATH=…` line that replays it exactly. `reports/chains.json` lists its commands.
- `node tools/review/tour.mjs` (after a build; `--both` adds WebKit) opens every screen at 320×568, 430×932 and 740×360 in a career of a dozen seasons. It fails on overflow, cut, split or broken text, and controls that are small, covered or out of reach. It then follows scouting to the shortlist, training focus, contracts, an offer, a match, retirement and honours, and every recorded old save imported through Settings, checking the stored career after a reload. `careers.mjs` finds the careers by what they contain, so no seed is pinned.
- `known-faults.json` holds screen faults already reported and not yet fixed. They are printed on each run. An entry that stops happening fails the check until it is removed, unless it is marked `sometimes` because it depends on the browser build. Do not add one to get past a new fault without reporting it.
- `node tools/review/visual.mjs [commit]` builds an accepted commit (`visual-reference.json`) and photographs the same nine screens from it and from the current build, twice each, in one browser. It writes before, after and diff pictures to `reports/visual`. It only reports; `--gate` makes a difference fail and waits for the reviewer's agreement. Move the reference only when the changed screens have been accepted.
- `node tools/review/record-save.mjs <commit>` records a save with the build that wrote it, for `tests/old-saves.test.ts`. Run it on the last commit before a save version changes; that test fails until every earlier version has one. Recorded files are never replaced.
- `tests/soak.longrun.ts` plays 100 seasons and writes `test-output/soak-<seed>.json`. By hand only: `npm run longrun` includes it and takes about ten minutes longer for it. Nothing in it is a balance target.

## Football benchmark

The benchmark is run by hand only. It is not part of GitHub Actions, because logs and artifacts of a public repository can be read by others.

Run `node tools/review/benchmark.mjs` for 10 deterministic domestic seasons against 48 group-stage matches from the 2022 World Cup. Supply a local path to the StatsBomb 43/106 matches JSON as the first argument for offline use. The reference file is pinned to [StatsBomb Open Data](https://github.com/hudl/open-data/tree/4b73468fc5b0f1950f9f66fada70ad3a4f9327cb). No records are vendored. Keep results private and review StatsBomb attribution, logo and licensing requirements before sharing. Tournament results are a small, different population. No pass threshold or balance change follows from a difference. A network or benchmark failure does not affect the other checks.

Generated cases exercise real schedule and standings functions with synthetic scores and random round cutoffs. Keep existing full career and long-run tests.
