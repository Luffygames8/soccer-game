# 07 · Football world, matches, transfers and club survival

Design specification 1.0 · Claude Code · First playable season and long-save architecture

**Design test.** The manager sells a gifted midfielder to finance the academy. The buyer starts him against his former club, another rival beats the manager to his replacement, and the academy uses the money well. Every change of club, pound, appearance and remembered contribution must be traceable.

This is a fictional competition model. Calendar, price and simulation settings are tunable defaults. Use 06 for player truth and evidence, 08 for reputation, awards and legacy. The owner wants a global football world, with a measured initial league for proving the systems.

## 1 · First playable world

| Setting | Initial rule |
|---|---|
| Competition | 8 original clubs, 1 division, 14 rounds, 56 fixtures |
| Manager | Permanent club control, no forced retirement, no owner replacement |
| Senior squad | 22 per club initially, 18–26 after deals, academy separate |
| Coverage | Start with 2 GK, 8 defenders, 7 midfielders and 5 forwards. Preserve at least 2/6/5/3 and a legal XI in an available formation |
| Strength | Target senior means 60, 62, 63, 64, 65, 66, 68, 70. Suggested user club 64. Individual target variation U(−6,6) |
| Starting finance | £7m cash each before commitments. £4.8m transfer ceiling, £95k weekly senior payroll cap. Adjust for solvency below |
| Geography | One domestic calendar plus at least 5 scouting regions. External pool represents unattached or trial prospects. No invented foreign league results |
| First formation | 4-3-3 with a balanced default, legal replacements and automatic selection. Add 4-4-2 and 4-2-3-1 as alternatives |

Keep official competition data separate from player names, appearance and source roster. Give every club a recruitment priority and stable style. Suggested archetypes are academy builder, value trader, title challenger and veteran stabilizer. Assign them across the table. Reassess priorities at rollover. No opponent gets a free player, hidden money, perfect scouting or an outcome bonus for facing the user.

## 2 · Calendar and integrity

Use a 364-day competition year for this small test league, 52 weekly pay periods. Keep an absolute day counter and use real birth dates for age. Display season and week. Day 0 starts preseason. Place league rounds on days 21 + 24 × r for r from 0 to 13. Day 333 hosts the last fixture. Reserve remaining days for season awards, review and renewal. This compressed fixture list tests a full financial year. Advance to meaningful events in one tap. Do not make users click through empty weeks. Later competition definitions provide their own calendars.

Generate pairings with a seeded round-robin rotation. Reverse home and away for the second leg. Rank by points, goal difference, goals scored, wins, then a published seeded drawing of lots stored once. Award 3/1/0 points. Track league, cup and international statistics separately. The domestic test has no relegation or continental qualification. Never show imaginary rewards.

Process days in explicit order. Use stable IDs for ties.

1. Complete due scout observations and training recovery. Settle expiring offers after giving any due user decision its advertised deadline. Evaluate transfers before squad lock. Trial windows are days 0–35 and 168–196 inclusive. Out-of-window senior deals queue for the next opening and revalidate then. Permit academy intake and internal promotion year-round in this fictional league.
2. Pause before a fixture or a genuinely expiring unassigned decision. Present automatic responses for delegated items. If advancing would cross an unresolved deadline show the action or the default. A seven-day scout assignment cannot complete instantly because Play match was tapped.
3. Lock all lineups for the round, simulate, publish results, apply minutes and injuries, then update records, promises, media and development. Changing screen order cannot change fixture order. Advance wages every seventh day, including non-match weeks. Days 6, 13 … 363 yield exactly 52 settlements.
4. After the final match, freeze eligibility, award results and the table once. Settle final wages and prizes before renewal. Resolve retirement, archive careers and assess inductions before replacement intake. Refresh contracts, cover squad shortages, schedule the next league and carry over open promises, histories, finances and scout reports.

Use unique transaction keys for fixture, registration, wage period, award, induction and rollover. Save a complete state or recover the previous complete state. A replayed command returns its existing result. Preserve exports before migration. Test reloading between award publication and rollover.

## 3 · Match model that can explain itself

Validate eleven distinct eligible players including one starting goalkeeper, an allowed shape and no overlapping registration. Default selection maximizes suitable role scores with a small fatigue cost, subject to agreed promises when possible. Warn before breaking a promise. Keep a selectable bench. Initially replace tired players at minutes 60 and 75 using eligible role cover, up to three substitutions. Record exact stints.

Use 15-minute periods and actual lineups. For each player take the 06 role score after familiarity, subtract 0.08 × max(0, 90 − fitness), and add a temporary confidence adjustment clamped to ±1. Recover 5 fitness points per full rest day to 100. Deduct 3 per 15 minutes played, prorated. Training load and congestion matter more when calendars expand.

