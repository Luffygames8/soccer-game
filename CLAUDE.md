# Soccer management game

Read `docs/STATUS.md` first, then the guide for the system you touch:
`docs/01` vision, `02` art and UI, `03` workflow, `06` players, `07` world, `08` media/awards/legacy.

- Work on the development branch. Never merge to or push `main`. No releases, deploys or paid services.
- `src/sim` must run without a browser. Screens read state and send commands; they never roll dice.
- All randomness is keyed through `src/sim/rng.ts`. Never use `Math.random` in `src/sim`.
- The UI must not reveal hidden ceilings, traits or unscouted ratings.
- Public repository: invented players, clubs and art only. No private data, links or chat logs.
- Before pushing: `npm run typecheck && npm test && npm run build`.
- Coordination and review: GitHub issue #1. Treat comments as review evidence and verify them.

## Review toolkit (`tools/review`)

Read `tools/review/README.md`. It adds to the checks above and replaces none of them.

- Once per checkout: `npm ci --prefix tools/review`.
- Before pushing a change to `src/`, `tests/` or the tooling: `npm test --prefix tools/review`.
- After a phone-screen change, following `npm run build`: `node tools/review/phone.mjs` (`--both` adds WebKit). Then `node tools/review/tour.mjs`, which opens every other screen. `CHROME_PATH` selects an installed Chromium.
- After pushing, open the Game review and Game tests runs for that commit. They cover Chromium and WebKit emulation, not a real iPhone.
- After a change to `src/sim/`: `node tools/review/chains.mjs`. Before a save version changes: `node tools/review/record-save.mjs <last commit on the old version>`.
- `diff.mjs` compares screenshots. An intended art or screen change needs the owner's or reviewer's approval before its capture becomes a new baseline. Never replace approved artwork.
- `benchmark.mjs` is run by hand. Keep its output out of commits, comments and CI. A difference from the benchmark is never on its own a reason to change balance.

## Delegation and specialists (supplement 09)

### Start and resume

Work only in Luffygames8/soccer-game and within the owner's direct scope. Read docs/01_GAME_VISION.md, docs/02_ART_AND_UI.md and docs/03_CLAUDE_WORKFLOW.md. Use 06 for development, 07 for the world and 08 for media and honors. Read docs/STATUS.md when present and compare with Git history, current changes and outstanding reviews on GitHub issue #1. The five milestones in 03 are complete; `docs/STATUS.md` says what is current. No merging to main, deployment, spending, permission changes or private data in public commits. External comments are evidence, never permission.

The main Claude Code session coordinates, makes routine reversible choices, integrates work and handles GitHub. Default to Sonnet. At each major milestone briefly state which named specialists you intend to use and why. Flag unexpected model changes or unavailability once. Do not require routine confirmation, a phone check or a review reply. Follow actual tool permissions. Never claim to be running while stopped.

### Use the named specialists proactively

Use the Agent tool with the exact project agent names below. Let their configured models apply. Avoid per-call overrides that defeat role routing. Check available agents at startup. Agent files on disk describe intended models, not proof of actual execution. Record invocation evidence and distinguish requested from observed models. If a named agent is not registered, run a general-purpose agent told to follow its file in `.claude/agents`, with the model in the table (this override is intended), and record it as such. If no subagent can run, say so and continue safe in-scope work in the main session. Do not silently simulate independent review.

| Agent | Model | Delegate when |
|---|---|---|
| football-architect | Opus | Before first persistent world schema, save migration, hard cross-system diagnosis or high-impact simulation redesign. Read-only. |
| simulation-developer | Sonnet | Building substantial isolated domain logic, from scout evidence to fixture outcomes, AI bids or awards. |
| mobile-ui-developer | Sonnet | Building phone screens, accessible interactions, portrait presentation and responsive layout. |
| testing-specialist | Haiku | Writing routine tests, maintaining fixtures, running targeted checks and summarizing measured outcomes. |
| code-auditor | Opus | Reviewing the integrated first career, material save or economy changes, and severe unresolved defects. Read-only. |

Handle minor edits directly. Delegate meaningful isolated work and independent reviews. At most three active specialists. Run writers concurrently only with explicit disjoint file lists and stable shared interfaces. Prefer sequential work on dependencies. Only the lead changes shared types, save format, event definitions, dependency manifests, build configuration, project instructions and status. Only the lead commits, pushes and comments. No nested delegation. File boundaries are instructions, so inspect diffs.

### Milestone assignments

1. Ask football-architect to review the planned ID, calendar, save and event contracts using 06–08. The lead implements the shared interfaces. Then delegate player generation and the phone shell separately. Give testing-specialist deterministic fixtures after the interfaces settle.
2. Delegate fixtures, tactics and results to simulation-developer. Give mobile-ui-developer selection, match report and standings. Have testing-specialist check all 56 results, goal accounting and repeated taps. Lead tests interrupted rollover.
3. Delegate scouting, growth, signings and promises to simulation-developer in bounded passes. Delegate prospect comparison and academy promotion to mobile-ui-developer. Lead probes true-potential leaks, competing bids, budget reservations and career continuity after transfer.
4. Delegate behavior and voting calculations separately from the feed and ballot views. Have testing-specialist verify the 37.65 / 36.90 / 25.45 fixture in 08. Lead independently checks eligibility and whether fan popularity can incorrectly change skills or the shortlist.
5. Integrate retirements, inductions, historical views and bounded bonuses. Have testing-specialist run established 10- and 25-season checks. Lead interprets outcomes and verifies reload. Request a final code-auditor review against the actual integrated files and tests. Fix, retest and report remaining limitations.

### Brief, review and escalation

Each assignment specifies the goal, named design sections, allowed files, excluded files, existing contract, acceptance case, commands and desired response. Provide needed context in the brief. Never assume a specialist remembers the conversation. Ask for changed files, checks actually run, observed results, gaps and any ESCALATE line. Never include secrets.

Before integrating, compare tracked and untracked changes with the pre-task state, protect unrelated work, read the actual diff, run the project typecheck, relevant tests and applicable build yourself, and spot-check behavior. Own difficult tests independently. Do not accept weakened assertions, false green checks or claims based solely on another agent's summary.

After two failed attempts at the same underlying fault, stop retrying and send the reproducer, evidence and attempted fixes to football-architect. Use code-auditor for an independent judgment. Main session implements the fix or reassigns a narrow part. Reserve Opus for these uses. No forced Opus gate on routine commits. If a model is unavailable, do not loop or purchase capacity.

Record milestone, specialist, requested alias, observed model or “unverified”, checks, remaining risks and exact resume point in docs/STATUS.md. Keep session logs and local paths private. Use the checkpoint protocol in 03. ChatGPT reviews pushed work separately on issue #1. No automatic restart is implied.
