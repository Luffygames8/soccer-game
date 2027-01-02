# Players without a club (rules 14, schema 19)

**Awaiting review. Not approved or merged.** Branch `claude/project-thread-hsh0dq`, on top of the trial combination `1161f82`. The owner asked for a solution rather than more measurement, so this was built before the design came back from review. It is one change on its own branch and can be dropped whole.

## What was wrong
- **The academy record was ignored.** A club judging a released graduate had only his age to go on, so every one of a given age looked alike. Across 3,880 of them a club’s estimate had no relation to real ability (correlation 0.03). The average was right: the 14 points taken off for having no club were fair to the typical man and about 16 too harsh on a good one.
- **Evidence lost its value on release.** The same man with the same record was rated 14 points lower the day after he was let go.
- **Nobody looked for a backup.** A club's needs follow its first choice in each position only.
- **The manager had no list.** No screen showed players without a club.

## What changed
| Change | Where |
|---|---|
| Clubs count academy matches and average mark from the last three completed seasons and the one under way. The more matches, and the better the club's recruitment staff, the more it counts. It is worth the same with or without a club, and reduces the penalty for having none. Senior minutes still take over as they come | `evidence.ts` `academyRecord`, `record`; `ACADEMY_RECORD` |
| On its second business day of a window, a club that did nothing else that day may sign one backup from players without a club: where its second choice is missing or 10 or more behind the first. It needs fewer than 24 seniors, money to spare, and a man it rates 50 or more and better than what it has. Keepers only while it has no third | `recruit.ts` `backupNeeds`, `signBackup`; `RECRUIT.backup` |
| If you had a file on a player without a club and a rival signs him in a window, you are told | `recruit.ts` `approach` |
| Scout has a **Released** tab | `released.ts`, `ui/Released.tsx` |

Unchanged: two seasons without a club before a player leaves the game, the trial pool, wages, fees, the manager's own staff and the two-league test world's closed borders. Careers under rules 13 finish their season as they were.

## The Released list
It holds a player without a club only for a reason the manager could know: he was at your club, you have a report, you shortlisted him, he was among the ten academy leaders published last season, he played senior football in the last two seasons, or your scouting desk covers his region. That was 14 to 25 names out of about 90 in two sample careers once a desk was built, and a quarter to a half of the better ones. The rest stay unknown.

Each row gives age, position, last club, matches, goals and your own estimate if you have one. It is ordered by age, never by quality. No match marks, and nothing about what rivals think. Tap one to watch him at the usual cost or to offer terms. Rivals can move first.

A rival's search for a backup is not shown, because it would give away how far its second choice is behind. Only the signing is, as “Signed for cover”.

## Measured
`tests/free-agents.longrun.ts` then `node scripts/free-agents.mjs`: seeds 1-8, 20 seasons, seven computer clubs, rules 13 against 14. Numbers in the rules were fixed on seeds 11-18 first and not touched since.

Releases are read from the game's record of moves, so a man signed again the same summer counts. Everyone is followed for three seasons after his release. Those released too late for that are left out of the table and counted by the script. An earlier version of this page missed same-summer signings and followed men for unequal times; its figures (4 of 170 against 56 of 157) are withdrawn.

| Released, then followed for three seasons | Rules 13 | Rules 14 |
|---|---|---|
| Graduates really 58 or better: found a club | 7 of 167 (4%) | 96 of 197 (49%) |
| - the same summer | 3 | 45 |
| - 900 minutes over the three seasons | 5 | 49 |
| - 900 minutes in one season | 4 | 30 |
| Graduates 50 to 58: found a club | 8 of 925 (1%) | 145 of 976 (15%) |
| Graduates under 50: found a club | 30 of 2,210 (1%) | 31 of 2,247 (1%) |
| Had played senior football: found a club | 129 of 1,491 (9%) | 97 of 1,469 (7%) |
| Neither: found a club | 37 of 317 (12%) | 28 of 312 (9%) |

"Graduate" means no senior minutes and eight or more academy matches in the season of release and the two before. A club's evidence reaches one season further back, so the two counts are kept apart. By seed, 9 to 15 good graduates found a club under rules 14 and none to two under rules 13. Some of the new places came from players who had senior experience.

**How well one club judges** the same 3,880 graduates on the day before release, each as if just let go (23,757 judgements):

| | Rules 13 | Rules 14 |
|---|---|---|
| Average miss | 7.6 | 3.5 |
| Correlation with real ability | 0.03 | 0.89 |
| Really under 50, rated 50 or more | 9.9% | 4.4% |
| Really 58 or better, rated under 50 | 86.8% | 4.4% |
| How far apart clubs are on one man (standard deviation) | 2.7 | 1.1 |

