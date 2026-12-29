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
| Nominate links looked attached to the next player | Button names the player |
| Finances listed raw keys | Labelled rows, sales and signings apart, net total |
| Delegation settings were unexplained | One line each, checked against `src/sim` |
| Second tap of a double tap could press a button that had just moved under the thumb | Ignored on the player page and for player cards on Home |
| Screen reader and keyboard | Figures are read with their heading, focus follows the screen, arrow keys move between tabs |

**Limits kept.** A rival's page in the manager's own league lists seniors only (the Scout League tab already does). It leaves out the academy and players released without appearing, and gives only scores for matches between two rivals, because player marks there would be free scouting.

**For review.** Whether rivals' match reports should open; whether the Contracts view should put lapsing players first.

**Not changed.** "Ashford want a AM" comes from `src/sim`. Interest news still has a Club button only for clubs abroad (`Interest.tsx`, being worked on elsewhere).

**Checks.** `npm run e2e:screens` (new) covers 320×568, 390×844, 390×844 at 150% text and 844×390, plus the paths above. Emulated Chromium, not a real iPhone. An independent code audit (general-purpose agent with the code-auditor brief, opus; self-reported `claude-opus-5-6`) found two high, three medium and five low points. All were fixed except the Interest button; the fixes were not re-audited.
