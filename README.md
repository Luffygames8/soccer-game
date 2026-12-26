# soccer-game

An illustrated football management game for a phone (working title). Eight invented clubs, one league, a career with no end date.

## Play

Needs Node 22 or later.

```bash
git clone https://github.com/Luffygames8/soccer-game.git
cd soccer-game
git checkout claude/awesome-thompson-el0eox
npm ci
npm run build && npm run preview      # then open the printed address
```

On a phone on the same Wi-Fi, open the "Network" address that `preview` prints. Over plain `http` on a
network address browsers disable offline caching; it works on `localhost` or behind `https`.

A career saves on the device after every action. Club → Settings exports or imports it.

### First ten minutes
1. **Scout**: open a trialist, *Scout again* (7 days, £2k).
2. **Home**: *Wait for scout report first*.
3. Sign, promote if they went to the academy, *Promise a start next match*.
4. Offers and interviews that would lapse pause the calendar: answer them, or turn the offers down.
5. **Home**: *Play match*. Fourteen rounds, then *Finish season*.

Club → Settings → *Preview test fixture* shows Hall of Fame induction quickly. It is labelled and never overwrites your career.

## Develop

`npm run dev` · `npm run typecheck` · `npm test` · `npm run build` · `npm run e2e` (needs a build, and `npx playwright install chromium` once) · `npm run longrun`

`src/sim` is the game with no browser code. `src/ui` draws it. `docs/STATUS.md` is the resume point.