- **By academy matches:** correlation 0.85 for 8 to 14 and 0.91 for 29 to 42.
- **By position:** 0.89 to 0.91. Keepers are marked about 1 point low, so 14% of good ones are rated under 50.
- **By recruitment quality:** 0.89 for the weakest third, 0.90 for the best. Staff quality makes almost no difference.
- **What release alone costs,** same man, day and evidence: 14.1 points under rules 13, 3.5 under rules 14. For men who have played senior football it is unchanged, about 9.

Side effects per world, rules 14 less rules 13, with twice the standard error across eight seeds:

| | Difference | Give or take |
|---|---|---|
| Seniors a club | +0.12 | 0.16 |
| Clubs with four or more keepers (of seven) | -0.08 | 0.30 |
| Minutes for players of 21 or under, a season | +109 | 383 |
| Average of a club's best 14 | +0.15 | 0.07 |

Every club's ledger added up at every season end in both arms. No computer club was in debt at a season start under rules 14; one was, once, under rules 13. Emergency signings: 2 and 1. The manager was never in debt in either.

## Open before adoption
- **Clubs now read academy players too well and too alike.** One club is nearly as sure as seven together, and a poor recruitment department nearly as good as the best. An average academy mark follows real ability closely, and clubs see it exactly. The trial below answers this. It awaits a decision.
- About half of the good graduates still find no club within three seasons.
- Unsigned players with neither academy nor senior matches are judged as before, by age alone.
- It does not fix clubs holding four or more keepers. That is the renewal trial in `docs/KEEPER_INVESTIGATION.md`.
- Whether the manager's list is too generous, or the desk too strong on it, needs someone to play it.

## Trial: clubs misread academy records (not in the game)
`vitest.misread-trial.config.ts` changes a copy of `evidence.ts` in memory; `src/` is as it was. It uses the standing opinion each club already holds of each man, so there is no second one. That opinion moves the estimate further when staff are weaker, matches fewer and the academy record counts for more, and not at all after 900 senior minutes. It is the same with or without a club and after a reload. What the manager sees does not change.

More matches never make a club less sure of what a record says, but they do make the record count for more. So the whole move grows up to 14 matches and shrinks after: at most 4.8 points at 8 matches, 6.5 at 14 and 5.4 at 42 for the weakest staff.

**Kept as a candidate by the review (8290030196): not in the game, and rules 14 is not to be changed in place for it.** Strength 12 was fixed and committed from seeds 11-18 before the others were run. It was chosen so that clubs disagree about one man as much as under rules 13 (2.7 points), not for any rate of mistakes. Seeds 1-8 are for continuity and 101-108 had never been used.

| One club's judgement, same men | Rules 14, seeds 1-8 | Trial, 1-8 | Rules 14, 101-108 | Trial, 101-108 |
|---|---|---|---|---|
| Disagreement about one man | 1.1 | 2.8 | 1.1 | 2.7 |
| Correlation: weaker / better staff | 0.89 / 0.90 | 0.75 / 0.86 | 0.88 / 0.90 | 0.74 / 0.86 |
| Really under 50, rated 50 or more | 4.6% | 8.5% | 4.7% | 8.5% |
| Of those rated 50 or more, really under 50 | 12.1% | 20.7% | 12.1% | 20.1% |
| Really 58 or better, rated under 50 | 3.9% | 8.3% | 5.0% | 10.9% |
| - weaker / better staff | 5.1% / 3.5% | 12.1% / 4.7% | 5.8% / 4.6% | 20.0% / 6.4% |

| Trial less rules 14, per career, give or take twice the standard error | Seeds 1-8 | Seeds 101-108 |
|---|---|---|
| Graduates 58 or better who found a club, points | -5.7 ± 8.5 | -1.8 ± 8.2 |
| Graduates 50 to 58 who found a club, points | +4.6 ± 1.2 | +3.6 ± 3.2 |
| Graduates under 50 who found a club, points | +1.4 ± 0.7 | 0.0 ± 0.9 |
| Had played senior football and found a club, points | +0.3 ± 1.3 | -1.1 ± 1.7 |
| Of graduates signed, really under 50, points | +8.1 ± 5.1 | -0.9 ± 5.1 |
| Minutes for players of 21 or under, a season | +759 ± 384 | +272 ± 436 |
| Average of a club's best 14 | -0.13 ± 0.11 | -0.02 ± 0.12 |

The change in judgement came out the same on both sets. Of the effects on the world only the small rise for graduates of 50 to 58 did. More bad signings, more minutes for the young and a slightly weaker best 14 showed on seeds 1-8 and were not confirmed. Ledgers add up everywhere and no club was in debt. `node scripts/misread.mjs compare 1,2,...` prints every seed.

## Older careers
- `tests/parity.test.ts` plays ordinary careers under rules 14 and again with rules held at 13, the second against the hashes the rules 13 build recorded. `RULES=13` does the same for `tests/parity-late.longrun.ts` (25 seasons, one league and two).
- `tests/legacy-lane-13.test.ts` plays a schema 18 save out match by match against hashes made by the build that wrote it.
