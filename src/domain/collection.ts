import { raiseGuildLevel } from './guild';
import { STAGES, fail, ok } from './types';
import type { ContentPack, GameState, NodeId, Result, Stage, Tx } from './types';

export const itemNode = (id: string): NodeId => `item:${id}`;
export const adventurerNode = (id: string, stage: Stage): NodeId => `adventurer:${id}:${stage}`;
export const artifactNode = (id: string): NodeId => `artifact:${id}`;
export const dungeonNode = (id: string): NodeId => `dungeon:${id}`;

export const isCollected = (state: GameState, nodeId: NodeId): boolean =>
  Object.hasOwn(state.collection, nodeId);

/**
 * 登錄圖鑑節點；GP 只由本檔案變動。
 * 每個節點永遠只給一次 GP；重複登錄不產生任何效果（§7.1）。
 */
function registerNode(tx: Tx, nodeId: NodeId, gp: number): void {
  const { draft, events } = tx;
  if (isCollected(draft, nodeId)) return;
  draft.collection[nodeId] = { gp, at: draft.lastSimulatedAt };
  draft.guildGp += gp;
  events.push({ type: 'collected', nodeId, gp });
  raiseGuildLevel(tx);
}

/** 節點依目前資料的點數；內容已移除或未設定時為 null。 */
function currentNodeGp(content: ContentPack, nodeId: string): number | null {
  const { config } = content;
  const [kind, id = '', stage] = nodeId.split(':');
  switch (kind) {
    case 'item':
      return content.items.has(id) ? config.gpPerItem : null;
    case 'adventurer':
      return content.adventurers.has(id) ? config.gpPerAdventurerStage[stage as Stage] : null;
    case 'artifact':
      return content.artifacts.has(id) ? config.gpPerArtifact : null;
    default:
      return content.dungeons.get(id)?.collectionGp ?? null;
  }
}

/**
 * 依最新點數重新計算已收集節點的 GP，增減都生效（X-2）。
 * 內容已不存在的節點保留原點數；等級只升不降。載入存檔時執行一次即可。
 */
export function refreshCollectionGp(tx: Tx): void {
  const { draft, content } = tx;
  for (const [nodeId, entry] of Object.entries(draft.collection)) {
    entry.gp = currentNodeGp(content, nodeId) ?? entry.gp;
  }
  draft.guildGp = Object.values(draft.collection).reduce((sum, entry) => sum + entry.gp, 0);
  raiseGuildLevel(tx);
}

export function registerItem(tx: Tx, itemId: string): void {
  registerNode(tx, itemNode(itemId), tx.content.config.gpPerItem);
}

export function registerAdventurerStage(tx: Tx, adventurerId: string, stage: Stage): void {
  registerNode(tx, adventurerNode(adventurerId, stage), tx.content.config.gpPerAdventurerStage[stage]);
}

/** 冒險者加入公會：任何加入途徑都從 N 階段開始並登錄圖鑑（§8.1）。 */
export function joinAdventurer(tx: Tx, adventurerId: string): Result {
  if (!tx.content.adventurers.has(adventurerId)) return fail('unknown_id');
  if (Object.hasOwn(tx.draft.adventurers, adventurerId)) return fail('already_owned');
  tx.draft.adventurers[adventurerId] = { stage: 'N', assignment: { kind: 'idle' } };
  // 不論由何種途徑加入，酒館名單上的同一人都改為空位。
  const { tavern } = tx.draft;
  tavern.offers = tavern.offers.map((id) => (id === adventurerId ? null : id));
  registerAdventurerStage(tx, adventurerId, 'N');
  return ok(undefined);
}

/** 神器唯一持有，且不占倉庫格數（§5.1）。 */
export function obtainArtifact(tx: Tx, artifactId: string): Result {
  if (!tx.content.artifacts.has(artifactId)) return fail('unknown_id');
  if (tx.draft.artifacts.includes(artifactId)) return fail('already_owned');
  tx.draft.artifacts.push(artifactId);
  registerNode(tx, artifactNode(artifactId), tx.content.config.gpPerArtifact);
  return ok(undefined);
}

/** 記錄通關；只有設定了 GP 的特殊地牢會在首次突破時登錄圖鑑（F-13b）。 */
export function recordDungeonClear(tx: Tx, dungeonId: string): Result {
  const def = tx.content.dungeons.get(dungeonId);
  if (!def) return fail('unknown_id');
  if (def.collectionGp !== null) registerNode(tx, dungeonNode(dungeonId), def.collectionGp);
  tx.draft.dungeonClears[dungeonId] = (tx.draft.dungeonClears[dungeonId] ?? 0) + 1;
  return ok(undefined);
}

export type CollectionCategory = 'item' | 'adventurer' | 'artifact' | 'dungeon';

/** 各分類的所有圖鑑節點；N／E／L 是三個獨立節點。 */
export function collectionNodes(content: ContentPack): Record<CollectionCategory, NodeId[]> {
  return {
    item: [...content.items.keys()].map(itemNode),
    adventurer: [...content.adventurers.keys()].flatMap((id) => STAGES.map((s) => adventurerNode(id, s))),
    artifact: [...content.artifacts.keys()].map(artifactNode),
    dungeon: [...content.dungeons.values()].filter((d) => d.collectionGp !== null).map((d) => dungeonNode(d.id)),
  };
}

export function collectionProgress(
  state: GameState,
  content: ContentPack,
  category: CollectionCategory,
): { collected: number; total: number } {
  const nodes = collectionNodes(content)[category];
  return { collected: nodes.filter((n) => isCollected(state, n)).length, total: nodes.length };
}

/** 角色收集率：已取得角色／總角色，與階段完成率分開顯示（X-4）。 */
export const adventurersCollected = (state: GameState, content: ContentPack): { collected: number; total: number } => ({
  collected: [...content.adventurers.keys()].filter((id) => Object.hasOwn(state.adventurers, id)).length,
  total: content.adventurers.size,
});
