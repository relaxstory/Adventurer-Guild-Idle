import { registerAdventurerStage } from './collection';
import { STAGES, fail, ok } from './types';
import type { Result, Stage, Tx } from './types';

export type PromotedStage = Exclude<Stage, 'N'>;

export const nextStage = (stage: Stage): PromotedStage | null =>
  (STAGES[STAGES.indexOf(stage) + 1] as PromotedStage | undefined) ?? null;

/**
 * 升階：一次扣除完整 EXP，更新階段並登錄圖鑑與 GP（§4.2）。
 * 呼叫端須指明目標階段；重複送出時階段已改變，因此不會連升兩階或重複扣款。
 * 進行中的週期使用自己的快照，不受影響。
 */
export function promoteAdventurer(tx: Tx, adventurerId: string, to: Stage): Result {
  const { draft, content } = tx;
  const adventurer = Object.hasOwn(draft.adventurers, adventurerId) ? draft.adventurers[adventurerId] : undefined;
  if (!adventurer) return fail('unknown_id');
  const next = nextStage(adventurer.stage);
  if (next === null) return fail('max_stage');
  if (next !== to) return fail('stale_request');
  const cost = content.config.promotionExpCost[next];
  if (draft.expPool < cost) return fail('insufficient_exp');
  draft.expPool -= cost;
  adventurer.stage = next;
  registerAdventurerStage(tx, adventurerId, next);
  return ok(undefined);
}
