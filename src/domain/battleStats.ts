import { applyPercent } from './effects';
import type { GameConfig } from './params';
import { ATTRIBUTES } from './types';
import type {
  Attribute,
  BattleBase,
  BattleStats,
  CombatEffect,
  CombatStat,
  CombatStatKey,
  ContentPack,
  DamageType,
  MonsterProfile,
  ProfessionDef,
} from './types';

export type CombatPoints = Record<CombatStat, number>;

/** 職業換算後的有效點數總和；雙職業各占一半，中途不取整（F-1）。 */
export function effectivePoints(
  members: readonly { attributes: Readonly<Record<Attribute, number>>; professions: readonly ProfessionDef[] }[],
): CombatPoints {
  const points: CombatPoints = {
    physicalDamage: 0,
    magicDamage: 0,
    physicalDefense: 0,
    magicDefense: 0,
    attackSpeed: 0,
    critRate: 0,
    regeneration: 0,
  };
  for (const { attributes, professions } of members) {
    for (const profession of professions) {
      for (const attribute of ATTRIBUTES) {
        for (const [stat, percent] of Object.entries(profession.conversionPercent[attribute]) as [CombatStat, number][]) {
          points[stat] += (attributes[attribute] * percent) / (100 * professions.length);
        }
      }
    }
  }
  return points;
}

export function partyBase(points: CombatPoints, maxHp: number, config: GameConfig): BattleBase {
  return {
    maxHp,
    physicalDamage: points.physicalDamage * config.combatDamagePerPoint,
    magicDamage: points.magicDamage * config.combatDamagePerPoint,
    physicalDefense: points.physicalDefense * config.combatDefensePerPoint,
    magicDefense: points.magicDefense * config.combatDefensePerPoint,
    critRate: config.combatBaseCritPercent + points.critRate * config.combatCritPercentPerPoint,
    critDamage: config.combatCritDamagePercent,
    regeneration: points.regeneration * config.combatRegenPerPoint,
    attackIntervalMs: config.combatAttackIntervalMs,
    attackSpeed: points.attackSpeed * config.combatSpeedPercentPerPoint,
  };
}

/** 合併種類模板與個別覆寫；資料不完整時為 null。 */
export function resolveMonster(content: ContentPack, monsterId: string): MonsterProfile | null {
  let cache = resolvedMonsters.get(content);
  if (!cache) resolvedMonsters.set(content, (cache = new Map()));
  let profile = cache.get(monsterId);
  if (profile === undefined) cache.set(monsterId, (profile = mergeMonster(content, monsterId)));
  return profile;
}

/** 資料包內容不會在執行中改變；離線結算會大量重複查詢同一隻魔物。 */
const resolvedMonsters = new WeakMap<ContentPack, Map<string, MonsterProfile | null>>();

function mergeMonster(content: ContentPack, monsterId: string): MonsterProfile | null {
  const def = content.monsters.get(monsterId);
  if (!def) return null;
  const species = def.speciesId === null ? undefined : content.monsterSpecies.get(def.speciesId);
  const merged = { skills: [], drops: [], ...species?.base, ...def.overrides };
  return isComplete(merged) ? merged : null;
}

const MONSTER_NUMBERS = [
  'hp',
  'physicalDamage',
  'magicDamage',
  'physicalDefense',
  'magicDefense',
  'critRatePercent',
  'regeneration',
  'attackIntervalMs',
  'exp',
] as const;
const isComplete = (m: Partial<MonsterProfile>): m is MonsterProfile => MONSTER_NUMBERS.every((key) => typeof m[key] === 'number');

export const monsterBase = (m: MonsterProfile, config: GameConfig): BattleBase => ({
  maxHp: m.hp,
  physicalDamage: m.physicalDamage,
  magicDamage: m.magicDamage,
  physicalDefense: m.physicalDefense,
  magicDefense: m.magicDefense,
  critRate: m.critRatePercent,
  critDamage: config.combatCritDamagePercent,
  regeneration: m.regeneration,
  attackIntervalMs: m.attackIntervalMs,
  attackSpeed: 0,
});

/** 作用於同一單位的效果總和。 */
export interface EffectSums {
  stats: Record<CombatStatKey, number>;
  fixedCritRate: number | null;
  immune: DamageType[];
}

export const emptySums = (): EffectSums => ({
  stats: {
    maxHp: 0,
    physicalDamage: 0,
    magicDamage: 0,
    physicalDefense: 0,
    magicDefense: 0,
    attackSpeed: 0,
    critRate: 0,
    critDamage: 0,
    regeneration: 0,
  },
  fixedCritRate: null,
  immune: [],
});

export function addToSums(sums: EffectSums, effect: CombatEffect): void {
  if (effect.kind === 'stat') sums.stats[effect.stat] += effect.value;
  // 多個固定爆擊率並存時取最高（實作預設，M4 §10 待確認）。
  else if (effect.kind === 'fixedCritRate') sums.fixedCritRate = Math.max(sums.fixedCritRate ?? 0, effect.value);
  else if (effect.kind === 'immunity' && !sums.immune.includes(effect.damage)) sums.immune.push(effect.damage);
}

/** 同類加成先加總再套用（F-9b）；攻速另有下限，避免間隔為無限大。 */
export function deriveStats(base: BattleBase, { stats, fixedCritRate, immune }: EffectSums, config: GameConfig): BattleStats {
  const speedPercent = Math.max(config.minSpeedPercent, 100 + base.attackSpeed + stats.attackSpeed);
  return {
    maxHp: Math.max(1, Math.round(applyPercent(base.maxHp, stats.maxHp))),
    physicalDamage: applyPercent(base.physicalDamage, stats.physicalDamage),
    magicDamage: applyPercent(base.magicDamage, stats.magicDamage),
    physicalDefense: applyPercent(base.physicalDefense, stats.physicalDefense),
    magicDefense: applyPercent(base.magicDefense, stats.magicDefense),
    critRate: Math.min(100, Math.max(0, fixedCritRate ?? base.critRate + stats.critRate)),
    critDamage: Math.max(100, base.critDamage + stats.critDamage),
    regeneration: applyPercent(base.regeneration, stats.regeneration),
    attackIntervalMs: (base.attackIntervalMs * 100) / speedPercent,
    immune,
  };
}

/** 單次攻擊的最終傷害：各自減傷後加總，共用一次爆擊，最後四捨五入（F-2）。 */
export function strikeDamage(attacker: BattleStats, target: BattleStats, crit: boolean, config: GameConfig): number {
  const k = config.combatDefenseConstant;
  const physical = target.immune.includes('physical') ? 0 : (attacker.physicalDamage * k) / (k + target.physicalDefense);
  const magic = target.immune.includes('magic') ? 0 : (attacker.magicDamage * k) / (k + target.magicDefense);
  const total = physical + magic;
  if (total <= 0) return 0;
  return Math.max(config.combatMinDamage, Math.round(crit ? (total * attacker.critDamage) / 100 : total));
}
