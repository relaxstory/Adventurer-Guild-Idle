import { joinAdventurer } from './collection';
import { spendGold } from './gold';
import { meetsCondition } from './guild';
import type { GameConfig } from './params';
import { nextFloat } from './rng';
import { tierValue } from './tiers';
import { fail, ok } from './types';
import type { AdventurerDef, ContentPack, GameState, RecruitDef, Result, Tx } from './types';

type Recruitable = AdventurerDef & { recruit: RecruitDef };

export const tavernCapacity = (state: GameState, config: GameConfig): number =>
  tierValue(config.tavernOfferSizes, state.upgrades.tavernOffers);

/** 實際刷新費：減免以基礎費計算、無條件進位、不低於最低費用（T-2）。 */
export function tavernRefreshCost(state: GameState, config: GameConfig): number {
  const discount = tierValue(config.tavernDiscountPercents, state.upgrades.tavernDiscount);
  return Math.max(config.tavernMinRefreshCost, Math.ceil((config.tavernRefreshCost * (100 - discount)) / 100));
}

/** 尚未加入且符合條件、以指定途徑招募的角色。 */
export function recruitCandidates(state: GameState, content: ContentPack, via: RecruitDef['via']): Recruitable[] {
  return [...content.adventurers.values()].filter(
    (a): a is Recruitable =>
      a.recruit?.via === via &&
      !Object.hasOwn(state.adventurers, a.id) &&
      meetsCondition(state, content.config, a.recruit.condition),
  );
}

/** 依權重不重複抽選；角色少於容量時留空位（T-6）。 */
function drawOffers(tx: Tx): void {
  const { draft, content } = tx;
  const pool = recruitCandidates(draft, content, 'tavern');
  draft.tavern.offers = Array.from({ length: tavernCapacity(draft, content.config) }, () => {
    if (pool.length === 0) return null;
    let roll = nextFloat(draft.rng) * pool.reduce((sum, a) => sum + a.recruit.weight, 0);
    let index = pool.findIndex((a) => (roll -= a.recruit.weight) < 0);
    if (index < 0) index = pool.length - 1; // 浮點累減的邊界保護
    return pool.splice(index, 1)[0]!.id;
  });
}

/** 開局免費名單，整場遊戲只產生一次；M2 以前的存檔於首次載入時補發（T-3）。 */
export function initializeTavern(tx: Tx): void {
  if (tx.draft.tavern.initialized) return;
  drawOffers(tx);
  tx.draft.tavern.initialized = true;
}

export function refreshTavern(tx: Tx): Result {
  const { draft, content } = tx;
  if (recruitCandidates(draft, content, 'tavern').length === 0) return fail('no_candidates');
  const paid = spendGold(tx, tavernRefreshCost(draft, content.config));
  if (!paid.ok) return paid;
  drawOffers(tx);
  return ok(undefined);
}

function recruit(tx: Tx, adventurerId: string, via: RecruitDef['via']): Result {
  const candidate = recruitCandidates(tx.draft, tx.content, via).find((a) => a.id === adventurerId);
  if (!candidate) return fail(Object.hasOwn(tx.draft.adventurers, adventurerId) ? 'already_owned' : 'locked');
  const paid = spendGold(tx, candidate.recruit.cost);
  return paid.ok ? joinAdventurer(tx, adventurerId) : paid;
}

/** 從名單招募；欄位留空，其他欄位不變（§8.2）。 */
export function recruitFromTavern(tx: Tx, adventurerId: string): Result {
  const { offers } = tx.draft.tavern;
  const index = offers.indexOf(adventurerId);
  if (index < 0) return fail('not_offered');
  const joined = recruit(tx, adventurerId, 'tavern');
  if (joined.ok) offers[index] = null;
  return joined;
}

/** 特殊冒險者達成條件後直接加入，不經酒館（§8.1）。 */
export const recruitDirectly = (tx: Tx, adventurerId: string): Result => recruit(tx, adventurerId, 'direct');
