# 06 · Player generation, scouting and development

Design specification 1.0 · Claude Code · Foundations, milestones 1–3 and 5

**Design test.** Would you sign a creative 18-year-old with weak physicals for a quarter of your budget if a second scout needed seven more days? The player should be able to surprise both scouts. Ten seasons later the manager can see what each scout believed, what opportunities the player received and how their career turned out.

All numerical settings in 06–08 are proposed game rules for calibration. They make no claim about actual football populations. Keep them in versioned data. Use one ruleset for humans and AI. In formulas, clamp(x,a,b) bounds x inclusively, U(a,b) is uniform, and a normalized trait is its 0–100 value divided by 100. Retain decimals in state and round only for display unless a rule specifies otherwise.

## 1 · Four separate records

| Record | Contents | Who may read it |
|---|---|---|
| Person | Permanent ID, birth date, nationalities, language, stable appearance seed, feet, history | Public fields, with historical snapshots |
| Simulation | Skill vector, latent ceiling, maturation, health, tendencies and actual current development | Engine and diagnostic tests |
| Evidence | Observer club, date, source, minutes watched, opponent quality, estimates, uncertainty, observed traits | That club and its staff |
| Career | Registrations, training spells, opportunities, milestones, awards, public identity and club ties | Appropriate history and media views |

A scout assignment, UI render or transfer never regenerates the person. Preserve the original report separately from updated opinions. Record the career seed, ruleset and random-stream positions. Key new draws by subsystem, stable ID and event ID. An extra news article cannot change a player's injury, ceiling or match outcome.

## 2 · Skills and overall ability

Use a 1–99 skill scale. For the first build calculate each family as the arithmetic mean of the four listed skills. The six goalkeeper skills use their own mean.

| Family | Skills |
|---|---|
| Attack A | Finishing, off-ball movement, attacking heading, composure |
| Creation C | Passing, vision, crossing, decisions |
| Control T | First touch, dribbling, technique, balance |
| Defending D | Tackling, marking, defensive positioning, anticipation |
| Movement M | Pace, acceleration, agility, stamina |
| Physical P | Strength, jumping, work rate, aerial timing |
| Keeping K | Reflexes, handling, one-on-ones, command, distribution, keeper positioning |

For each role, take the dot product of family means and the weights below divided by 100. Report the unpenalized score for a natural role. The player card uses the highest natural-role score. In a match subtract 0 for familiar, 3 for secondary or 9 for unfamiliar. Prevent outfield players from becoming emergency keepers by a position toggle alone. Keepers have real outfield skills and outfielders have low keeping skills.

| Role | A | C | T | D | M | P | K |
|---|---:|---:|---:|---:|---:|---:|---:|
| GK | 0 | 5 | 0 | 5 | 5 | 10 | 75 |
| CB | 5 | 10 | 5 | 40 | 10 | 30 | 0 |
| FB/WB | 5 | 20 | 10 | 25 | 25 | 15 | 0 |
| DM | 5 | 20 | 10 | 35 | 10 | 20 | 0 |
| CM | 10 | 30 | 20 | 15 | 15 | 10 | 0 |
| AM | 20 | 35 | 25 | 5 | 10 | 5 | 0 |
| Wing | 20 | 20 | 25 | 5 | 25 | 5 | 0 |
| ST | 40 | 10 | 15 | 0 | 15 | 20 | 0 |

**Fixture.** A CM with family means 55, 78, 70, 45, 64 and 48 scores 64.05, displayed as 64. Changing follower count, price, personality, club or shirt never changes that result. In-match condition modifiers belong to 07.

## 3 · Generate people before distributing talent

**First batch.** Seed eight senior squads with different strengths using 07. Draw ages 19–23 / 24–29 / 30–35 in proportions 30 / 45 / 25. Use a separate seeded veteran fixture for rapid retirement tests. For seniors draw remaining headroom of 2–12, 0–5 or 0–2 by age band, capped at 99. Older players can have higher recorded historical peaks. Never invent past honors to fill a screen.

