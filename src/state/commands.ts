import { joinAdventurer, obtainArtifact, recordDungeonClear } from '../domain/collection';
import { startCommercial, stopCommercial } from '../domain/commercial';
import type { StartCommercial } from '../domain/commercial';
import { fail, ok } from '../domain/types';
import type { ContentPack, GameEvent, GameState, Result, Tx } from '../domain/types';
import { depositItem, expandWarehouse, isPositiveCount, withdrawItem } from '../domain/warehouse';
import { settleWaiting } from '../simulation/advance';

/** demo/ 開頭的指令僅供測試資料包使用，正式資料包一律拒絕。 */
export type Command =
  | { type: 'warehouse/expand' }
  | ({ type: 'commercial/start' } & StartCommercial)
  | { type: 'commercial/stop'; slot: number }
  | { type: 'demo/upgradeCommercial'; track: 'commercialSlots' | 'commercialCrew' }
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

export const beginTx = (state: GameState, content: ContentPack): Tx => ({
  draft: structuredClone(state),
  content,
  events: [],
});

/** 在副本上執行規則，成功才交出新狀態；失敗時原狀態完全不變。 */
export function transact<T>(
  state: GameState,
  content: ContentPack,
  run: (tx: Tx) => Result<T>,
): Result<Committed<T>> {
  const tx = beginTx(state, content);
  const result = run(tx);
  return result.ok ? ok({ state: tx.draft, events: tx.events, value: result.value }) : result;
}

/** 執行指令，並讓等待中的行動立即依新的資源狀態恢復。 */
export function runCommand(tx: Tx, command: Command): Result {
  const result = execute(tx, command);
  if (result.ok) settleWaiting(tx);
  return result;
}

function execute(tx: Tx, command: Command): Result {
  if (command.type.startsWith('demo/') && tx.content.id !== 'demo') return fail('demo_only');
  switch (command.type) {
    case 'warehouse/expand':
      return expandWarehouse(tx);
    case 'commercial/start':
      return startCommercial(tx, command);
    case 'commercial/stop':
      return stopCommercial(tx, command.slot);
    case 'demo/upgradeCommercial': {
      const { config } = tx.content;
      const tiers = command.track === 'commercialSlots' ? config.commercialSlotCounts : config.commercialCrewSizes;
      if (tx.draft.upgrades[command.track] >= tiers.length - 1) return fail('already_owned');
      tx.draft.upgrades[command.track] += 1;
      return ok(undefined);
    }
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
