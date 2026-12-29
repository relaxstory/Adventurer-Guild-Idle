import type { GameConfig } from './params';
import type { Condition, GameState } from './types';

/** 依累積總 GP 直接換算等級，因此一次跨越多個門檻也會得到正確結果（§7.2）。 */
export function guildLevel(gp: number, config: GameConfig): number {
  const thresholds = config.guildLevelThresholds ?? [];
  return 1 + thresholds.filter((needed) => gp >= needed).length;
}

/** 下一級的累積 GP 門檻；門檻尚未定案或已達最高級時為 null。 */
export function nextLevelThreshold(gp: number, config: GameConfig): number | null {
  return config.guildLevelThresholds?.find((needed) => gp < needed) ?? null;
}

export function meetsCondition(state: GameState, config: GameConfig, condition: Condition | null): boolean {
  if (condition === null) return true;
  switch (condition.type) {
    case 'guildLevel':
      return guildLevel(state.guildGp, config) >= condition.level;
    case 'hasAdventurer':
      return Object.hasOwn(state.adventurers, condition.adventurerId);
    case 'dungeonCleared':
      return (state.dungeonClears[condition.dungeonId] ?? 0) > 0;
    case 'collected':
      return Object.hasOwn(state.collection, condition.nodeId);
    case 'all':
      return condition.conditions.every((c) => meetsCondition(state, config, c));
    case 'any':
      return condition.conditions.some((c) => meetsCondition(state, config, c));
  }
}
