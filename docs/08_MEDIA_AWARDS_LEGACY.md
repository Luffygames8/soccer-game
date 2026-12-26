# 08 · Media, democratic awards and club legacy

Design specification 1.0 · Claude Code · Milestones 4–5

**Design test.** A gifted midfielder at a small club can make the shortlist on merit, win a close vote after a memorable season and inspire the next intake. A beloved veteran can earn a place in club history without ever making the shortlist. Both stories must be traceable to recorded events.

Use 06 for skills and observer knowledge. Use 07 for match events, transfers and finances. All weights below are initial game parameters. Keep inputs, intermediate results and rule versions for review. Public development uses generated players. Never present fictional damaging conduct as a factual statement about a real person.

## 1 · Separate public identity from skill

Store scores on 0–100 unless specified. A publicity event updates named dimensions alone. The dimensions have no shared budget.

| Dimension | Meaning | Direct uses |
|---|---|---|
| Sporting reputation | Perceived football quality | Shortlist discovery by scouts, expectations |
| Reach | Awareness among an audience | Exposure, commercial interest and fan recognition |
| Approval | Sentiment among people who know the player | Fan support and public response |
| Commercial appeal | Sponsor suitability and visibility | Buyer economics |
| Professional standing | Confidence in reliability | Risk perceived by interested clubs |
| Supporter attachment | Loyalty between a club's supporters and a player | Club honors, response to departure |
| Attention | How actively the story circulates now | Feed ordering and temporary exposure |
| Confidence | Current response to pressure | Small, temporary match effect |

Initialize unknown-player approval at 50, standing at 60, confidence at 50 and attention at 0. Seed other dimensions from recorded background or modest disclosed defaults. Unknown trait evidence stays unknown. Store club prestige, regional reach, local loyalty and current approval separately. Reputation cannot write to base skill, hidden potential or earned match statistics.

Use a home audience, a neutral audience and at least one relevant foreign region in the first build. A supporter can like the player and dislike their club. Track an awareness index rather than summing followers across platforms. A global audience is a weighted mean over regions. Use equal region weights while economic data is absent. Later introduce capped, documented regional weights that sum to one.

## 2 · From a real event to a headline

Read match, promise, bid and award records. Select an eligible speaker and prompt. Score plausible responses using underlying traits from 06, draw once and persist the outcome before rendering it. Use authored templates filled from recorded facts. The article, reactions and press summary share one source ID. Can be played offline.

**Example trigger.** A forward scores twice in defeat after at least two recent games with three or more goals conceded, including today. The player has a reason to be frustrated. Only then is a defensive outburst eligible. Use a 28-day cooldown for that player and story type. Routine answers create no decision.

~~~text
risk = clamp(0.03 + 0.22 × impulsiveness + 0.18 × frustration
             + 0.12 × outspokenness − 0.20 × media judgment
             − 0.12 × professionalism, 0.01, 0.55)
~~~

Inputs above use 0–1. Use normalized frustration. Add 0.40 per broken commitment, 0.15 per defeat and 0.10 per unexpected benching. Cap at 1 and multiply by 0.9 at each weekly settlement. For an eligible speaker, draw the outburst with probability risk. Otherwise use a team-focused or neutral response. For a costly keeper error, a leader high in empathy may instead defend the keeper. One quote must never blame and defend the same person.

| Source and response | Immediate example effects | Follow-up |
|---|---|---|
| Two goals in a loss, blames the back line | Attention +18, neutral approval −8, standing −5, defender trust −6 | Buyers reassess risk at the next evaluation |
| Captain publicly defends a keeper | Attachment +5, standing +3, keeper confidence +4 | Add a dated leadership memory |
| Prospect predicts global dominance after a hat trick | Attention +16, local approval +3, neutral approval −3 | Resurface once at award time if relevant |
| Confirmed interest draws a public transfer plea | Attachment −8, attention +12 | Seller may accept 90% of its usual floor for this window |
| Player accepts responsibility and follows through | Approval +4, standing +2 | Require three incident-free appearances after apology |

Clamp each score. Do not automatically reverse the whole loss after an apology. For a new negative story, confidence loss equals min(5, absolute approval loss × (1 − normalized resilience)). Apply the originating reaction once. Each week halve attention, move confidence 25% toward 50, and move short-lived approval shifts 10% toward the prior baseline. Keep lasting attachment and professional findings until a separate event changes them. For 07, confidence adjustment = clamp((confidence − 50)/30, −1, 1).

**Club popularity.** A new verified positive story changes regional club reach by (100 − reach) × exposure × 0.04. Exposure is 0–1 from importance and local interest. At reach 40 and exposure 0.75 the gain is 1.8. For controversy use half the reach gain and apply sentiment separately. Count a story once per region, cap net upward movement at 5 per region per month and decay unsupported gains by 5% of the excess over established reach each quarter. A quiet season may lose transient followers. Next year's sponsorship multiplier can vary from 0.9 to 1.1 using 0.9 + 0.002 × global reach, initially 1 at reach 50. Apply once at renewal. Later regional fan strength can affect gates and recruitment, with capacity and wage constraints.

