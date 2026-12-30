import type { GameConfig } from './params';
import type { Condition, GameState } from './types';

/** 各級的累積 GP 門檻，第 n 個元素對應 Lv.(n+2)（G-2）。 */
export function guildThresholds(config: GameConfig): number[] {
  const thresholds: number[] = [];
  let step = config.guildLevelBaseGp;
  let total = 0;
  for (let level = 2; level <= config.guildMaxLevel; level += 1) {
    total += step;
    thresholds.push(total);
    step = Math.ceil(step * config.guildLevelGrowth);
  }
  return thresholds;
}

/** 依累積總 GP 直接換算等級，因此一次跨越多個門檻也會得到正確結果（§7.2）。 */
export const guildLevel = (gp: number, config: GameConfig): number =>
  1 + guildThresholds(config).filter((needed) => gp >= needed).length;

/** 下一級的累積 GP 門檻；已達最高級時為 null，GP 仍可繼續累積。 */
export const nextLevelThreshold = (gp: number, config: GameConfig): number | null =>
  guildThresholds(config).find((needed) => gp < needed) ?? null;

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