| Line rating | Weighted players, using the mean of each line |
|---|---|
| Attack | 60% forwards, 30% midfield, 10% defense |
| Prevention | 45% defense, 30% keeper, 25% midfield |
| Control | 60% midfield, 20% forwards, 20% defense |

Use assigned positions for line membership. All supported formations have each line. For one side, compute the expected goal rate for a full match at those conditions.

~~~text
edge = (attack − opposing prevention) / 28
     + (control − opposing control) / 65
     + (0.10 at home, otherwise 0)
     + own tactical attack adjustment + opposing tactical exposure
rate = clamp(1.25 × exp(edge), 0.25, 4.50)
~~~

**Rules 2 (goalkeepers).** Prevention is 0.45 DEF + 0.25 MID + 0.15 GK + 0.15 × 65. A shot on target scores with probability clamp((quality / 0.40) × exp(−0.15 × D / 28), 0, 1), where D = clamp(effective keeper ability − 65, −20, 20). The keeper's expected goals faced stays quality / 0.40. A career started earlier keeps the first formula until its season ends.

Balanced gives 0/0. Attack gives +0.12/+0.10. Defend gives −0.12/−0.10. Each changes opportunity for both clubs. Two even balanced sides at constant fitness have rates about 1.381 and 1.250. Match strength, randomness and style allow upsets. Keep sponsorship, wealth and popularity out of this calculation.

Generate shots per period from Poisson(rate / 0.12 / 6). Pick an eligible shooter on the pitch with relative positional weights 6 forward, 3 midfielder, 1 defender, 0 keeper, multiplied by (0.5 + finishing/100). Draw shot quality 0.04, 0.12 or 0.28 with probabilities 0.4, 0.4, 0.2. This gives mean 0.12. Draw on-target with probability 0.40, then goal conditional on target with probability quality / 0.40. This keeps goals ≤ shots on target ≤ shots and preserves expected conversion. Sum shot quality for xG. For 70% of shots record a final pass from a different on-field teammate selected by passing and vision. That player gets a chance created and, if the shot scores, an assist. Mark other shots unassisted. Track saves and actual chances created. Generate both teams’ possession as complementary shares from control, with capped noise. Report only measured or explicitly simulated events.

For defender and keeper evaluation, also log individual duel attempts, wins and saves. Sample one duel between opposing outfielders per attack sequence, weighted toward forwards versus defenders. Resolve from control versus defending at clamp(0.5 + skill difference/150, 0.15, 0.85). In the first build this is a descriptive duel event. Do not discard an already generated shot on a lost duel. Later replace with a possession model if justified. Every match report reconciles to the event ledger.

## 4 · Accounts and transfer negotiations

**Recruitment pool.** One finite pool of unattached youngsters shared by every club: 12 at home and 6 in each other region, topped up at two intakes a season.

**Club projects.** Optional, one a season, each once: scouting desk £25k, on trial (one region, a day faster), academy coaching £750k (two individual places a season: +10% earned training growth, at most +0.5 overall each). Keep agreed deals and running costs funded; the transfer allowance is separate. A desk also lets its region’s search results be followed up directly, at the normal fee and trip length, and twice a season passes on one unseen local name at no cost.

Store integer pence. **Cash** is the actual bank balance. **Budget** is permission to spend part of it. **Wage room** is a separate recurring limit. A fee reduces cash once at settlement. Reservation during negotiations reduces available funds without creating a second expense.

| Starter assumption | Calculation |
|---|---|
| Weekly first-team wage | Round £2,200 × 1.08^(own current role OVR − 64) to nearest £50 for initial contracts. Later demands use perceived level, outside bids and promised role |
| Annual recurring income | £3.12m equal competition distribution plus £1.04m base sponsorship, paid weekly |
| Home gates | 7 × £90k at baseline. Scale attendance by opponent appeal and home demand, capped by actual capacity |
| Weekly non-player costs | £18k including staff, academy and venue. Itemize new investment separately |
| Prize | £50k per place above eighth. Pay once |
| Contracts | Stagger one to four years. Offer extensions before expiry. Academy costs are in overhead until promotion |

A club paying £60k per week at baseline has £4.79m recurring income and £4.056m costs, leaving £734k before prizes, scouting and transfers. High wages can erase that surplus. Validate all opening squads against their limits. If initial contracted costs exceed the wage cap, use documented affordable initialization rather than cutting wages mid-save.

For clarity, the £4.8m on the illustrative board is a ceiling. The UI shows the available amount whenever reserves constrain spending. Reserve eight weeks of post-deal payroll plus overhead and all outstanding guaranteed liabilities. Do not double reserve the same wage. Available fee is the lesser of remaining board allowance and unreserved cash, floored at zero. Credit 70% of settled sale receipts to board allowance, capped by cash availability. At rollover reset board allowance to min(£4.8m + 25% of prior recurring surplus if positive, 70% of unreserved cash) for this test. Keep cash. Track the whole economy with a sources-and-uses reconciliation.

