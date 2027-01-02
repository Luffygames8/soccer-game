# Trial combination of the four review branches

**For review. Not approved, not merged.** Branch `claude/project-thread-btv59l` joins these onto `claude/awesome-thompson-el0eox` (`3bdeb19`). The first combination was save schema 17, rules 12; the branch is now schema 18, rules 13 (the offer trial below). No approved balance changes. The four source branches, the development branch and `main` are unchanged.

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

## After the first review (29 December)

Merged since `143aa86`: checks `874a747`, phone screens `3588d2d`, scouting `75934e8`, matches and clubs `9e604b3`.

**Saving.** A reload straight after a change lost it (7 of 40 tries), because the write waited for a read before putting. A change is now parked under `pending:<save version>` and committed at once, then made current in a second transaction that reads first. Opening a career finishes a parked change. A save or parked change from a newer version of the game is never written over. The screen marks the latest change pending, saved or failed, with "Try again". `tools/review/saves.mjs` passes in Chromium and WebKit; 100 immediate reloads lost nothing.

**A second quick change (fix of 2027-01-01, `f66b217`).** In careers of 30 to 60 seasons, WebKit lost the second of two quick changes on an immediate reload (18 of 18): its parking write waited behind the first change's second transaction. A later change now stops that transaction, parks at once, and records the stopped change as the previous save. On `f66b217` nothing was lost in 36 untraced and 36 traced tries over both engines. No save or rules version change. Two limits: if the page leaves after the later change is parked and before it is made current, the previous save is the last one that was current, not the stopped change; and a browser killed before a save finishes can still drop that change, which is not marked saved (WebKit kept 11 of 18 in that run, 12 of 18 before the fix).

**What a reload can still drop.** A later CI run lost one of six quick changes in Chromium at 60 seasons, and 40-try local runs reproduced it. The newest choice was on screen in every loss, so no tap was missed. A single change was lost too (1 of 40), and the code from before the fix lost 3 of 40, so this is not caused by stopping the earlier save: a browser may drop a write that is still under way when the page is reloaded. It is never shown as saved. Splitting the parked text into small records did not clearly help in a standalone test (1 against 2 lost in 200). Closing it would need the change itself written synchronously at the tap and replayed on opening, which is a storage design change and is not made.

**Two tabs.** A tab whose view of the save is out of date is now refused with "Another tab has saved this career" instead of writing over it. A parked change also records which save it was made on (a mark worked out from the whole text of that save, not a revision number, so it also catches a save made by a tab running an older build), so a stale tab reloaded before it was refused does not bring its change back; the next opening keeps the other save and says so. A change parked by an older build says nothing of what it was made on and is recovered as before, even from a stale tab; no such build has been released. Also left: if two tabs park before either saves and the first page is then closed, the second parked change is the one recovered, and the first, never shown as saved, is lost without a notice.

**Recruitment offers, verified, not changed.** An offer for your player opens at the buyer's lower limit, so sometimes there is no room to counter and any counter ends the deal: 7 of 18 offers in 80 sampled first seasons. The design handoff asks for a paired trial of 90 to 95% openings; that changes rules and has not been done.

## After the review of `57ff6ab` (29 December)

Both findings reproduced as failing tests first, then fixed.

- **High:** a change parked by an older version could become current over a later build's save. A parked change is now recovered only if its version is at least that of the current save and backup. An equal version or a genuine upgrade is still finished.
- **Medium:** the recovery download left parked changes out. It now includes each one, with or without a current save.
- **Also:** a recovered change still waiting to be written now reads as not saved, with "Try again", never "Saved". The unversioned `pending` of the earlier trial builds is recovered only when it is further on than the current save.
- **Intentional screen difference:** in that one case the save line shows the failure where it used to show "Saved". No reference image was changed.

Still open, found by the independent audit (`code-auditor`, requested model opus), all older than this fix:

- Two open tabs of one version: the last writer wins.
- A rules change without a save version change would let an older page discard a newer parked change. No build so far has done that.

## Offer trial and fee limit (rules 13, schema 18; 29 December)

From the recruitment handoff. A paired trial, not an approved balance change. Old careers keep rules 12 until their season ends.

