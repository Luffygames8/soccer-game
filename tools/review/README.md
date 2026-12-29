# Mobile game review

Run from the repository root with Node 24. Install the game's locked dependencies with `npm ci`, then `npm ci --prefix tools/review`. Review tools have an isolated lockfile and are never bundled with the game.

- `npm test --prefix tools/review` runs 500 generated seasons through the fixture list and league table, comparing every row and the table order with a separate tally. Override FC_SEED to vary coverage. Keep the failure log for the seed and minimized counterexample.
- After `npm run build`, install browsers with `tools/review/node_modules/.bin/playwright install chromium webkit`. Run `node tools/review/phone.mjs --both` for portrait, landscape and return in a single touch session. It opens Club Projects in landscape, cancels and then buys the scouting desk, reloads and checks the stored career. A control fails if it is off screen, clipped or covered. Omit --both for Chromium only. CHROME_PATH optionally selects a system Chromium. These checks emulate mobile layouts. They cannot confirm real iOS behavior.
- `node tools/review/diff.mjs approved.png candidate.png` writes a visual diff and fails on any visible change. Use same-size, same-engine, deterministic captures. Avoid treating live animations as stable baselines.
- A green Game review run does not replace `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e` or `npm run e2e:two-league`.
- The phone check and `npm run e2e:two-league` share port 4174, so run them one after the other.
- GitHub Actions collects reports and screenshots for seven days on matching pushes. Open the Game review run for that commit and download its artifact. Only files in tools/review/reports from that clean run are packaged. Local reports stay ignored.

## Football benchmark

The benchmark is run by hand only. It is not part of GitHub Actions, because logs and artifacts of a public repository can be read by others.

Run `node tools/review/benchmark.mjs` for 10 deterministic domestic seasons against 48 group-stage matches from the 2022 World Cup. Supply a local path to the StatsBomb 43/106 matches JSON as the first argument for offline use. The reference file is pinned to [StatsBomb Open Data](https://github.com/hudl/open-data/tree/4b73468fc5b0f1950f9f66fada70ad3a4f9327cb). No records are vendored. Keep results private and review StatsBomb attribution, logo and licensing requirements before sharing. Tournament results are a small, different population. No pass threshold or balance change follows from a difference. A network or benchmark failure does not affect the other checks.

Generated cases exercise real schedule and standings functions with synthetic scores and random round cutoffs. Keep existing full career and long-run tests.
