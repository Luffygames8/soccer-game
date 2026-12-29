# Proposal: scouting expansion

**Status: proposal only. Not approved, not started.** It follows the rival recruitment milestone (see `STATUS.md`).

## Why now
Rival clubs now judge outsiders from public evidence and move on their own days. That gives scouting a clear job: the manager's edge is what they have seen and others have not. Today that edge is thin.

- A player is mostly scouted once. A second trip narrows the range but rarely changes a decision.
- Measured in earlier phases: the regional desk brings reports 10 to 15 days sooner and adds no signings. Academy places and player supply set the total.
- Scouting reaches unsigned youngsters best. Senior players at other clubs, where rivals now compete, get little from it.
- Both scouts differ only by one judgment figure, so there is little reason to care who goes.

## Goal
"Is this player better than others think?" should be a question the manager can answer, at a cost in time, and sometimes get wrong. No new figure may reveal a ceiling or trait.

## Stages
| Stage | What the player gets | Main work |
|---|---|---|
| 1. Watching briefs | Put a player on watch: the scout returns to chosen matches. Each visit adds evidence by opponent strength and minutes, and ends with a reason to watch again or to decide. Staff can run it. | `scout.ts`, Scout and Player screens |
| 2. Scouts worth choosing | Strengths by position, age and region; a second opinion that can disagree; each scout's past calls shown against what those players became. | dossiers, history views |
| 3. Scouting the market | Watch senior players at other clubs, in both leagues of the test world. Compare your view with what the market appears to think (age, minutes, price range) and with public rival interest. | evidence shown to the manager, market screens |
| 4. Scouting network | Optional hiring and regional knowledge with a running cost. Only if stages 1 to 3 show that attention is the limit. | finances, new data |

Stages 1 and 2 are one coherent milestone. Stage 3 follows its measurements. Stage 4 should not be decided yet.

## How we will know it works
Paired deterministic careers (same seeds, different scouting habits), 8 or more seeds, 15 to 25 seasons:

- Signings after repeated watching turn out better, by a margin that is visible but leaves real mistakes.
- Two scouts disagree often enough to matter, and neither is right every time.
- A manager who beats rivals to a player does so more often with scouting than without.
- Routine scouting can be delegated; added decisions per season stay small (target: under ten).
- Save growth per season stays within 5%.

## Rules and compatibility
A new rules version, taken at the next rollover, with legacy lanes recorded before the change. New dossier fields mean a new save schema. All draws keyed through `rng.ts`.

## Questions for review
1. Should watching a player cost scout days only, or money too?
2. Should rivals be able to tell that the manager is watching someone? Recommendation: no, as now.
3. Is a scout's track record shown as plain history (recommended) or as a rating?
4. Should stage 3 reach ordinary one-league careers, or stay in the test world until the second league is opened?

## Specialists
football-architect reviews the evidence and save design first; simulation-developer builds stage 1 and 2 logic; mobile-ui-developer the screens; testing-specialist fixtures and paired measurements; code-auditor the integrated review.
