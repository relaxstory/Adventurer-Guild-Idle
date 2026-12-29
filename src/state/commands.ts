import { joinAdventurer, obtainArtifact, recordDungeonClear } from '../domain/collection';
import { fail, ok } from '../domain/types';
import type { ContentPack, GameEvent, GameState, Result, Tx } from '../domain/types';
import { depositItem, expandWarehouse, isPositiveCount, withdrawItem } from '../domain/warehouse';

/** demo/ 開頭的指令僅供測試資料包使用，正式資料包一律拒絕。 */
export type Command =
  | { type: 'warehouse/expand' }
  | { type: 'demo/grantGold'; amount: number }
  | { type: 'demo/depositItem'; itemId: string; count: number }
  | { type: 'demo/withdrawItem'; itemId: string; count: number }
  | { type: 'demo/joinAdventurer'; adventurerId: string }
  | { type: 'demo/obtainArtifact'; artifactId: string }
  | { type: 'demo/clearDungeon'; dungeonId: string };

export interface Committed<T> {
  state: GameState;
  events: GameEvent[];
  value: T;
}

/** 在副本上執行規則，成功才交出新狀態；失敗時原狀態完全不變。 */
export function transact<T>(
  state: GameState,
  content: ContentPack,
  run: (tx: Tx) => Result<T>,
): Result<Committed<T>> {
  const tx: Tx = { draft: structuredClone(state), content, events: [] };
  const result = run(tx);
  return result.ok ? ok({ state: tx.draft, events: tx.events, value: result.value }) : result;
}

export function runCommand(tx: Tx, command: Command): Result {
  if (command.type.startsWith('demo/') && tx.content.id !== 'demo') return fail('demo_only');
  switch (command.type) {
    case 'warehouse/expand':
      return expandWarehouse(tx);
    case 'demo/grantGold':
      if (!isPositiveCount(command.amount) || !isPositiveCount(tx.draft.gold + command.amount)) {
        return fail('invalid_quantity');
      }
      tx.draft.gold += command.amount;
      return ok(undefined);
    case 'demo/depositItem':
      return depositItem(tx, command.itemId, command.count);
    case 'demo/withdrawItem':
      return withdrawItem(tx, command.itemId, command.count);
    case 'demo/joinAdventurer':
      return joinAdventurer(tx, command.adventurerId);
    case 'demo/obtainArtifact':
      return obtainArtifact(tx, command.artifactId);
    case 'demo/clearDungeon':
      return recordDungeonClear(tx, command.dungeonId);
  }
}
