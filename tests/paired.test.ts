// The arithmetic behind scripts/misread.mjs.
import { expect, test } from 'vitest';
// @ts-expect-error a plain script without types
import { average, paired, rate } from '../scripts/paired.mjs';

test('nobody released is not nobody signed', () => {
  const signed = (v: boolean[]) => rate(v, (x: boolean) => x);
  expect(signed([])).toBeNull();
  expect(signed([false])).toBe(0);
  // One signing from one release against an empty arm is no comparison, not a swing of 100 points.
  expect(paired([[signed([]), signed([true])]])).toMatchObject({ difference: null, twiceError: null, n: 0, of: 1 });
  expect(paired([[signed([]), signed([true])], [10, 20], [30, 50]])).toMatchObject({ game: 20, trial: 35, difference: 15, n: 2, of: 3, differences: [null, 10, 20] });
  expect(average([])).toBeNull();
});