Create 12 academy places per club and fill 11 at kickoff across ages 16–18. Create a shared external pool of 24 discoverable prospects. Four new academy entrants per club per season are a starting flow target, subject to available places. Ensure positional variety and a goalkeeper pathway. Generate a cohort once. Every scout can discover the same player. Leaving a screen never creates more talent.

**Youth ceiling distribution.** Draw a band once per external or homegrown prospect, then an integer uniformly within the band. Talented prospects can emerge anywhere. Academy quality improves discovery and conversion of opportunities, rather than multiplying global superstar supply.

| Latent peak band | Draws per 100,000 generated prospects |
|---|---:|
| 45–59 | 38,000 |
| 60–69 | 36,000 |
| 70–79 | 20,000 |
| 80–84 | 4,500 |
| 85–88 | 1,200 |
| 89–92 | 260 |
| 93–95 | 35 |
| 96–97 | 4 |
| 98–99 | 1 |

These are ceilings at intake. Very few reach them. A small league can go decades without a generational talent. On expansion monitor absolute arrivals per world season as well as proportions. Recalibrate the top tail before raising the number of entrants. No guaranteed yearly superstar or direct recycling of retired stars.

Choose an early, standard or late curve with probabilities 20%, 60%, 20%. At 18 draw the gap to potential from 5–13, 10–22 or 16–28 respectively. Add 3 per year below 18. Set target OVR to max(20, ceiling − gap). Create skills around that target with a shared family offset U(−7,7), individual variation U(−5,5), and a role-specific strength and weakness at +8 and −8. Outfield K starts at 5–20. Shift relevant skills together with bounds until the natural-role score is within 0.1 of target. Recheck all natural roles against the ceiling. Add secondary roles only after checking them.

For first-build behavioral traits, draw normalized professionalism, impulsiveness, outspokenness, media judgment, empathy and resilience independently as the mean of two U(0,1) draws. Store as 0–100. Initialize frustration at zero. Draw mentality tendencies independently of face, country and ability. An ambitious reserve can be diligent and outspoken at the same time. Preferred foot, style, decision-making and position shape the type of chances a player creates. Exact distribution of cosmetic features must have zero sporting effect.

## 4 · Development through opportunities

Settle development once per competition season, split across its scheduled rounds in equal fractions. Offseason calendar weeks, extra cups, transfer moves and skipped screens cannot create extra ticks. Use actual age at each tick. A transferred player retains elapsed development time. For cross-calendar play later, use one annual clock per person.

| Age | Base improvement per season at standard timing |
|---|---:|
| 15 or younger, later expansion | 3.0 |
| 16–18 | 4.0 |
| 19–21 | 3.2 |
| 22–24 | 2.0 |
| 25–27 | 0.9 |
| 28–30 | 0.35 |
| 31+ | 0.15 |

Early developers use 1.20 through 19 and 0.75 afterward. Late developers use 0.75 through 20, 1.35 at 21–26 and 1.10 afterward. Standard uses 1.00. For keepers move improvement and decline age thresholds two years later. These are tendencies. Individual season variation is drawn once per player-season from 0.85–1.15.

Define opportunity q as the best of two rolling four-round measures, using only elapsed scheduled games with up to 90 minutes each. Senior minutes divided by available scheduled minutes count in full. Youth match minutes count at 0.65 before age 19 and 0.35 thereafter. With no youth fixtures use logged supervised academy sessions completed divided by scheduled sessions as the youth fraction. A fully missed round contributes zero. The same minutes cannot be counted twice.

~~~text
gap       = max(0, ceiling − best natural OVR)
learning  = 0.45 + 0.55 × q
coaching  = 0.80 + 0.40 × normalized coaching
habits    = 0.80 + 0.40 × normalized professionalism
readiness = available training days / scheduled training days
growth    = base × timing × variation × learning × coaching × habits
            × readiness × min(1, gap / 8) / scheduled rounds
~~~

Use zero for a wholly unavailable training period. A deliberate rest day is outside the denominator. A player cannot exceed the remaining gap. At 18 with gap 16, standard timing, 14 rounds, variation and readiness 1, coaching 75, professionalism 75 and q = 0.5, annualized growth is 3.509 OVR before aging and changing circumstances, or about 0.251 this round.

