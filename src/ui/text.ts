import type { ParamStatus } from '../domain/params';
import type { Attribute, ContentPack, ItemTag, NodeId, RuleErrorCode } from '../domain/types';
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
