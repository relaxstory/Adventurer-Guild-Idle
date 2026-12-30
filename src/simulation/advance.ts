import { beginCycle, completeCycle, settleOutput } from '../domain/commercial';
import type { CommercialAction, GameState, Tx } from '../domain/types';

export interface AdvanceReport {
  /** 是否已推進到目標時間；false 代表達到事件數上限，需再次呼叫。 */
  done: boolean;
  /** 現在時間早於已結算時間的差距；正常為 0。 */
  clockBehindMs: number;
}

/** 最早的未處理事件；同時間以欄位編號小者優先（實作預設，線上與離線一致）。 */
function nextEvent(state: GameState): { action: CommercialAction; at: number } | null {
  let next: { action: CommercialAction; at: number } | null = null;
  for (const action of state.commercial) {
    if (action.phase.kind === 'producing' && (next === null || action.phase.endsAt < next.at)) {
      next = { action, at: action.phase.endsAt };
    }
  }
  return next;
}

/** 下一個需要更新畫面的時間：生產週期完成或商店準備完成。 */
export function nextEventTime(state: GameState): number | null {
  const times = [nextEvent(state)?.at, state.shop?.readyAt].filter((t) => t !== undefined && t > state.lastSimulatedAt);
  return times.length > 0 ? Math.min(...(times as number[])) : null;
}

/**
 * 讓等待中的行動在資源允許時恢復：先將待結算產出全部入庫，再依欄位順序領料開工。
 * 一項行動恢復可能帶動另一項（產出成為材料、扣料釋出空格），因此重複到沒有變化為止。
 * 只在資源變動後呼叫，等待中的行動不需要輪詢事件。
 */
export function settleWaiting(tx: Tx): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const action of tx.draft.commercial) {
      if (settleOutput(tx, action)) changed = true;
    }
    for (const action of tx.draft.commercial) {
      if (action.phase.kind === 'waiting-start' && beginCycle(tx, action)) changed = true;
    }
  }
}

/**
 * 將遊戲推進到目標時間，是線上與離線唯一的推進方式（§11.1）。
 * 分成任意多段呼叫的結果與一次推進完全相同，因此可用 maxEvents 切成可中斷的批次。
 */
export function advanceTo(tx: Tx, targetTime: number, maxEvents = Infinity): AdvanceReport {
  const { draft } = tx;
  if (targetTime < draft.lastSimulatedAt) return { done: true, clockBehindMs: draft.lastSimulatedAt - targetTime };
  for (let processed = 0; ; processed += 1) {
    const event = nextEvent(draft);
    if (event === null || event.at > targetTime) break;
    if (processed >= maxEvents) return { done: false, clockBehindMs: 0 };
    draft.lastSimulatedAt = event.at;
    completeCycle(tx, event.action);
    settleWaiting(tx);
  }
  draft.lastSimulatedAt = targetTime;
  return { done: true, clockBehindMs: 0 };
}