**Offer valuation.** Each buyer uses its own estimate of current playing level R, age and observed development. True hidden peak is inaccessible. Set a sporting anchor in pounds to 1,200,000 × 1.115^(R − 64). Multiply by age factor 1.10 through 21, 1.00 at 22–27, 0.75 at 28–31 or 0.45 thereafter. Multiply by observed upside 1–1.20, positional need 0.85–1.15 and the market factor from 08 once. Cap by affordability. Use a separate seller floor based on its assessment, cover and contract security. Trial contract multipliers are 0.70 for under one year, 1.00 for one to two and 1.15 for longer. Expired free agents have zero transfer fee but still negotiate terms. For the shared trial pool publish one fixed development cost from £10k, £25k or £50k keyed to observed competition tier and travel distance, independent of hidden ability. Charge that fee once as an external expense. At a full academy, show an explicit choice to promote a senior-ready player or release a prospect with confirmation. Offer at least two affordable trial paths before the first deadline. An academy prospect who is promoted needs a senior contract and wage room. Confirm terms before changing registration.

A buyer and seller must agree, the player must accept a role and wages, and both squads and ledgers must remain valid. The initial user options are accept, decline or counter once. Reject infeasible bids with a reason. Simultaneous offers resolve once using the player's priorities, not list order. Preserve earlier affiliations. A bid may disappear after a public event, but no signed contract can be silently canceled.

**AI cycle.** Before each window identify gaps, age risks, contract expirations and affordability. Scout a shared pool, shortlist up to five candidates per need and compare role improvement, expected minutes, known upside, uncertainty and cost. A youth-first buyer weights development twice as highly as immediate gain. A title challenger reverses that. Keep a reserve shortlist and walk away if the wage cap, registration or promised minutes fail. Record the reason for every bid and withdrawal.

## 5 · Renewable population and competitive balance

At rollover retire senior players with annual probabilities 0 below 32, 5% at 32–33, 18% at 34–35, 40% at 36–37, 75% at 38–39 and 100% at 40. Shift keeper ages two years later. Draw once per player-season. These rules apply only to footballers. Preserve former players and enrollment history. No forced manager exit.

At age 19 assess every graduate for a senior spot. Release unused players to a shared pool. Prefer existing graduates, then affordable free agents. Keep up to 24 unattached youth prospects in the small test pool, replacing departures at rollover. New intakes fill actual academy openings up to capacity. Retain released adults for two unattached seasons before recording departure from active football unless still tracked or wanted. Archive their histories. Rare emergency cover uses a disclosed, modestly rated short contract under identical rules for all clubs. Log every use as a balance defect for investigation. Never delete a favorite to meet a target.

**A practical first-week path.** Start on day 0 with two visible trialists, an open observation slot and a free academy place at the user club and each AI club (11 occupied of the 12 slots at kickoff, filling toward 12 at rollover). The external pool is separate. Scout on day 0, receive a trial report on day 7, sign within budget, promote with a senior deal if appropriate and select for day 21. An optional promise specifies the next eligible fixture ID. Count a start only when the lineup locks. For an injury or suspension defer to the next eligible match and explain why. Honor adds 10 trust, a discretionary breach costs 15 and creates frustration. Resolve once and delegate by default.

When cash is short, freeze discretionary bids, trim operations, prefer youth, renegotiate or sell. Essential wages still post, with deficits recorded. If there is no legal affordable XI, use emergency cover with visible debt. No invisible rescue, player-specific handicap or mandatory save ending.

## 6 · Expansion and validation

Later add interlinked promotion, relegation, cups, regional calendars, national teams, loans, agent demands, facilities and geographically weighted sponsorship. Store competition-specific rules separately. On changing simulation detail, materialize the same player IDs, registrations, table and financial commitments. Never reroll a league when it first becomes visible.

Record baseline, 10- and 25-year runs for multiple seeds. Hard failures include invalid lineups, duplicate registrations, missing fixtures, nonfinite balances, mismatched transfer ledgers, illegal goals, lost history or changed results after reload. For each transfer reconcile buyer and seller with any separately listed agent costs. Confirm the same match result after extra feed and scouting-page opens.

Review goals per game, draw rate, favorite win rate, home advantage, squad turnover, youth minutes, wage-to-income ratios, top-decile skills, debt, cash concentration, emergency deals, title concentration, bytes per season and round-processing time. Flag persistent one-club dominance or shrinking skill supply for investigation. Do not predetermine winners. Extend to 50, 100 and 250 years before claiming long-save stability. Store seed, revision, sample size and device class with results.
