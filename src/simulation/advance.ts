import { beginCycle, completeCycle, settleOutput } from '../domain/commercial';
import { nextCombatTime, resumeCombat, stepCombat } from '../domain/combat';
import type { CommercialAction, ContentPack, GameState, Tx } from '../domain/types';

export interface AdvanceReport {
  /** 是否已推進到目標時間；false 代表達到事件數上限，需再次呼叫。 */
  done: boolean;
  /** 裝置時間倒退的幅度；正常為 0。 */
  rolledBackMs: number;
}

/** 戰鬥時間含小數；差距在此範圍內視為與商業事件同時（毫秒）。 */
const SAME_TIME = 1e-3;

/** 最早的商業事件；同時間以欄位編號小者優先。 */
function nextCycle(state: GameState): { action: CommercialAction; at: number } | null {
  let next: { action: CommercialAction; at: number } | null = null;
  for (const action of state.commercial) {
    if (action.phase.kind === 'producing' && (next === null || action.phase.endsAt < next.at)) {
      next = { action, at: action.phase.endsAt };
    }
  }
  return next;
}

/** 下一個需要更新畫面的時間：戰鬥事件、生產週期完成或商店準備完成。 */
export function nextEventTime(state: GameState, content: ContentPack): number | null {
  const pending = [nextCycle(state)?.at, nextCombatTime({ draft: state, content })];
  if (state.shop && state.shop.readyAt > state.lastSimulatedAt) pending.push(state.shop.readyAt);
  const times = pending.filter((t) => t !== undefined && t !== null);
  return times.length > 0 ? Math.min(...times) : null;
}

/**
 * 讓等待中的行動在資源允許時恢復：商業先將待結算產出全部入庫、再依欄位順序領料開工，最後才是戰鬥（X-1）。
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
    if (resumeCombat(tx)) changed = true;
  }
}

/** 將所有進行中的計時平移，保留已完成進度與剩餘時間（X-5）。 */
function shiftTimers(state: GameState, delta: number): void {
  for (const { phase } of state.commercial) {
    if (phase.kind === 'producing') {
      phase.startedAt += delta;
      phase.endsAt += delta;
    } else phase.since += delta;
  }
  if (state.shop) {
    state.shop.assignedAt += delta;
    state.shop.readyAt += delta;
  }
  const phase = state.combat?.phase;
  if (phase?.kind === 'fighting') phase.run.startedAt += delta; // 其餘戰鬥計時皆相對於本輪開始
  else if (phase) phase.since += delta;
  state.lastSimulatedAt += delta;
}

/**
 * 將遊戲推進到目標時間，是線上與離線唯一的推進方式（§11.1）。
 * 分成任意多段呼叫的結果與一次推進完全相同，因此可用 maxEvents 切成可中斷的批次。
 * 目標早於已結算時間代表裝置時間倒退：不產生收益，改以新時間為基準繼續（X-5）。
 */
export function advanceTo(tx: Tx, targetTime: number, maxEvents = Infinity): AdvanceReport {
  const { draft } = tx;
  if (targetTime < draft.lastSimulatedAt) {
    const rolledBackMs = draft.lastSimulatedAt - targetTime;
    shiftTimers(draft, -rolledBackMs);
    return { done: true, rolledBackMs };
  }
  for (let processed = 0; ; processed += 1) {
    const cycle = nextCycle(draft);
    const combatAt = nextCombatTime(tx) ?? Infinity;
    // 同時發生時商業先、戰鬥後（X-1）。
    const commercialFirst = cycle !== null && cycle.at <= combatAt + SAME_TIME;
    const at = commercialFirst ? cycle.at : combatAt;
    if (at > targetTime) break;
    if (processed >= maxEvents) return { done: false, rolledBackMs: 0 };
    draft.lastSimulatedAt = Math.max(draft.lastSimulatedAt, at);
    if (commercialFirst) completeCycle(tx, cycle.action);
    if (commercialFirst || stepCombat(tx)) settleWaiting(tx);
  }
  draft.lastSimulatedAt = targetTime;
  return { done: true, rolledBackMs: 0 };
}
