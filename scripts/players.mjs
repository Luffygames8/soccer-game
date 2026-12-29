/**
 * Find a player on screen by their ID in the save, because two players may show the same name.
 * A build that marks rows and the player page with data-player is read by that. Older builds are read from the
 * person React drew the element for, which is the same ID and needs nothing added to the game for a test.
 */
const rows = '.screen .row:has(.portrait)';
const idOf = `(el) => {
  if (el.closest('[data-player]')) return el.closest('[data-player]').dataset.player;
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  for (let f = el[key]; f; f = f.return) {
    const id = f.memoizedProps?.person?.id ?? (typeof f.type === 'function' ? f.memoizedProps?.id : undefined);
    if (id) return id;
  }
  return null;
}`;
/** The IDs of the players listed on the screen, in order. */
export const listed = (page) => page.evaluate(`[...document.querySelectorAll('${rows}')].map(${idOf})`);
/** The row of exactly this player, once it is there. */
export async function rowOf(page, id) {
  for (const until = Date.now() + 10_000; ;) {
    const at = (await listed(page)).indexOf(id);
    if (at >= 0) return page.locator(rows).nth(at);
    if (Date.now() > until) throw new Error(`player ${id} is not listed on this screen`);
    await page.waitForTimeout(50);
  }
}
/** Whose page is open. */
export async function shownPlayer(page) {
  await page.locator('.identity').waitFor();
  return page.evaluate(`(${idOf})(document.querySelector('.identity'))`);
}
