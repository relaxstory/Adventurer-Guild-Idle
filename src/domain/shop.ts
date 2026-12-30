import { earnGold, spendGold } from './gold';
import { meetsCondition } from './guild';
import type { GameConfig } from './params';
import { fail, ok } from './types';
import type { ContentPack, GameState, ItemDef, Result, ShopSkill, Tx } from './types';
import { depositItem, isPositiveCount, withdrawItem } from './warehouse';

/** 金額只以整數運算，僅在最後相除，避免 1.15 之類的浮點誤差讓取整差 1（S-3）。 */
const PERCENT = 100;

export const sellPriceAt = (base: number, bonusPercent: number, config: GameConfig): number =>
  Math.floor((base * (PERCENT + Math.min(bonusPercent, config.sellBonusCapPercent))) / PERCENT);

export const buyPriceAt = (base: number, discountPercent: number, config: GameConfig): number => {
  const multiplierPercent = Math.round(config.buyPriceMultiplier * PERCENT);
  const discount = Math.min(discountPercent, config.buyDiscountCapPercent);
  return Math.ceil((base * multiplierPercent * (PERCENT - discount)) / (PERCENT * PERCENT));
};

export const isStationReady = (state: GameState): boolean =>
  state.shop !== null && state.lastSimulatedAt >= state.shop.readyAt;

/** 目前生效的商店技能：僅限準備完成的駐派角色，並依其當下階段（S-4、S-6）。 */
export function activeShopSkills(state: GameState, content: ContentPack): readonly ShopSkill[] {
  if (!state.shop || !isStationReady(state)) return [];
  const stage = state.adventurers[state.shop.adventurerId]?.stage;
  return (stage && content.adventurers.get(state.shop.adventurerId)?.stages?.[stage].shopSkills) ?? [];
}

const appliesTo = (skill: ShopSkill, item: ItemDef): boolean =>
  skill.filter === null || skill.filter.itemIds.includes(item.id) || skill.filter.tags.some((t) => item.tags.includes(t));

/** 物品目前的單價；不可買、不可賣或價格未定案時為 null。 */
export function shopPrices(state: GameState, content: ContentPack, item: ItemDef): { sell: number | null; buy: number | null } {
  if (item.baseSellPrice === null) return { sell: null, buy: null };
  const total = (kind: ShopSkill['kind']): number =>
    activeShopSkills(state, content)
      .filter((s) => s.kind === kind && appliesTo(s, item))
      .reduce((sum, s) => sum + s.percent, 0);
  return {
    sell: item.sellable ? sellPriceAt(item.baseSellPrice, total('sellBonus'), content.config) : null,
    buy: item.buyable ? buyPriceAt(item.baseSellPrice, total('buyDiscount'), content.config) : null,
  };
}

export interface Trade {
  itemId: string;
  count: number;
  /** 玩家確認時看到的單價；與現價不同時拒絕成交。 */
  unitPrice: number;
}

export function sellItem(tx: Tx, { itemId, count, unitPrice }: Trade): Result {
  const item = tx.content.items.get(itemId);
  if (!item) return fail('unknown_id');
  const { sell } = shopPrices(tx.draft, tx.content, item);
  if (sell === null) return fail('not_sellable');
  if (sell !== unitPrice) return fail('price_changed');
  const taken = withdrawItem(tx, itemId, count);
  return taken.ok ? earnGold(tx, sell * count) : taken;
}

export function buyItem(tx: Tx, { itemId, count, unitPrice }: Trade): Result {
  const { draft, content } = tx;
  const item = content.items.get(itemId);
  if (!item) return fail('unknown_id');
  const { buy } = shopPrices(draft, content, item);
  if (buy === null) return fail('not_buyable');
  if (!meetsCondition(draft, content.config, item.buyCondition)) return fail('locked');
  if (buy !== unitPrice) return fail('price_changed');
  if (!isPositiveCount(count)) return fail('invalid_quantity');
  const paid = spendGold(tx, buy * count);
  return paid.ok ? depositItem(tx, itemId, count) : paid;
}

/** 駐派或更換人員；每次都重新計算準備時間（§10.2）。 */
export function assignShop(tx: Tx, adventurerId: string): Result {
  const { draft, content } = tx;
  if (draft.upgrades.shopStation === 0) return fail('not_unlocked');
  const adventurer = Object.hasOwn(draft.adventurers, adventurerId) ? draft.adventurers[adventurerId] : undefined;
  if (!adventurer) return fail('unknown_id');
  if (adventurer.assignment.kind !== 'idle') return fail('adventurer_busy');
  releaseStation(tx);
  adventurer.assignment = { kind: 'shop' };
  draft.shop = {
    adventurerId,
    assignedAt: draft.lastSimulatedAt,
    readyAt: draft.lastSimulatedAt + content.config.shopPrepMs,
  };
  return ok(undefined);
}

function releaseStation({ draft }: Tx): void {
  const current = draft.shop && draft.adventurers[draft.shop.adventurerId];
  if (current) current.assignment = { kind: 'idle' };
  draft.shop = null;
}

export function unassignShop(tx: Tx): Result {
  if (tx.draft.shop === null) return fail('slot_empty');
  releaseStation(tx);
  return ok(undefined);
}