**Buyer response.** At scheduled valuation, derive commercial appeal from 0.55 × personal reach + 0.30 × approval + 0.15 × sporting reputation. Average scores over the buyer's audiences. Use the following multiplier on 07's sporting estimate, before the affordability test.

~~~text
market = clamp(1 + 0.002 × (appeal − 50)
                 + riskWeight × (standing − 60), 0.80, 1.18)
~~~

Use riskWeight 0.001 for a tolerant buyer and 0.003 for a harmony-focused club. With appeal 80 and standing 40, the same £10m anchor yields £10.4m and £10m respectively before budget caps. A club with a disclosed minimum standing of 45 may walk away. A reduced competing bid changes the negotiation. Never force a universal sale discount. A rumor alone cannot cancel a transaction or change actual skill.

**Workload.** Staff handle routine interviews, private praise and small disputes. Allow the manager to delegate everything except genuinely unresolved choices. Aim for one to three important interventions per active month, with zero in quiet months. Bundle linked incidents. Ignore the feed for a season without missing essential registration, finance or selection warnings. Reopening it cannot create a second event.

## 3 · Eligibility before popularity

Start with a domestic Player of the Season and a youth honor. Use national equivalents only after national play exists. Reserve the global award and its 30-player field for a connected football world. Keep separate calendars and award IDs. A player can win two distinct awards without duplicating either honor.

**Merit test.** At season close pool the player's eligible minutes across club changes within that competition. Require 40% of a full season's minutes, so 504 of 1,260 in the first league. Youth eligibility additionally requires age 21 or younger on opening day. Assign one role group by most minutes, with a stable ID tie-break. Use per-90 events with shrinkage toward the positional mean using 450 prior minutes. For percentages use relevant attempts with a documented prior. Avoid division by zero. Zero opportunities give the group prior, never perfect performance.

| Role | Role performance components and percentage weights |
|---|---|
| Keeper | Save rate 45, goals prevented per 90 using on-target shot quality 35, clean-sheet appearance rate 20 |
| Defender | Duel win rate 40, low on-pitch goals against per 90 35, chances created per 90 15, goals per 90 10 |
| Midfielder | Chances created per 90 35, assists per 90 25, duel win rate 25, goals per 90 15 |
| Forward | Non-penalty goals per 90 45, assists per 90 25, chances created per 90 20, shots on target per 90 10 |

Use midrank percentiles, 100 × (count below + 0.5 × count equal) / group size, reversing negative metrics. If a group has fewer than five eligible candidates, pool same-role league peers with at least 180 minutes for reference, or use neutral 50 for missing metrics. For 07's shot model, keeper on-target expected value is shot quality divided by 0.40. A chance created is the recorded final pass to a shot, even when missed. Use ten attempts at the group mean as the prior for rates. Count clean-sheet appearances only after at least 60 minutes without a concession while on the pitch.

Compute the following 0–100 measures. **P** is weighted role performance. **D** is role performance in meetings with opponents in the top quarter of the pre-round table from round four onward, blended toward P with 270 prior minutes. **C** is the share of starts with a role performance at least the positional median, with three neutral starts as prior. **T** is 100 × (clubs − finishing rank)/(clubs − 1), weighted by minutes at each club. Use grouped per-match comparisons for C.

~~~text
merit = 0.60 P + 0.15 D + 0.15 C + 0.10 T
~~~

Shortlist the best five eligible players with merit at least 55, up to two per club in the domestic pilot. If fewer qualify, use the actual count. Do not pad with celebrities. With none, record no award and flag calibration. With one, identify the unopposed winner. For the global expansion remove the domestic pilot club cap and validate competition-strength adjustments separately. No rating, selection fee, follower count or historical award enters the merit formula.

## 4 · Democratic vote

Use supporter regions, journalists, captains, coaches and fellow professionals. A test league uses domestic representatives. Within a group, weight eligible voters equally. For supporters, use equal regional weight initially. A professional cannot vote for themselves. Apply exclusions before scoring. Never give the user's club special voting rights.

| Group | Final share | Starting preference on a 0–100 scale |
|---|---:|---|
| Supporters | 30% | 55% merit, 20% regional personal reach, 15% regional approval, 10% club reach in that region |
| Journalists | 25% | 70% merit, 20% decisive performance, 10% season attention averaged over weekly snapshots |
| Captains | 15% | 65% merit, 25% role performance, 10% professional standing |
| Coaches | 15% | 60% merit, 25% consistency, 15% decisive performance |
| Professionals | 15% | 60% merit, 30% role performance, 10% head-to-head performance against that voter's club, fallback P |

