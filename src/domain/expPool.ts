import type { GameConfig } from './params';
import type { GameState, Tx } from './types';

export function expPoolCapacity(state: GameState, config: GameConfig): number {
  const tiers = config.expPoolCapacities;
  return tiers[Math.min(state.upgrades.expPool, tiers.length - 1)] ?? 0;
}

/** 存入共用經驗池；溢出部分直接捨棄並回報數量（§4.3）。 */
export function addExp(tx: Tx, amount: number): { gained: number; wasted: number } {
  const room = Math.max(0, expPoolCapacity(tx.draft, tx.content.config) - tx.draft.expPool);
  const gained = Math.min(amount, room);
  tx.draft.expPool += gained;
  return { gained, wasted: amount - gained };
}
