# Trial combination of the four review branches

**For review. Not approved, not merged.** Branch `claude/project-thread-btv59l` joins these onto `claude/awesome-thompson-el0eox` (`3bdeb19`). Save schema 17, rules 12. No balance changes. The four source branches, the development branch and `main` are unchanged.

| Merged in this order | Branch | Head taken |
|---|---|---|
| Automated checks (PR #3) | `claude/project-thread-8xa3eh` | `da36410` |
| Phone screens (PR #2) | `claude/project-thread-546iaj` | `27569d1` |
| Deeper scouting | `claude/project-thread-yvrqht` | `853928a` |
| Matches, tactics, clubs | `claude/project-thread-hsh0dq` | `82d42b8` |

## Recommended merge order

Review each branch on its own, then take them in the order above. If all four are accepted, merge this branch instead: it already holds the conflict resolutions and the fixes below. If one is rejected, rebuild without it. Scouting goes before matches so that the optional `Club.plan` field lands under schema 17 and an older build cannot open such a career and ignore it.

## Clashes and how they were resolved

| Where | Clash | Resolution |
|---|---|---|
| `ui/App.tsx` | History navigation (screens) against the new double-tap reset (scouting) | Both kept. `club-history` added to the check for screens an old history entry may reopen |
| `ui/Player.tsx`, `ui/Pages.tsx` | Scout buttons and the delegation list changed by both | Both kept. The new "Scouting trips" setting has its one-line explanation |
| `sim/commands.ts` | Both changed the command list | `watch`, `pass`, `reopen`, `plan` and `captain` all kept |
| `ui/ClubView.tsx`, `Squad.tsx`, `Club.tsx` | New sections against new column headings and layouts | Both kept. Match orders stay below the bench |
| `ui/Finances.tsx` | Two wordings of the forecast note | The newer match wording, which also names scouting trips |
| `tools/review/known-faults.json` | Lists faults that the screens branch fixes | Emptied |
| Save version | Checks require a save from every earlier version | Recorded a schema 16 save from `3bdeb19` |

## Faults that showed only in combination, fixed here

- A double tap on Play could open a player from the match report. The fault is also in the screens branch.
- A match between two rivals in your league showed player ratings, if opened from a player's page (two-league test world only). Also in the screens branch.
- The cash forecast did not mention staff scouting fees as left out.
- "Ready" was cut off in Squad > Fitness on a 320 pixel phone in GitHub's newer Chromium.
- Game tests did not run the screens, scouting or insight browser suites. They do now.

Added: `tests/trial-merge.test.ts`, the new screens in the tour, the new commands in the random chains, and a double tap on Play in `e2e:screens`.

## For the reviewer to decide

- "Your view and theirs" (scouting) builds its range from public record, which includes rivals' match marks. The screens branch treats rivals' marks as free scouting. Only the range is shown, after a real visit.
- Each branch's own open questions stand: see `SCOUTING.md`, `MATCH_AND_CLUB_UPDATE.md` and `PHONE_SCREENS_REVIEW.md`.
- A forecast that includes staff scouting spend could be added. It was about £4,000 to £90,000 a season against a forecast near £8m in two sampled careers.

## Checks

- Typecheck, unit tests, build, browser suites (`e2e`, two-league, screens, scouting, insight), tour, phone check and random command chains: pass. Game tests and Game review on GitHub (Chromium and WebKit emulation) pass; see the latest run on this branch.
- Long runs: all 22 pass, including the late-career hashes. 20 passed in one full run; the other two (`two-league`, `watching`) hit the 20 minute limit while everything ran at once, and passed when rerun on their own with no limit changed. They ran before the last screen-only fixes.
- One unit test (`phase11-saves`, 5 second limit) timed out once while long runs shared the machine, and passed alone.
- An independent audit looked only at how the branches interact (general-purpose agent with the code-auditor brief, requested model opus): nothing critical or high. Its fixes and the later merges were tested but not audited again.
- Nothing was tried on a real iPhone.
