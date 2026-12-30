import { requestStop, retreat, startCombat } from '../domain/combat';
import { joinAdventurer, obtainArtifact, recordDungeonClear } from '../domain/collection';
import { reconfigureCommercial, startCommercial, stopCommercial } from '../domain/commercial';
import type { CrewRequest, StartCommercial } from '../domain/commercial';
import { addExp } from '../domain/expPool';
import { earnGold } from '../domain/gold';
import { discardLoot, takeAllLoot, takeLoot } from '../domain/loot';
import { promoteAdventurer } from '../domain/promotion';
import { assignShop, buyItem, sellItem, unassignShop } from '../domain/shop';
import type { Trade } from '../domain/shop';
import { recruitDirectly, recruitFromTavern, refreshTavern } from '../domain/tavern';
import { fail, ok } from '../domain/types';
import type { CombatSetup, ContentPack, GameEvent, GameState, GuildUpgradeTrack, ItemStack, Result, Stage, Tx } from '../domain/types';
import { purchaseUpgrade } from '../domain/upgrades';
import { depositItem, expandWarehouse, isPositiveCount, withdrawItem } from '../domain/warehouse';
import { settleWaiting } from '../simulation/advance';

/** demo/ 開頭的指令僅供測試資料包使用，正式資料包一律拒絕。 */
export type Command =
  | { type: 'warehouse/expand' }
  | ({ type: 'commercial/start' } & StartCommercial)
  | ({ type: 'commercial/reconfigure' } & CrewRequest)
  /** acceptedLoss：玩家在確認視窗同意捨棄的物品；沒有損失時為空陣列。 */
  | { type: 'commercial/stop'; slot: number; acceptedLoss: readonly ItemStack[] }
  | { type: 'adventurer/promote'; adventurerId: string; to: Stage }
  | { type: 'guild/upgrade'; track: GuildUpgradeTrack; targetTier: number }
  | ({ type: 'shop/sell' | 'shop/buy' } & Trade)
  | { type: 'shop/assign'; adventurerId: string }
  | { type: 'shop/unassign' }
  | { type: 'tavern/refresh' }
  | { type: 'tavern/recruit' | 'tavern/recruitDirect'; adventurerId: string }
  | { type: 'combat/start'; setup: CombatSetup }
  | { type: 'combat/stopAfterRound'; stop: boolean }
  /** round：玩家確認撤退時的輪次。 */
  | { type: 'combat/retreat'; round: number }
  | { type: 'loot/take'; itemId: string }
  | { type: 'loot/takeAll' }
  | { type: 'loot/discard'; itemId: string; count: number }
  | { type: 'demo/grantExp'; amount: number }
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
      return stopCommercial(tx, command.slot, command.acceptedLoss);
    case 'commercial/reconfigure':
      return reconfigureCommercial(tx, command);
    case 'adventurer/promote':
      return promoteAdventurer(tx, command.adventurerId, command.to);
    case 'guild/upgrade':
      return purchaseUpgrade(tx, command.track, command.targetTier);
    case 'shop/sell':
      return sellItem(tx, command);
    case 'shop/buy':
      return buyItem(tx, command);
    case 'shop/assign':
      return assignShop(tx, command.adventurerId);
    case 'shop/unassign':
      return unassignShop(tx);
    case 'tavern/refresh':
      return refreshTavern(tx);
    case 'tavern/recruit':
      return recruitFromTavern(tx, command.adventurerId);
    case 'tavern/recruitDirect':
      return recruitDirectly(tx, command.adventurerId);
    case 'combat/start':
      return startCombat(tx, command.setup);
    case 'combat/stopAfterRound':
      return requestStop(tx, command.stop);
    case 'combat/retreat':
      return retreat(tx, command.round);
    case 'loot/take':
      return takeLoot(tx, command.itemId);
    case 'loot/takeAll':
      return takeAllLoot(tx);
    case 'loot/discard':
      return discardLoot(tx, command.itemId, command.count);
    case 'demo/grantGold':
      return isPositiveCount(command.amount) ? earnGold(tx, command.amount) : fail('invalid_quantity');
    case 'demo/grantExp':
      if (!isPositiveCount(command.amount)) return fail('invalid_quantity');
      addExp(tx, command.amount);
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
