import type { ParamStatus } from '../domain/params';
import type { Attribute, CommercialType, Condition, ContentPack, ItemStack, ItemTag, NodeId, RuleErrorCode, ShopSkill } from '../domain/types';
import type { SaveErrorCode } from '../persistence/saveFile';

export const ruleErrorText: Record<RuleErrorCode, string> = {
  invalid_quantity: '數量必須是正整數',
  unknown_id: '找不到指定的項目',
  warehouse_full: '倉庫沒有空格可存放新種類',
  insufficient_items: '持有數量不足',
  insufficient_gold: '金幣不足',
  already_owned: '已經持有',
  not_configured: '規格尚未定案，目前無法使用',
  guild_level_too_low: '公會等級不足',
  demo_only: '僅限測試資料使用',
  not_ready: '結算或存檔處理中，請稍候',
  slot_unavailable: '此欄位尚未開放',
  slot_busy: '此欄位已有行動進行中',
  slot_empty: '此欄位沒有行動',
  action_running: '相同種類的行動已在進行中',
  locked: '尚未達成解鎖條件',
  invalid_crew: '人數不符：至少 1 人，且不可超過每項行動的上限',
  adventurer_busy: '冒險者正在參與其他活動',
  invalid_artifacts: '神器配置不符：未持有、重複或超過上限',
  artifact_busy: '神器已配置於其他行動',
  pending_output: '產出尚未入庫，停止前需確認捨棄',
  refund_blocked: '部分材料放不回倉庫，停止前需確認捨棄',
  stale_request: '狀態已改變，請重新確認',
  insufficient_exp: '經驗不足',
  max_stage: '已達最高階段',
  max_tier: '已完成所有擴建',
  not_unlocked: '尚未完成對應的公會擴建',
  not_sellable: '此物品無法出售',
  not_buyable: '此物品無法購買',
  price_changed: '價格已變動，請重新確認',
  no_candidates: '目前沒有可招募的冒險者',
  not_offered: '此冒險者不在目前名單中',
  invalid_consumables: '消耗品配置不符：重複、超過欄位數或不可用於戰鬥',
  invalid_settings: '設定值超出允許範圍',
  supplies_short: '消耗品不足，無法依目前設定派遣',
  combat_running: '已有隊伍在戰鬥中',
  no_combat: '目前沒有進行中的戰鬥',
};

export const saveErrorText: Record<SaveErrorCode, string> = {
  not_json: '檔案不是有效的 JSON',
  not_a_save: '這不是本遊戲的存檔',
  newer_version: '存檔來自較新的遊戲版本，請先更新遊戲',
  wrong_pack: '存檔屬於不同的資料包（正式／測試不可混用）',
  migration_failed: '存檔版本轉換失敗',
  invalid_state: '存檔內容損毀或不一致',
};

export const paramStatusText: Record<ParamStatus, string> = {
  decided: '已定案',
  provisional: '暫定',
  undecided: '待決',
  demo: '測試值',
  engineering: '工程預設',
};

export const attributeText: Record<Attribute, string> = {
  strength: '力量',
  intellect: '智力',
  skill: '技巧',
  charm: '魅力',
};

export const tagText: Record<ItemTag, string> = {
  material: '材料',
  product: '商品',
  consumable: '消耗品',
  special: '特殊',
};

export const commercialTypeText: Record<CommercialType, string> = {
  mining: '採礦',
  gathering: '採集',
  smithing: '鍛造',
};

export function shopSkillText(content: ContentPack, skill: ShopSkill): string {
  const effect = skill.kind === 'sellBonus' ? `售價 +${skill.percent}%` : `買價 −${skill.percent}%`;
  if (skill.filter === null) return effect;
  const targets = [...skill.filter.itemIds.map((id) => content.items.get(id)?.name ?? id), ...skill.filter.tags.map((t) => tagText[t])];
  return `${targets.join('、')}${effect}`;
}

export const stacksText = (content: ContentPack, stacks: readonly ItemStack[]): string =>
  stacks.map((s) => `${content.items.get(s.itemId)?.name ?? s.itemId} ×${formatNumber(s.count)}`).join('、') || '無';

export function conditionText(content: ContentPack, condition: Condition): string {
  switch (condition.type) {
    case 'guildLevel':
      return `公會 Lv.${condition.level}`;
    case 'hasAdventurer':
      return `擁有${content.adventurers.get(condition.adventurerId)?.name ?? condition.adventurerId}`;
    case 'dungeonCleared':
      return `突破${content.dungeons.get(condition.dungeonId)?.name ?? condition.dungeonId}`;
    case 'collected':
      return `圖鑑收集「${nodeName(content, condition.nodeId)}」`;
    case 'all':
      return condition.conditions.map((c) => conditionText(content, c)).join('且');
    case 'any':
      return condition.conditions.map((c) => conditionText(content, c)).join('或');
  }
}

/** 60 秒以下顯示一位小數，其餘以時分秒表示。 */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  const total = Math.floor(ms / 1000);
  const units: [number, string][] = [
    [Math.floor(total / 86_400), '天'],
    [Math.floor(total / 3600) % 24, '時'],
    [Math.floor(total / 60) % 60, '分'],
    [total % 60, '秒'],
  ];
  return units
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n} ${unit}`)
    .join(' ');
}

export const formatNumber = (n: number): string => n.toLocaleString('zh-TW');
export const formatTime = (ms: number): string => new Date(ms).toLocaleString('zh-TW', { hour12: false });

export function nodeName(content: ContentPack, nodeId: NodeId): string {
  const [kind, id = '', stage] = nodeId.split(':');
  switch (kind) {
    case 'item':
      return content.items.get(id)?.name ?? id;
    case 'adventurer':
      return `${content.adventurers.get(id)?.name ?? id}（${stage}）`;
    case 'artifact':
      return content.artifacts.get(id)?.name ?? id;
    default:
      return content.dungeons.get(id)?.name ?? id;
  }
}
