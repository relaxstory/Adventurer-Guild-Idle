import { fail, ok } from './types';
import type { Result, Tx } from './types';

/** 扣除金幣；費用可為 0（例如免費加入），但不可為負或非整數。 */
export function spendGold(tx: Tx, amount: number): Result {
  if (!Number.isSafeInteger(amount) || amount < 0) return fail('invalid_quantity');
  if (tx.draft.gold < amount) return fail('insufficient_gold');
  tx.draft.gold -= amount;
  return ok(undefined);
}

export function earnGold(tx: Tx, amount: number): Result {
  const total = tx.draft.gold + amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(total)) return fail('invalid_quantity');
  tx.draft.gold = total;
  return ok(undefined);
}
