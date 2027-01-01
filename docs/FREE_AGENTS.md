# Players without a club (rules 14, schema 19)

**Awaiting review. Not approved or merged.** Branch `claude/project-thread-hsh0dq`, on top of the trial combination `1161f82`. The owner asked for a solution rather than more measurement, so this was built before the design came back from review. It is one change on its own branch and can be dropped whole.

## What was wrong
- **The academy record was ignored.** A club judging a released graduate had only his age to go on, so every one of a given age looked alike. Across 3,864 of them clubs' estimates had no relation to real ability (correlation 0.06). The average was right: the 14 points taken off for having no club were fair to the typical man and about 16 too harsh on a good one.
- **Evidence lost its value on release.** The same man with the same record was rated 14 points lower the day after he was let go.
- **Nobody looked for a backup.** A club's needs follow its first choice in each position only.
- **The manager had no list.** No screen showed players without a club.

## What changed
| Change | Where |
|---|---|
| Clubs count academy matches and average mark from the last three completed seasons. The more matches, and the better the club's recruitment staff, the more it counts. It is worth the same with or without a club, and reduces the penalty for having none. Senior minutes still take over as they come | `evidence.ts` `academyRecord`, `record`; `ACADEMY_RECORD` |
| On its second business day of a window, a club that did nothing else that day may sign one backup from players without a club: where its second choice is missing or 10 or more behind the first. It needs fewer than 24 seniors, money to spare, and a man it rates 50 or more and better than what it has. Keepers only while it has no third | `recruit.ts` `backupNeeds`, `signBackup`; `RECRUIT.backup` |
| If you had a file on a player without a club and a rival signs him in a window, you are told | `recruit.ts` `approach` |
| Scout has a **Released** tab | `released.ts`, `ui/Released.tsx` |

Unchanged: two seasons without a club before a player leaves the game, the trial pool, wages, fees, the manager's own staff and the two-league test world's closed borders. Careers under rules 13 finish their season as they were.

## The Released list
It holds a player without a club only for a reason the manager could know: he was at your club, you have a report, you shortlisted him, he was among the ten academy leaders published last season, he played senior football in the last two seasons, or your scouting desk covers his region. That was 14 to 25 names out of about 90 in two sample careers once a desk was built, and a quarter to a half of the better ones. The rest stay unknown.

Each row gives age, position, last club, matches, goals and your own estimate if you have one. It is ordered by age, never by quality. No match marks, and nothing about what rivals think. Tap one to watch him at the usual cost or to offer terms. Rivals can move first.

A rival's search for a backup is not shown, because it would give away how far its second choice is behind. Only the signing is, as cover.

## Measured
`tests/free-agents.longrun.ts`, `createCareer` seeds 1-8, 20 seasons, seven computer clubs, rules 13 against 14. Numbers in the rules were fixed on seeds 11-18 first.

| | Rules 13 | Rules 14 |
|---|---|---|
| Clubs' estimates of released graduates who never played: average miss | 7.2 | 3.3 |
| - correlation with real ability | 0.06 | 0.91 |
| - of those really 58 or better (199): average error | -15.7 | -5.4 |
| Graduates really 58 or better, released by season 18: found a club | 4 of 170 | 56 of 157 |
| - played 900 or more minutes afterwards | 3 | 35 |
| Graduates really under 45: found a club | 19 of 1,641 | 8 of 1,659 |
| All signings of released players by computer clubs, of them backups | 185, 0 | 318, 159 |

The estimates in the first four rows are the average of seven clubs on the same men. One club alone is less sure.

Side effects per world, rules 14 less rules 13, with twice the standard error across eight seeds:

| | Difference | Give or take |
|---|---|---|
| Seniors a club | +0.12 | 0.16 |
| Clubs with four or more keepers (of seven) | -0.08 | 0.30 |
| Minutes for players of 21 or under, a season | +109 | 383 |
| Average of a club's best 14 | +0.15 | 0.07 |

No computer club was in debt at a season start under rules 14; one was, once, under rules 13. Emergency signings: 2 under rules 14, 1 under rules 13. The manager was never in debt in either.

## Limits
- About two in three good released graduates still find no club. Places are few and that seemed right to leave.
- Unsigned players with neither academy nor senior matches are judged as before, by age alone.
- It does not fix clubs holding four or more keepers. That is the renewal trial in `docs/KEEPER_INVESTIGATION.md`.
- Whether the manager's list is too generous, or the desk too strong on it, needs someone to play it.