Each voter ranks candidates by preference plus a saved seeded variation U(−2,2). Award 5/3/1 points to the first three eligible names, truncating for shorter ballots. Break equal preference by merit, then stable ID. Normalize each group's candidate points to a percentage of actual group points cast. Multiply by group share and sum. Omit a group with zero valid votes and proportionally renormalize remaining shares. If every group is missing, suspend publication and log a data error. Resolve exact final ties by merit, then P, then D, then shared award. Use full precision before display. Record the ballot snapshot and tie rationale.

**Acceptance fixture.** Use the following normalized vote shares directly to test aggregation independently of ballot generation.

| Candidate | Fans | Press | Captains | Coaches | Players | Total |
|---|---:|---:|---:|---:|---:|---:|
| Silva | 50 | 33 | 32 | 30 | 34 | 37.65 |
| Costa | 26 | 42 | 41 | 43 | 40 | 36.90 |
| Ito | 24 | 25 | 27 | 27 | 26 | 25.45 |

Costa leads every professional group. Silva wins by 0.75 points. Swap just their fan shares and Costa wins. A celebrity outside the shortlist cannot receive ballots. Show standings, all five shares, the difference from second and which career achievements were recorded. Once published, later changes in popularity cannot change the result.

## 5 · A club remembers

Use event IDs and person–club links to preserve original discovery, training, debut, loan, senior performances and retirement. Attribute tournament trophies once to the champion. A graduate winning elsewhere adds an alumni distinction to training clubs. Divide academy development credit in proportion to documented training days through age 21, deduplicating overlapping registrations. If no evidence exists leave credit unassigned. Never count a later employer as the original discoverer.

For each club, calculate a 0–100 legacy score. Use historical season schedules so a 14-game league can produce legends. Preserve raw appearances and goals separately.

| Component | Weight | Starting calculation |
|---|---:|---|
| Service | 20% | 100 at ten full appearance-equivalent seasons. Sum each season's appearances divided by scheduled club league matches, capped at one per year |
| Performance | 20% | Mean of best five qualifying club-season P scores, padding empty places with zero |
| Team success | 15% | 25 per league title with at least 25% of possible minutes. Later promotion and cups carry contextual equivalents |
| Historic moments | 15% | 25 per distinct club record, decisive title contribution or first-ever landmark, maximum one credit per match |
| Awards | 10% | 40 per senior season award, 20 per youth award, capped at 100 |
| Attachment | 10% | Time-weighted supporter attachment over club service |
| Academy | 5% | 100 for two documented training years, proportional below that |
| Leadership | 5% | 20 per season as captain for half the club's games or completed mentor season, once per season |

Cap each component at 100. Trial thresholds are 20 recognized, 35 fan favorite, 50 icon, 65 legend and 85 immortal. A player with eight full seasons and two defining club-first moments may be nominated even below 65. Log the reason. A retired player can be honored at more than one club on each club’s own evidence. Preserve all history even without a nomination.

**Induction.** At retirement and each subsequent season let staff nominate eligible uninducted legends or exceptional candidates. The manager can nominate an alternative. Historian votes for service ≥70 or moments ≥75. Supporters require attachment ≥75. Former professional requires performance ≥70. Academy director requires academy ≥75 or leadership ≥60. Executive requires team success ≥50 or moments ≥50. Three of five votes induct. On later attempts reduce unmet thresholds by two per failed year, up to ten total. Show reasons. No limit on historical plaques. Defer discretionary overrides, active traditions and shirt inheritance until separately tested.

**Benefit.** In the pilot, a qualifying creative midfielder with passing among their top three outfield skills can unlock academy passing development. For other inductees map the best role-relevant skill to a matching academy training benefit. Resolve ties by fixed skill ID. At n unique inductees in one skill, bonus = 0.10 × (1 − 0.8^n). At 1, 2, 5 and 10 inductees the improvements are 2%, 3.6%, 6.72% and 8.93%. Apply to future positive academy training increments in that skill only. A 0.50 passing gain becomes 0.51 with one legend. Preserve the 06 ceiling. Calculate from the unique induction set. Never multiply the previous season's boost again. A new plaque remains permanent even at the practical cap.

## 6 · Required story tests

Run one normal season and scripted edge cases separately. Record the source event, any social response, the actual buyer or vote change and the archived memory. Verify no changes from merely opening the feed, no duplicated posts after reload, contrasting buyer responses, a positive recovery, a keeper's path to contention, a fame-driven reversal among qualifiers, a disqualified celebrity, a tied vote, an award after a transfer, a low-division veteran’s induction and repeated rollover without duplicate bonuses. In long saves compare nomination and win shares by position, club wealth and reach. If the same famous player wins despite poor current performance, inspect eligibility before modifying voter weights.
