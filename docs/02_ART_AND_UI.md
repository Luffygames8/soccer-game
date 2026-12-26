# Visual direction · the illustrated football annual

Revision 0.2 · The owner chose a black and dark grey interface, orange actions and accents, illustrated football artwork and denser information. Treat these directions as fixed. The precise type, measurements and example figures are adjustable. Use both boards for visual intent and these specifications for behavior. All artwork and names represent sample data.

## The look

Bring the best parts of an illustrated football annual to a modern phone. Ordinary screens are readable at a glance. Hand-painted stadiums give clubs a sense of place. A familiar face pulls the eye to a scouting report. A rare achievement earns a commemorative print that looks worth keeping for 30 seasons.

Use directional gouache brushwork, subtle print grain inside paintings, natural anatomy, expressive eyes and simplified kit folds. Light from upper left. Frame portraits from chest up in a slight three-quarter turn. Use graphic silhouettes, broad shapes, warm highlights and cool shadows. A face must remain recognizable in a small square crop. Reserve ornate frames, engraved textures and laurels for history. Keep ordinary lists clean. Avoid neon, metallic rarity cards, giant floating numbers and full-screen decorations that obscure actions.

### Color tokens

| Role | Hex | Use |
|---|---|---|
| Black | #0D0D0F | Canvas and text on orange |
| Charcoal | #18191C | Main navigation and lists |
| Graphite | #232428 | Section headers and selected rows |
| Rule | #393B40 | Decorative separators |
| White | #F6F6F7 | Main copy, names, numbers |
| Silver | #BFC2C9 | Metadata and secondary labels |
| Signal orange | #FF812F | Primary controls, focus, active indicator |
| Copper | #C78855 | Commemorative illustration only |

Orange means action or active context. Use one filled primary button per view, dark lettering and an explicit verb. Outline secondary actions. Avoid orange ratings, orange paragraphs, green panels, gold buttons and club-themed recoloring of the interface. Give active rows a marker as well as a change of surface. Pair fitness and form trends with text or symbols. An injury must remain legible in monochrome. Draw awards in copper or engraved ivory with neutral surrounding UI.

Use club colors on crests, shirts, flags and stadium accents. The interface keeps its contrast when a player changes club. Color never gives away potential. Use text and shape alongside status colors.

Proposed type: Barlow Condensed Bold for short display headings and Source Sans 3 for reading, with bundled licensed files or local system fallbacks. Use tabular figures. Start at 30–34 px for the screen title, 20–24 px for sections, 16 px for body and controls, 14 px secondary, 12 px minimum for short metadata. Preserve accents and long names. Use a restrained 8 px spacing rhythm, 16 px side gutters and 12 px corners. Let lists share a surface and thin separators.

## Phone structure

Portrait first. Target 390 × 844 CSS px. Keep the 375 px layout usable with larger text and accommodate 430 px, landscape and wider screens. Respect safe areas. Minimum tap area 44 × 44 px. Prefer one obvious primary action near the thumb. On compact screens scroll the content and keep navigation unobstructed. Back returns to the same player, filter and scroll position. Avoid hover, hidden swipe-only actions and mandatory animations.

| Tab | First question | Deeper pages |
|---|---|---|
| Home | What needs me before kickoff? | Fixture, inbox, table, feed, results |
| Squad | Who should play? | XI, bench, tactics, player, contracts |
| Scout | Is this prospect worth the risk? | Assignments, evidence, shortlist, bids |
| Academy | Who is ready for more minutes? | Intake, plans, development, promotion |
| Club | What have we built? | Finances, facilities, records, Hall of Fame |

Use the same five labeled line icons in every root view. Player profiles open in context. Only expose working destinations. If content has not been earned yet, explain how to earn it. A legitimate empty Hall of Fame belongs in a new save.

## Information hierarchy

Aim for the information density of a match programme. A phone should answer the immediate question without making the manager hunt through secondary pages. Start at 390 × 844 CSS px. Use 16 px gutters, 48–56 px rows and aligned numbers. Budget 96–140 px for a matchday painting, 80–104 px for a report portrait and 28–36 px for a list portrait. These are starting sizes. Shrink decorative space first and allow vertical scrolling. Preserve text size and targets. Use a single sticky action above the bottom bar only where it saves scrolling. Reserve both bars’ heights plus device safe areas. Never cover the last row.

- Show a decision summary, key evidence and the action. Tap a section for supporting detail. Keep one level of local tabs visible. Restore the same sort, position and comparison player when returning.
- Use separate views for different questions. In a squad list switch between selection, condition and season statistics. Keep player identity fixed while the columns change. Use numeric, stable sorting and sort missing values last. Never sort by undiscovered potential.
- In the live UI always distinguish an observed number, an estimate and an unknown. Show an interval or a dash with an accessible explanation. Estimated potential and report coverage describe different things. A 72% knowledge figure describes observed evidence, never a 72% chance of reaching the upper estimate.
- Show labels for units, competition scope and period. Show per-90 statistics alongside minutes. Mark small samples. Use the career currency and local formatting consistently. Historical totals and in-game dates must reconcile.

## Board A · decisions and memories

### Home

Top line includes club crest, season and date. Show league position, points and available transfer budget. Make the fixture playable without scrolling at default size. Show opponent, venue, competition and kickoff. If the XI is invalid show Fix lineup with a reason. Prevent duplicate advances. Beneath the action show the club between its two nearest league neighbors with rank, played, goal difference and points. At the top or bottom show the nearest two other sides. Tap for the full table. Show up to three inbox headlines ranked by deadline and impact. Surface an urgent expiring offer before kickoff. Put form and coming fixtures in the match preview. Keep social news optional.

