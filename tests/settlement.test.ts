import { expect, test } from 'vitest';
import { settledRight } from './settlement';
import type { Txn } from '../src/sim/types';

const entry = (key: string, clubId: string, amount: number): [string, Txn] => [key, { key, day: 1, clubId, amount, kind: 'transfer', note: '' }];
const sale = { status: 'completed' as const, fee: 500, buyer: 'b', seller: 's' };

test('a completed sale needs the buyer to pay and the seller to receive the fee', () => {
  expect(settledRight('b1', sale, new Map([entry('sale:b1', 's', 500), entry('fee:b1', 'b', -500)]))).toBe(true);
  // The right amount leaving the wrong club is not this sale.
  expect(settledRight('b1', sale, new Map([entry('sale:b1', 's', 500), entry('fee:b1', 'other', -500)]))).toBe(false);
  expect(settledRight('b1', sale, new Map([entry('sale:b1', 'other', 500), entry('fee:b1', 'b', -500)]))).toBe(false);
  expect(settledRight('b1', sale, new Map([entry('sale:b1', 's', 500)]))).toBe(false);
});

test('a sale that did not complete moves nothing', () => {
  expect(settledRight('b1', { ...sale, status: 'withdrawn' }, new Map())).toBe(true);
  expect(settledRight('b1', { ...sale, status: 'withdrawn' }, new Map([entry('fee:b1', 'b', -500)]))).toBe(false);
});