**Repeatable calculation check.** Take a CM at 64 with ceiling 84 through ten full seasons aged 18–27. Keep standard timing, availability and seasonal variation at 1. Hold professionalism and coaching at 75. Apply 14 ticks per season and recompute the gap every tick, with no caps on individual skills reached. Fixed opportunity inputs 0, 0.65 and 1 produce approximately 76.14, 81.67 and 82.80 respectively. These are controlled inputs to the formula, not predictions from a playable career. In a normal career q responds to minutes and youth eligibility.

**Apply growth to real skills.** Set multipliers to 1 for natural-role skills and 0 for irrelevant families. In a focused plan multiply the selected relevant family's rates by 1.5. Divide the vector by its weighted mean for the training role, then multiply by the growth target. Apply the legacy boost in 08 solely to the eligible skill increment. Clamp at 99 and scale back positive changes if any natural role would cross its ceiling. Do not bank blocked points. Recompute OVR from skills. A focus improves relative distribution. Raw skill points and OVR points are different units.

**Aging.** After annual growth subtract the following individual skill points once at rollover, using age at season end. At 29–31 subtract 0.7 from movement. At 32–34 subtract 1.6 from movement, 0.8 from physical and 0.3 from other skills. At 35+ use 2.5, 1.3 and 0.8. For keepers shift all bands two years. Clamp to 1. Later add individually varying decline and injury recovery. Avoid instant drops on a birthday. Retirement is handled by 07.

## 5 · Scouting as evidence

For each observer club store distinct observations with date, opponent and source. A standard assignment lasts seven days and costs £2,000. Charge once at acceptance. Reveal the completion date and any competing deadline before confirmation. Another club can win the race. A failed signing preserves the dossier.

Start a discovered player's knowledge k at 0.15. For an unattached trialist arrange a dated trial session as the observation. Count it as training unless it includes a competitive fixture. Each unique completed observation adds (0.12 + 0.12 × scout judgment) × evidence quality, capped at 1. Judgment is normalized. Quality is 1 for a relevant competitive observation, 0.6 for a short cameo, 0.4 for training. No appearance means no match evidence. Give a dated explanation. After a year without observation, decay current knowledge by 0.10 per season to a floor of 0.15. Retain snapshots.

- Use half-widths ceil(1 + 8 × (1 − k)) for current ability and ceil(2 + 10 × (1 − k)) for potential. At 72% knowledge these are 4 and 5. Show the central current estimate and put its range in detail. Show future ability as a range.
- Estimate center = round(true value + width × (0.6 × persistent bias + 0.4 × observation noise) × (1.4 − 0.6 × judgment)). Draw both errors from U(−1,1), separately for current and peak. Bias belongs to the scout-player pair. Noise belongs to the latest unique observation. Cache published estimates. No redraw on reload, reassignment without evidence or opening another tab.
- Clamp displayed endpoints to 1–99 and use at least the estimated current midpoint as the future midpoint. Explain uncertainty. A range describes a scout's opinion. Development can finish below it. At full knowledge some uncertainty remains. Never expose hidden values through market prices, search order, tooltip text, AI omniscience or portraits.
- Show one witnessed strength, one uncertainty and a reason to watch again. Evidence about behavior requires actual observed events. Comparing an unknown trait to a known one returns “Unknown.” A passed report is still searchable after a sale.

## 6 · Milestone evidence

In addition to the workflow checks, run paired worlds differing only in cosmetics or media settings. Football ability must match at creation. At fixed training conditions compare bench, academy and senior opportunities, then early and late curves. Check age boundaries, injuries, ceiling clamps, keeper delay, stale reports, duplicated observations and competing bids. In a large synthetic intake report band frequencies with seed and sample size. For rare boundaries use forced draws separately. Never describe a forced legend as a naturally generated one.

Later expansions include U12–U21 pathways, loans, mentoring, growth shocks beyond those built in Phase 2C (position training, breakthroughs, stalls and injury setbacks: see STATUS) and international scouting networks. Preserve the distinction between actual ability, future possibility, observed evidence and reputation at every stage.
