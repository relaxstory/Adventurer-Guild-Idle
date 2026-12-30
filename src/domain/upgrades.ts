import { spendGold } from './gold';
import { guildLevel } from './guild';
import type { GameConfig } from './params';
import { fail, ok } from './types';
import type { GuildUpgradeTrack, Result, Tx } from './types';
import { hasItems, withdrawItem } from './warehouse';

/** 各擴建在每個階段的效果數值；第 0 個為初始值。 */
export function upgradeEffects(config: GameConfig, track: GuildUpgradeTrack): readonly number[] {
  switch (track) {
    case 'combatParty':
      return config.combatPartySizes;
    case 'combatConsumables':
      return config.consumableSlotCounts;
    case 'commercialSlots':
      return config.commercialSlotCounts;
    case 'commercialCrew':
      return config.commercialCrewSizes;
    case 'tavernOffers':
      return config.tavernOfferSizes;
    case 'tavernDiscount':
      return config.tavernDiscountPercents;
    case 'expPool':
      return config.expPoolCapacities;
    case 'shopStation':
      return [0, 1];
  }
}

/** 購買下一階段；達到公會等級只取得資格，仍需支付成本，且不消耗 GP（G-4）。 */
export function purchaseUpgrade(tx: Tx, track: GuildUpgradeTrack, targetTier: number): Result {
  const { draft, content } = tx;
  const def = content.guildUpgrades.get(track);
  if (!def) return fail('unknown_id');
  const done = draft.upgrades[track];
  const step = def.steps[done];
  if (!step) return fail('max_tier');
  if (targetTier !== done + 1) return fail('stale_request');
  if (guildLevel(draft.guildGp, content.config) < step.requiredLevel) return fail('guild_level_too_low');
  if (step.cost === null) return fail('not_configured');
  if (!hasItems(draft, step.cost.items)) return fail('insufficient_items');
  const paid = spendGold(tx, step.cost.gold);
  if (!paid.ok) return paid;
  for (const { itemId, count } of step.cost.items) withdrawItem(tx, itemId, count);
  draft.upgrades[track] = targetTier;
  return ok(undefined);
}
