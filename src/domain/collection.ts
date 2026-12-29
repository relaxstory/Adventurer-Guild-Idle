import { guildLevel } from './guild';
import { STAGES, fail, ok } from './types';
import type { ContentPack, GameState, NodeId, Result, Stage, Tx } from './types';

export const itemNode = (id: string): NodeId => `item:${id}`;
export const adventurerNode = (id: string, stage: Stage): NodeId => `adventurer:${id}:${stage}`;
export const artifactNode = (id: string): NodeId => `artifact:${id}`;
export const dungeonNode = (id: string): NodeId => `dungeon:${id}`;

export const isCollected = (state: GameState, nodeId: NodeId): boolean =>
  Object.hasOwn(state.collection, nodeId);

/**
 * 登錄圖鑑節點，是全遊戲唯一會增加 GP 的地方。
 * 每個節點永遠只給一次 GP；重複登錄不產生任何效果（§7.1）。
 */
function registerNode(tx: Tx, nodeId: NodeId, gp: number): void {
  const { draft, content, events } = tx;
  if (isCollected(draft, nodeId)) return;
  const from = guildLevel(draft.guildGp, content.config);
  draft.collection[nodeId] = { gp, at: draft.lastSimulatedAt };
  draft.guildGp += gp;
  events.push({ type: 'collected', nodeId, gp });
  const to = guildLevel(draft.guildGp, content.config);
  if (to > from) events.push({ type: 'guildLevelUp', from, to });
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

/** 記錄通關；只有特殊地牢的首次突破會登錄圖鑑（§3.3）。 */
export function recordDungeonClear(tx: Tx, dungeonId: string): Result {
  const def = tx.content.dungeons.get(dungeonId);
  if (!def) return fail('unknown_id');
  if (def.kind === 'special') {
    if (def.collectionGp === null) return fail('not_configured');
    registerNode(tx, dungeonNode(dungeonId), def.collectionGp);
  }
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
    dungeon: [...content.dungeons.values()].filter((d) => d.kind === 'special').map((d) => dungeonNode(d.id)),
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
