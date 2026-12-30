import type { GameConfig } from './params';
import type { Condition, GameState, Tx } from './types';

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

/** GP 可直接達到的等級；一次跨越多個門檻也會得到正確結果。實際等級請讀 state.guildLevel（X-3）。 */
export const levelForGp = (gp: number, config: GameConfig): number =>
  1 + guildThresholds(config).filter((needed) => gp >= needed).length;

/** 目前等級升級所需的累積 GP；已達最高級時為 null，GP 仍可繼續累積。 */
export const nextLevelThreshold = (level: number, config: GameConfig): number | null =>
  guildThresholds(config)[level - 1] ?? null;

/** 依目前 GP 升級；只升不降（X-3）。 */
export function raiseGuildLevel({ draft, content, events }: Tx): void {
  const to = levelForGp(draft.guildGp, content.config);
  if (to <= draft.guildLevel) return;
  events.push({ type: 'guildLevelUp', from: draft.guildLevel, to });
  draft.guildLevel = to;
}

export function meetsCondition(state: GameState, condition: Condition | null): boolean {
  if (condition === null) return true;
  switch (condition.type) {
    case 'guildLevel':
      return state.guildLevel >= condition.level;
    case 'hasAdventurer':
      return Object.hasOwn(state.adventurers, condition.adventurerId);
    case 'dungeonCleared':
      return (state.dungeonClears[condition.dungeonId] ?? 0) > 0;
    case 'collected':
      return Object.hasOwn(state.collection, condition.nodeId);
    case 'all':
      return condition.conditions.every((c) => meetsCondition(state, c));
    case 'any':
      return condition.conditions.some((c) => meetsCondition(state, c));
  }
}
