/**
 * A change reaches the device a moment after the screen shows it (docs/STATUS.md, open question 4), and later still on
 * a slow machine. These suites check what a saved career keeps, so every reload first waits for writing to stop.
 * A reload that beats the save is a known limit of the game, not something to discover at random here.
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
    for (let last = await stored(), same = 0; same < 3;) {
      await page.waitForTimeout(80);
      const now = await stored();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  };
  page.reload = async (options) => { await page.settled(); return reload(options); };
  return page;
}
