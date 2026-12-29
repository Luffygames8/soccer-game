# Phone screens pass (awaiting review)

Branch `claude/project-thread-546iaj`, cut from `4912c43`. Presentation only: no change to `src/sim`, saves, artwork or rules. Not merged.

| Found | Changed |
|---|---|
| One tap on Accept, or on asking for more, could sell a player for good | Both ask first and say when the player leaves |
| Renew, Promote and Release sat under the whole development plan | They come straight after the key skills |
| Only 3 inbox messages could ever be opened | "Show all" lists the rest |
| Contract end dates were visible only one player at a time | Squad has a Contracts view: age, wage, last season, ⚠ on those ending. Home lists lapsing players at season end |
| No way to see past results or coming fixtures; club names in the table did nothing | "Results and fixtures" on Home, and every club in the full table opens its page |
| Column headings did not line up with their figures; names broke mid-word on small phones | Shared column widths; tighter columns under 336 px |
| At 150% text, some screens scrolled sideways and names shrank to a few letters | Tabs and figures wrap; figures drop below the name |
| The phone's back button and edge swipe left the game from any screen | They go back one screen and keep the place in a list (`App.tsx`, one history entry per screen). A new or imported career starts afresh |
| Asking for more made the offer vanish without a word; agreed sales were listed nowhere | Home says what came of it and lists sales waiting for the window |
| Nominate links looked attached to the next player | Button names the player |
| Finances listed raw keys | Labelled rows, sales and signings apart, net total |
| Delegation settings were unexplained | One line each, checked against `src/sim` |
| Second tap of a double tap could press a button that had just moved under the thumb | Ignored on the player page and for player cards on Home |
| Second tap on Decline could answer the next offer, or play the match once the last offer was gone | Ignored for half a second after an answer |
| News of a rival in the manager's own league led nowhere | Its Club button opens the same limited page as the league table |
| Screen reader and keyboard | Figures are read with their heading, focus follows the screen, arrow keys move between tabs |

**Limits kept.** A rival's page in the manager's own league lists seniors only (the Scout League tab already does). It leaves out the academy and players released without appearing, and gives only scores for matches between two rivals, because player marks there would be free scouting.

**For review.** Whether rivals' match reports should open; whether the Contracts view should put lapsing players first.

**Not changed.** "Ashford want a AM" comes from `src/sim`.

**Checks.** `npm run e2e:screens` (new) covers 320×568, 390×844, 390×844 at 150% text and 844×390, plus the paths above. Emulated Chromium, not a real iPhone. Two independent audits (general-purpose agent with the code-auditor brief, opus; self-reported `claude-opus-5-6`). The first found two high, three medium and five low points; all were fixed except the Interest button. The second read those fixes and the back navigation and found nothing high, three medium and three low points (plus two suspected): silent counter-offers, the wording of sales outside a window, the double-tap guard on a slow phone, and history edge cases. All were corrected except one low point, below. These last corrections were tested but not audited a third time.

**History rules.** A reload opens Home and keeps the screens before and after it. The Back arrow always goes to the screen this one was opened from, also after a reload and Forward. A new or imported career steps back over the old one's entries, so nothing of it is reachable by Back or Forward, even when an earlier copy of the same career is imported.

**Known limits.** A browser keeps about 50 entries. Past that, after going back and then starting a new career, older steps may each show the new Home. A second press of the Back arrow within 0.35 s is ignored.

**Third pass (after the independent review).** The code-auditor agent (self-reported `claude-opus-5-6`) read the history and tap changes: nothing high, two medium and three low points. Four are fixed, with new or stricter checks for the two medium ones; the fifth is the 50-entry limit above. These last fixes were tested, not audited again. `.github/workflows/phone-screens.yml` runs `e2e:screens` in Chromium and WebKit; locally only Chromium is available. Emulation, not a real iPhone.

**A test to watch.** One `npm run e2e` run failed at 430 px in the hidden-figure step ("opened the wrong player") and the next run of the same build passed. That step uses a random career and picks a row by initial and surname; in 13 of 200 sampled careers another listed senior shares them. This is the likely cause, not a confirmed one for that run.
