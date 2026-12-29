// Whether a sale of the manager's player settled as agreed: used by the offer measurement and its test.
import type { Bid, Txn } from '../src/sim/types';

type Sale = Pick<Bid, 'status' | 'fee' | 'buyer' | 'seller'>;

/** A completed sale is the same fee leaving that buyer and reaching that seller; any other sale moves nothing. */
export function settledRight(id: string, sale: Sale, ledger: Map<string, Txn>): boolean {
  const got = ledger.get(`sale:${id}`), paid = ledger.get(`fee:${id}`);
  if (sale.status !== 'completed') return !got && !paid;
  return got?.clubId === sale.seller && got.amount === sale.fee && paid?.clubId === sale.buyer && paid.amount === -sale.fee;
}