- Computer offers for the manager's player open at 90–95% of the most the buyer would pay. The manager asks for 8% more (was 15%), so the ask can succeed or fail. The ask is rounded up to the next £100. The 8% and the rounding are the builder's choice.
- An offer held up by the least a serious offer can be is marked firm and cannot be countered. Accepting rechecks what the buyer can afford and says why if it falls through.
- Computer clubs keep a youngster's development cost within their transfer fee limit. Signings needed to field a legal squad are exempt, including two cases where a free player might also have done (`planning.ts` gap loop, `season.ts` cover when illegal). The manager's spending is not limited.
- **Paired measurement** (`tests/offers.longrun.ts`, 40 seeds, 3 seasons, the manager asks whenever allowed). Each arm holds its rules for whole careers, rollover included, and every completed sale is matched to both ledger entries. Totals, rules 12 then 13; "seeds" counts those where rules 13 was higher / lower.

| | Rules 12 | Rules 13 | Seeds |
| --- | --- | --- | --- |
| Offers / firm | 293 / 0 | 255 / 31 | 5 / 19 (offers) |
| Asked / completed / failed / outstanding | 293 / 0 / 293 / 0 | 223 / 103 / 120 / 0 | 37 / 0 (completed) |
| Manager's sale income | £0 | £150.2m | 37 / 0 |
| Computer development signings (spend) | 509 (£14.6m) | 498 (£14.3m) | 8 / 12 |
| Computer club cash at the end | £2,720m | £2,549m | 0 / 37 |
| Computer senior players / keepers | 6,822 / 738 | 6,854 / 740 | 11 / 8 (keepers) |
| Computer youth league minutes (21 and under) | 2,196,465 | 2,220,975 | 25 / 12 |

- Under rules 13, 223 offers were countered and 103 of those agreed. One offer was no longer open when the manager came to counter it, which accounts for 255 less 31 firm less 223. The two arms use the same strategy under different rules; accepting was not compared with asking.
- The rules 12 parity hashes matched with the rules held at 12; the file was then re-recorded for rules 13.

- **Long runs:** see Checks below.

**The computer world over 20 seasons** (`tests/rules-world.longrun.ts`, 8 seeds, the manager declines every offer). Rules 12 and 13 gave the same keepers, youth minutes, debt and cash at seasons 1, 5, 10 and 20: with no sale to the manager's buyers and no computer club stretched, neither change ever bit. Senior keepers per computer club rise 2.34, 2.82, 3.25, 3.88 (31 of 56 club-careers hold four or more at season 20, at most seven), the known open issue under both. No computer club in debt. Youth minutes 20,003 in season 1 and 11,514 in season 20. Save size 0.73, 1.26, 1.87, 3.09 MB. Twenty seasons is too short to reach the long-career debt recorded in the debt investigation.

The scouting comparison (`docs/SCOUTING.md`) and the public-comparison wording (`docs/MATCH_AND_CLUB_UPDATE.md`) from their threads are merged here.

## For the reviewer to decide

- Settled after review: "Your view and theirs" no longer uses rivals' match marks. See `MATCH_AND_CLUB_UPDATE.md`.
- Each branch's own open questions stand: see `SCOUTING.md`, `MATCH_AND_CLUB_UPDATE.md` and `PHONE_SCREENS_REVIEW.md`.
- Settled after review: Finances shows what staff scouting may cost as a separate guess, outside the forecast.

## Checks

- Typecheck, unit tests (old saves from every version included), build, all browser suites, tour, phone check and random command chains: pass. Game tests, Game review and Phone screens run on GitHub (Chromium and WebKit emulation); see the latest run on this branch.
- Earlier, before rules 13 (historical, not evidence for the current build): every long run passed at `1f5796a`.
- **Final evidence** (`src/` identical from `d9d4e24` to `99f8d4a`): at `ac6880b`, 630 unit tests (1 opt-in skipped, old saves included) and every long-run file passed with its default seeds, `two-league`, `watching`, `offers`, `rules-world` and `debt` included; `debt` seed 32 was run again on its own after a session time limit cut the first run short. At `99f8d4a`, `keeper-trace` and `late-world` passed, and with the rules held at 12 the original single-league and late-career parity files from `64cf8a7` matched (only the schema label edited).
- An independent audit of the save change (`code-auditor`, requested model opus) found two rare ways to replace a newer save; the design was then changed, and the checks work tested and read the final form. The other corrections were audited, or not, as their own branches describe.
- Nothing was tried on a real iPhone or in Safari itself.
