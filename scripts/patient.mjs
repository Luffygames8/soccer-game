/**
 * A change reaches the device a moment after the screen shows it (docs/STATUS.md, open question 4), and later still on
 * a slow machine. These suites check what a saved career keeps, so every reload first waits until the
 * stored career has not changed for a quarter of a second. A write that starts later than that is still missed.
 * A reload that beats the save is a known limit of the game, and these suites do not look for it; tools/review/tour.mjs
 * reports how long the slowest save took.
 */
export function patient(page) {
  const reload = page.reload.bind(page);
  const stored = () => page.evaluate(() => Promise.all(['football-annual', 'football-annual-two-league'].map((name) => new Promise((resolve) => {
    const req = indexedDB.open(name, 1);
    // Only look: a store that does not exist yet must not be made here.
    req.onupgradeneeded = () => req.transaction.abort();
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const tx = req.result.transaction('career'), current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { req.result.close(); resolve(current.result ?? null); };
    };
  }))).then((all) => all.join('\n')));
  page.settled = async () => {
    const from = Date.now();
    for (let last = await stored(), same = 0; same < 3;) {
      if (Date.now() - from > 10_000) throw new Error('the career never stopped being written');
      await page.waitForTimeout(80);
      const now = await stored();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  };
  page.reload = async (options) => { await page.settled(); return reload(options); };
  return page;
}