### Scout report

Lead with a decision: sign, watch again or pass. Show age, nationality, positions, preferred foot, current club and last observation. Overview shows estimated ability, potential range, knowledge, fee and weekly wage estimate. Pair six role-relevant attributes, one strength and one risk with a specific observation. Show the cost, duration and question another assignment could resolve. If evidence is complete, replace Scout again with the next useful action. Offer Shortlist, Compare and Approach when available.

Example: Silva is £1.2m against £4.8m remaining, so the fee consumes 25% of the budget before wages. A seven-day assignment costs £2k. If the bid deadline is in four days, warn that waiting could lose the deal. The manager can still accept that risk. A scout might report that his vision exceeds the current starter’s but his strength is a concern.

Attributes opens technical, mental and physical estimates. History shows dated observations, recent minutes and earlier reports. Later, include a fee comparison from actual completed transfers of similar age, role and level. Show sample size, date range and missing evidence. Do not invent comparables or reveal hidden attributes. Add personality and style filters only for traits a scout has evidence for.

### Club legacy

Use an older likeness of the player, years, club totals, role-appropriate highlights, trophy counts, a dated timeline and induction reason. Explain the benefit in the affected units, including the remaining cap. View career opens season-by-season totals and the original report. Keep club and worldwide achievements separate. Show the path to induction while the hall is empty.

## Board B · everyday management

### Squad

Lead with formation, tactical approach and lineup validity. Show position, face, name, OVR, fitness and recent form per row. At default size aim for at least seven visible rows at 375 × 812 before scrolling. Show all eleven, bench and reserves in the scrollable list. Fitness view adds minutes, workload and availability. Stats view shows starts, goals, assists or keeper equivalents. Tapping a role offers eligible replacements with differences and warnings. Never require drag. Confirm lineup saves the selection without playing the match.

### Player profile

Keep a compact identity header. Overview shows role, condition, recent form, minutes, contract, wage and availability where known. Attributes groups position-relevant numbers and accessible bars by technical, mental and physical skills. Goalkeepers get their own group. Career shows season splits, honors, transfers and recorded milestones. Compare players keeps both names, the same units and signed differences visible. A striker with stronger finishing and weaker hold-up play needs both tradeoffs. Never compare a hidden true value to a scout estimate. Separate popularity and media exposure from football skills.

### Academy

Show intake count and readiness, with loans only when implemented. Prospects rows show name, position, age, current estimate and potential range. Training switches columns to plan, trend and recent minutes. Alumni tracks graduates across clubs. Selecting a prospect reveals a coach’s reason and likely first-team competition. Review promotion previews likely minutes and affected squad places before confirmation. A promotion is never a guaranteed starting spot.

## Supporting screens

Match report starts with score, scorers, debut or record and a short explanation linked to actual events. Expand to shots, possession, player statistics and league impact. Media posts open the source incident. Distinguish fan opinion from verified news. Award pages show the shortlist, votes by group and a checked total. Keep celebrations skippable and permanently accessible.

## Art production and validation

- Start with a stadium, two distinct original crest families, a small interchangeable portrait kit and an engraved treatment. No external image calls at runtime. Store stable appearance parameters independently of club, form and talent. Change kit on transfer, age gradually and use the underlying face in historical art. Preserve age and club at the time of each memory.
- First prove the same face at discovery, debut and retirement, plus varied faces at list size. Never encode ability, temperament or nationality in facial features or skin tone. Use editable text and live controls over separate image assets. Do not crop functioning screens from the concept board.
- Prioritize actual play on a narrow phone. Test safe-area padding, long names, larger text, contrast, touch, keyboard focus, reduced motion, missing images and save restoration. Verify both first-use and veteran saves. On desktop, pair list and detail where helpful.
- First visual checkpoint: show Home, Scout and an earned or explicitly labeled test-fixture Legacy screen using shared components, then continue the first batch. Use automated screenshots. Do not require a physical phone check at each milestone.

## Implementation checks

Treat the mockups as visual targets. Correct any inconsistent icons, numbers or sample labels. Select Home, Scout and Club on board A, Squad, Squad and Academy on board B when entered from those roots. A world honor illustrates the eventual global game. Use domestic awards in a domestic-only build. Hide unfinished controls. Do not hard-code Silva or any example record.

At 375 × 812 and 430 × 932, demonstrate a manager finding the points gap, checking whether scouting will finish before a deadline, comparing a prospect to an incumbent, planning a debut and reading an archived benefit. Test large text separately. Confirm no horizontal page scrolling, clipped amounts or accidental match advances.

## Design precedents

- [Football Manager · interface](https://www.footballmanager.com/fm26/features/fm26s-reimagined-user-interface) — combine fixture and inbox, open short summaries for detail.
- [Football Manager Mobile · recruitment](https://www.footballmanager.com/fm27/features/fm27-mobile-more-influence-your-fingertips) — consider observed traits alongside skills.
- [EA Sports FC · career](https://help.ea.com/en/articles/ea-sports-fc/career-mode/) — connect scouting assignments to squad needs.
- [Hattrick · transfer comparison](https://wiki.hattrick.org/wiki/Transfer_compare) — use similar sales to judge an asking price.

## Reference details to correct in code

The concept boards reuse some faces across unrelated players. Assign distinct identities and only reuse Silva’s own likeness across his career. A scouting target wears his current club’s kit or a neutral shirt until signed. Use the same navigation component across both boards. Render attribute bars from a single numeric scale rather than tracing the example lengths. A 72 stamina bar must be longer than a 70 pace bar. Keep list and note text in normal case where it improves legibility.
