import { nextFloat } from './rng';
import type { ItemDef, ItemFilter, RngState } from './types';

export const matchesFilter = (filter: ItemFilter, item: ItemDef): boolean =>
  filter === null || filter.itemIds.includes(item.id) || filter.tags.some((t) => item.tags.includes(t));

/** 套用同類加成總和（%），結果不低於 0（F-9b）。先乘後除以減少浮點誤差。 */
export const applyPercent = (value: number, percent: number): number => (value * Math.max(0, 100 + percent)) / 100;

/** 小數部分轉為多 1 個的機率（F-9f）；整數不抽選，因此不會消耗亂數。 */
export function randomRound(value: number, rng: RngState): number {
  const whole = Math.floor(value);
  const fraction = value - whole;
  return fraction > 0 && nextFloat(rng) < fraction ? whole + 1 : whole;
}

/** 以百分比機率判定；必中或必不中時不抽選。 */
export function rollPercent(percent: number, rng: RngState): boolean {
  if (percent <= 0) return false;
  return percent >= 100 || nextFloat(rng) * 100 < percent;
}
