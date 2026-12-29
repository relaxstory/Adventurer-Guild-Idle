import { registerItem } from './collection';
import { guildLevel } from './guild';
import type { GameConfig } from './params';
import { fail, ok } from './types';
import type { GameState, ItemStack, Result, Tx } from './types';

export const isPositiveCount = (n: number): boolean => Number.isSafeInteger(n) && n > 0;

export const warehouseCapacity = (state: GameState, config: GameConfig): number =>
  config.warehouseInitialSlots + state.upgrades.warehouse;

/** 格數依物品種類計算，與堆疊數量及標籤數無關（§9.1）。 */
export const warehouseUsedSlots = (state: GameState): number => Object.keys(state.warehouse).length;

export const itemCount = (state: GameState, itemId: string): number => state.warehouse[itemId] ?? 0;

/** 已有相同種類可無限堆疊；新種類則需要空格。 */
export function canStore(state: GameState, config: GameConfig, itemId: string): boolean {
  return itemCount(state, itemId) > 0 || warehouseUsedSlots(state) < warehouseCapacity(state, config);
}

/**
 * 正式入庫。所有物品來源（生產、掉落、暫存移入、購買）都必須經過這裡，
 * 因為首次圖鑑登錄與 GP 判斷只在正式入庫時發生（§7.1、§9.4）。
 */
export function depositItem(tx: Tx, itemId: string, count: number): Result {
  const { draft, content } = tx;
  if (!content.items.has(itemId)) return fail('unknown_id');
  const total = itemCount(draft, itemId) + count;
  if (!isPositiveCount(count) || !isPositiveCount(total)) return fail('invalid_quantity');
  if (!canStore(draft, content.config, itemId)) return fail('warehouse_full');
  draft.warehouse[itemId] = total;
  registerItem(tx, itemId);
  return ok(undefined);
}

/** 整批入庫：只要有一種放不下就全部不入庫，因此呼叫端可安全重試而不會重複發放。 */
export function depositAll(tx: Tx, stacks: readonly ItemStack[]): Result {
  const { draft, content } = tx;
  const newKinds = stacks.filter((s) => itemCount(draft, s.itemId) === 0).length;
  if (warehouseUsedSlots(draft) + newKinds > warehouseCapacity(draft, content.config) && newKinds > 0) {
    return fail('warehouse_full');
  }
  for (const { itemId, count } of stacks) {
    if (!content.items.has(itemId)) return fail('unknown_id');
    if (!isPositiveCount(count) || !isPositiveCount(itemCount(draft, itemId) + count)) return fail('invalid_quantity');
  }
  for (const { itemId, count } of stacks) depositItem(tx, itemId, count);
  return ok(undefined);
}

export const hasItems = (state: GameState, stacks: readonly ItemStack[]): boolean =>
  stacks.every((s) => itemCount(state, s.itemId) >= s.count);

/** 扣除物品；歸零時釋出格數。圖鑑與 GP 不受影響。 */
export function withdrawItem(tx: Tx, itemId: string, count: number): Result {
  if (!isPositiveCount(count)) return fail('invalid_quantity');
  const held = itemCount(tx.draft, itemId);
  if (held < count) return fail('insufficient_items');
  if (held === count) delete tx.draft.warehouse[itemId];
  else tx.draft.warehouse[itemId] = held - count;
  return ok(undefined);
}

/** 下一次擴建費用 = 首次費用 + 已完成次數 × 固定增額（§9.5）；參數未定案時為 null。 */
export function warehouseExpansionCost(state: GameState, config: GameConfig): number | null {
  const { warehouseExpansionFirstCost: first, warehouseExpansionCostStep: step } = config;
  if (first === null || step === null) return null;
  return first + state.upgrades.warehouse * step;
}

export function expandWarehouse(tx: Tx): Result {
  const { draft, content } = tx;
  const cost = warehouseExpansionCost(draft, content.config);
  if (cost === null) return fail('not_configured');
  const required = content.config.warehouseExpansionRequiredLevel;
  if (required !== null && guildLevel(draft.guildGp, content.config) < required) return fail('guild_level_too_low');
  if (draft.gold < cost) return fail('insufficient_gold');
  draft.gold -= cost;
  draft.upgrades.warehouse += 1;
  return ok(undefined);
}
