import type { Condition, ContentPack } from './types';

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;

/** 檢查資料包本身的一致性，回傳問題清單（空陣列代表通過）。 */
export function validateContent(content: ContentPack): string[] {
  const problems: string[] = [];
  const groups = {
    adventurer: content.adventurers,
    item: content.items,
    artifact: content.artifacts,
    dungeon: content.dungeons,
  };

  for (const [group, defs] of Object.entries(groups)) {
    for (const [key, def] of defs) {
      const where = `${group}:${key}`;
      if (key !== def.id) problems.push(`${where} 索引與 id 不符`);
      if (!ID_PATTERN.test(def.id) || def.id in Object.prototype) problems.push(`${where} id 格式不合法`);
      if (def.name.trim() === '') problems.push(`${where} 缺少名稱`);
      if (def.clue.trim() === '') problems.push(`${where} 缺少圖鑑線索`);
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
    if (item.buyCondition) checkCondition(where, item.buyCondition);
  }

  for (const dungeon of content.dungeons.values()) {
    if (dungeon.kind === 'normal' && dungeon.collectionGp !== null) {
      problems.push(`dungeon:${dungeon.id} 一般地牢不應設定圖鑑 GP`);
    }
  }

  for (const id of content.initialAdventurerIds) {
    if (!content.adventurers.has(id)) problems.push(`初始冒險者 ${id} 不存在`);
  }

  const thresholds = content.config.guildLevelThresholds ?? [];
  if (thresholds.some((t, i) => t <= (thresholds[i - 1] ?? 0))) problems.push('公會等級門檻必須嚴格遞增且大於 0');

  for (const [key, param] of Object.entries(content.params)) {
    // null 只允許出現在待決參數；待決參數若有值，必須是被標為 demo 的測試值。
    if ((param.value === null) !== (param.status === 'undecided')) problems.push(`參數 ${key} 的值與規格狀態不符`);
    if (content.id === 'formal' && param.status === 'demo') problems.push(`正式資料不可含測試參數 ${key}`);
  }
  return problems;
}
