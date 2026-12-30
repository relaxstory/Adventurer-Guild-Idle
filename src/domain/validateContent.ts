import { resolveMonster } from './battleStats';
import { guildThresholds } from './guild';
import { upgradeEffects } from './upgrades';
import type { CombatEffect, CombatSkill, Condition, ContentPack, ItemFilter, RandomDrop } from './types';

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

/** 檢查資料包本身的一致性，回傳問題清單（空陣列代表通過）。 */
export function validateContent(content: ContentPack): string[] {
  const problems: string[] = [];
  const groups = {
    adventurer: content.adventurers,
    item: content.items,
    artifact: content.artifacts,
    dungeon: content.dungeons,
    commercial: content.commercialActions,
    profession: content.professions,
    species: content.monsterSpecies,
    monster: content.monsters,
  };

  for (const [group, defs] of Object.entries(groups)) {
    for (const [key, def] of defs) {
      const where = `${group}:${key}`;
      if (key !== def.id) problems.push(`${where} 索引與 id 不符`);
      if (!ID_PATTERN.test(def.id) || def.id in Object.prototype) problems.push(`${where} id 格式不合法`);
      if (def.name.trim() === '') problems.push(`${where} 缺少名稱`);
      if ('clue' in def && def.clue.trim() === '') problems.push(`${where} 缺少圖鑑線索`);
    }
  }

  const checkCondition = (where: string, condition: Condition): void => {
    switch (condition.type) {
      case 'guildLevel':
        if (!Number.isInteger(condition.level) || condition.level < 1) problems.push(`${where} 公會等級條件不合法`);
        break;
      case 'hasAdventurer':
        if (!content.adventurers.has(condition.adventurerId)) problems.push(`${where} 引用不存在的冒險者`);
        break;
      case 'dungeonCleared':
        if (!content.dungeons.has(condition.dungeonId)) problems.push(`${where} 引用不存在的地牢`);
        break;
      case 'collected':
        break;
      case 'all':
      case 'any':
        for (const inner of condition.conditions) checkCondition(where, inner);
    }
  };

  for (const item of content.items.values()) {
    const where = `item:${item.id}`;
    if (item.tags.length === 0) problems.push(`${where} 缺少標籤`);
    if (item.baseSellPrice !== null && (!Number.isSafeInteger(item.baseSellPrice) || item.baseSellPrice < 0)) {
      problems.push(`${where} 基礎售價不合法`);
    }
    if (item.buyable && !item.baseSellPrice) problems.push(`${where} 可購買的物品必須有大於 0 的基礎售價`);
    if (item.buyable && item.monsterOnly) problems.push(`${where} 魔物專屬材料不可購買`);
    if (item.buyCondition) checkCondition(where, item.buyCondition);
  }

  for (const action of content.commercialActions.values()) {
    const where = `commercial:${action.id}`;
    if (!Number.isSafeInteger(action.baseDurationMs) || action.baseDurationMs <= 0) problems.push(`${where} 週期不合法`);
    if (!Number.isSafeInteger(action.exp) || action.exp < 0) problems.push(`${where} EXP 不合法`);
    if (action.outputs.some((s) => content.items.get(s.itemId)?.monsterOnly)) problems.push(`${where} 不可產出魔物專屬材料`);
    if (action.outputs.length === 0) problems.push(`${where} 沒有產出`);
    for (const stacks of [action.inputs, action.outputs]) {
      if (new Set(stacks.map((s) => s.itemId)).size !== stacks.length) problems.push(`${where} 重複列出同一物品`);
      for (const s of stacks) {
        if (!content.items.has(s.itemId)) problems.push(`${where} 引用不存在的物品 ${s.itemId}`);
        if (!Number.isSafeInteger(s.count) || s.count <= 0) problems.push(`${where} 物品數量不合法`);
      }
    }
    if (action.unlockCondition) checkCondition(where, action.unlockCondition);
  }

  const isCount = (n: number): boolean => Number.isSafeInteger(n) && n >= 0;
  const checkFilter = (where: string, filter: ItemFilter): void => {
    if (filter?.itemIds.some((id) => !content.items.has(id))) problems.push(`${where} 效果引用不存在的物品`);
  };
  const isInstant = (effect: CombatEffect): boolean => effect.kind === 'heal' || effect.kind === 'healPercent';
  const checkEffect = (where: string, effect: CombatEffect): void => {
    if ('value' in effect && !Number.isFinite(effect.value)) problems.push(`${where} 效果數值不合法`);
    if (isInstant(effect) && 'value' in effect && effect.value < 0) problems.push(`${where} 回復量不可為負`);
    if ('filter' in effect) checkFilter(where, effect.filter);
  };
  const checkSkills = (owner: string, skills: readonly CombatSkill[], source: 'adventurer' | 'artifact' | 'monster'): void => {
    if (new Set(skills.map((s) => s.id)).size !== skills.length) problems.push(`${owner} 技能 id 重複`);
    for (const skill of skills) {
      const where = `${owner} 技能 ${skill.id}`;
      const { trigger, durationMs, cooldownMs, effects } = skill;
      if (!isCount(cooldownMs) || (durationMs !== null && !(durationMs > 0))) problems.push(`${where} 時間不合法`);
      if (trigger === 'passive' && durationMs !== null) problems.push(`${where} 常駐效果不可設定持續時間`);
      if (source === 'monster' && (trigger === 'dungeonStart' || trigger === 'kill')) problems.push(`${where} 魔物不支援此觸發時機`);
      for (const { effect, scale } of effects) {
        checkEffect(where, effect);
        if (trigger === 'passive' && isInstant(effect)) problems.push(`${where} 立即效果不可為常駐`);
        if (effect.kind === 'wage' && trigger !== 'passive') problems.push(`${where} 薪資效果必須為常駐`);
        if (source === 'monster' && !('target' in effect) && !isInstant(effect)) problems.push(`${where} 魔物不可使用收益效果`);
        if (scale && source !== 'adventurer') problems.push(`${where} 只有角色技能可依四維計算`);
      }
    }
  };
  const checkDrops = (where: string, drops: readonly RandomDrop[]): void => {
    for (const drop of drops) {
      if (!(drop.chancePercent >= 0 && drop.chancePercent <= 100)) problems.push(`${where} 掉落機率必須在 0～100`);
      if ('artifactId' in drop ? !content.artifacts.has(drop.artifactId) : !content.items.has(drop.itemId) || !isCount(drop.count) || drop.count === 0) {
        problems.push(`${where} 掉落內容不合法`);
      }
    }
  };

  for (const artifact of content.artifacts.values()) {
    const where = `artifact:${artifact.id}`;
    if (artifact.kind === 'combat') checkSkills(where, artifact.skills, 'artifact');
    else for (const effect of artifact.effects) if (effect.kind === 'output') checkFilter(where, effect.filter);
  }

  for (const { id, consumable } of content.items.values()) {
    if (!consumable) continue;
    const where = `item:${id}`;
    const { trigger, durationMs, cooldownMs, effects } = consumable;
    if (!isCount(cooldownMs) || (durationMs !== null && !(durationMs > 0))) problems.push(`${where} 消耗品時間不合法`);
    if (effects.some((e) => !isInstant(e)) && durationMs === null) problems.push(`${where} 持續效果必須設定時間`);
    if (effects.some((e) => e.kind === 'wage')) problems.push(`${where} 消耗品不可影響薪資`);
    for (const effect of effects) checkEffect(where, effect);
    if (trigger.type === 'hpBelow') {
      const { minPercent, defaultPercent, maxPercent } = trigger;
      if (!(minPercent >= 1 && minPercent <= defaultPercent && defaultPercent <= maxPercent && maxPercent <= 99)) {
        problems.push(`${where} 觸發門檻範圍不合法`);
      }
    }
  }

  for (const monster of content.monsters.values()) {
    const where = `monster:${monster.id}`;
    if (monster.speciesId !== null && !content.monsterSpecies.has(monster.speciesId)) problems.push(`${where} 種類不存在`);
    const profile = resolveMonster(content, monster.id);
    if (!profile) {
      problems.push(`${where} 戰鬥數值不完整`);
      continue;
    }
    if (!isCount(profile.hp) || profile.hp === 0 || !(profile.attackIntervalMs > 0) || !isCount(profile.exp)) problems.push(`${where} 戰鬥數值不合法`);
    const { physicalDamage, magicDamage, physicalDefense, magicDefense, critRatePercent, regeneration } = profile;
    if ([physicalDamage, magicDamage, physicalDefense, magicDefense, critRatePercent, regeneration].some((n) => !(n >= 0))) {
      problems.push(`${where} 戰鬥數值不可為負`);
    }
    checkSkills(where, profile.skills, 'monster');
    checkDrops(where, profile.drops);
  }

  for (const { id, kind, collectionGp, battle } of content.dungeons.values()) {
    const where = `dungeon:${id}`;
    if (kind === 'normal' && collectionGp !== null) problems.push(`${where} 一般地牢不應設定圖鑑 GP`);
    if (!battle) continue;
    if (battle.monsterIds.length === 0 || battle.monsterIds.some((m) => !content.monsters.has(m))) problems.push(`${where} 魔物不合法`);
    if (!(battle.timeLimitMs > 0)) problems.push(`${where} 時間上限不合法`);
    if (battle.unlockCondition) checkCondition(where, battle.unlockCondition);
    for (const { gold, exp, items } of [battle.clearReward, battle.firstClearReward]) {
      if (!isCount(gold) || !isCount(exp)) problems.push(`${where} 獎勵不合法`);
      if (items.some((s) => !content.items.has(s.itemId) || !isCount(s.count) || s.count === 0)) problems.push(`${where} 獎勵物品不合法`);
    }
    if (battle.firstClearReward.artifactIds.some((a) => !content.artifacts.has(a))) problems.push(`${where} 獎勵神器不存在`);
    checkDrops(where, battle.clearReward.drops);
  }

  for (const id of content.initialAdventurerIds) {
    if (!content.adventurers.has(id)) problems.push(`初始冒險者 ${id} 不存在`);
  }

  const { config } = content;
  const thresholds = guildThresholds(config);
  if (thresholds.some((t, i) => t <= (thresholds[i - 1] ?? 0))) problems.push('公會等級門檻必須嚴格遞增且大於 0');
  // (1 + a) ≤ M × (1 − b)：最高賣價不得超過最低買價，否則可反覆買賣獲利（S-2）。
  if (100 + config.sellBonusCapPercent > config.buyPriceMultiplier * (100 - config.buyDiscountCapPercent)) {
    problems.push('售價加成與買價減免上限會產生套利');
  }

  for (const adventurer of content.adventurers.values()) {
    const where = `adventurer:${adventurer.id}`;
    const { recruit } = adventurer;
    if (recruit) {
      if (!Number.isSafeInteger(recruit.cost) || recruit.cost < 0) problems.push(`${where} 招募費不合法`);
      if (recruit.via === 'tavern' && !(recruit.weight > 0)) problems.push(`${where} 抽選權重必須大於 0`);
      if (recruit.condition) checkCondition(where, recruit.condition);
    }
    for (const [stage, profile] of Object.entries(adventurer.stages ?? {})) {
      const values = Object.values(profile.attributes);
      if (values.some((v) => !Number.isInteger(v) || v < 0 || v > config.attributeMax)) {
        problems.push(`${where} ${stage} 四維必須是 0～${config.attributeMax} 的整數`);
      }
      if (profile.professionIds.length > 2 || profile.professionIds.some((id) => !content.professions.has(id))) {
        problems.push(`${where} ${stage} 職業不合法`);
      }
      if (profile.hp !== null && !(isCount(profile.hp) && profile.hp > 0)) problems.push(`${where} ${stage} HP 不合法`);
      if (profile.wage !== null && !isCount(profile.wage)) problems.push(`${where} ${stage} 薪資不合法`);
      checkSkills(`${where} ${stage}`, profile.combatSkills, 'adventurer');
      for (const skill of profile.shopSkills) {
        if (!Number.isInteger(skill.percent) || skill.percent <= 0) problems.push(`${where} ${stage} 商店技能百分比不合法`);
        if (skill.filter?.itemIds.some((id) => !content.items.has(id))) problems.push(`${where} ${stage} 商店技能引用不存在的物品`);
      }
    }
  }

  for (const profession of content.professions.values()) {
    for (const [attribute, conversion] of Object.entries(profession.conversionPercent)) {
      const percents = Object.values(conversion);
      if (percents.some((p) => p < 0) || percents.reduce((a, b) => a + b, 0) > 100) {
        problems.push(`profession:${profession.id} 的 ${attribute} 轉換比例合計必須在 0～100`);
      }
    }
  }

  for (const upgrade of content.guildUpgrades.values()) {
    const where = `upgrade:${upgrade.id}`;
    if (upgrade.steps.length !== upgradeEffects(config, upgrade.id).length - 1) problems.push(`${where} 階段數與效果數不符`);
    for (const { requiredLevel, cost } of upgrade.steps) {
      if (requiredLevel < 1 || requiredLevel > config.guildMaxLevel) problems.push(`${where} 公會等級不合法`);
      if (cost === null) continue;
      if (!Number.isSafeInteger(cost.gold) || cost.gold < 0) problems.push(`${where} 金幣成本不合法`);
      if (cost.items.some((s) => !content.items.has(s.itemId) || !Number.isSafeInteger(s.count) || s.count <= 0)) {
        problems.push(`${where} 材料成本不合法`);
      }
    }
  }

  for (const [key, param] of Object.entries(content.params)) {
    // null 只允許出現在待決參數；待決參數若有值，必須是被標為 demo 的測試值。
    if ((param.value === null) !== (param.status === 'undecided')) problems.push(`參數 ${key} 的值與規格狀態不符`);
    if (content.id === 'formal' && param.status === 'demo') problems.push(`正式資料不可含測試參數 ${key}`);
  }
  return problems;
}
