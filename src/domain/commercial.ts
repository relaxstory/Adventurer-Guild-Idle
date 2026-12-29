import { addExp } from './expPool';
import { meetsCondition } from './guild';
import type { GameConfig } from './params';
import { fail, ok } from './types';
import type { CommercialAction, CommercialActionDef, ContentPack, GameState, Result, Stage, Tx } from './types';
import { depositAll, hasItems, withdrawItem } from './warehouse';

export interface StartCommercial {
  slot: number;
  actionId: string;
  adventurerIds: readonly string[];
  artifactIds: readonly string[];
}

const tier = (values: readonly number[], count: number): number => values[Math.min(count, values.length - 1)] ?? 0;

export const commercialSlotCount = (state: GameState, config: GameConfig): number =>
  tier(config.commercialSlotCounts, state.upgrades.commercialSlots);

/** 全公會共用，一次提升同時套用到所有欄位（§2.2）。 */
export const commercialCrewLimit = (state: GameState, config: GameConfig): number =>
  tier(config.commercialCrewSizes, state.upgrades.commercialCrew);

/** 參與者目前階段的對應屬性總和 S；任一人尚無正式能力資料時為 null。 */
export function crewStatTotal(
  state: GameState,
  content: ContentPack,
  def: CommercialActionDef,
  adventurerIds: readonly string[],
): number | null {
  let total = 0;
  for (const id of adventurerIds) {
    const stage = state.adventurers[id]?.stage;
    const profile = stage && content.adventurers.get(id)?.stages?.[stage];
    if (!profile) return null;
    total += profile.attributes[def.primaryStat];
  }
  return total;
}

/** T = T0 / (1 + B)，B = S × 每點加成；取整到毫秒且至少 1（取整為實作預設）。 */
export function cycleDuration(def: CommercialActionDef, statTotal: number, config: GameConfig): number | null {
  if (config.commercialSpeedPerPoint === null) return null;
  return Math.max(1, Math.round(def.baseDurationMs / (1 + statTotal * config.commercialSpeedPerPoint)));
}

export function startCommercial(tx: Tx, request: StartCommercial): Result {
  const { draft, content } = tx;
  const { config } = content;
  const { slot, actionId, adventurerIds, artifactIds } = request;
  const def = content.commercialActions.get(actionId);
  if (!def) return fail('unknown_id');
  if (!Number.isInteger(slot) || slot < 0 || slot >= commercialSlotCount(draft, config)) return fail('slot_unavailable');
  if (draft.commercial.some((a) => a.slot === slot)) return fail('slot_busy');
  if (draft.commercial.some((a) => a.actionId === actionId)) return fail('action_running');
  if (!meetsCondition(draft, config, def.unlockCondition)) return fail('locked');

  if (
    adventurerIds.length === 0 ||
    adventurerIds.length > commercialCrewLimit(draft, config) ||
    new Set(adventurerIds).size !== adventurerIds.length ||
    !adventurerIds.every((id) => Object.hasOwn(draft.adventurers, id))
  ) {
    return fail('invalid_crew');
  }
  if (adventurerIds.some((id) => draft.adventurers[id]?.assignment.kind !== 'idle')) return fail('adventurer_busy');

  if (
    artifactIds.length > config.artifactSlotsPerAction ||
    new Set(artifactIds).size !== artifactIds.length ||
    !artifactIds.every((id) => draft.artifacts.includes(id))
  ) {
    return fail('invalid_artifacts');
  }
  // 神器唯一持有，因此同一件不可同時配置於兩項行動。
  if (draft.commercial.some((a) => a.artifactIds.some((id) => artifactIds.includes(id)))) return fail('artifact_busy');

  const statTotal = crewStatTotal(draft, content, def, adventurerIds);
  if (statTotal === null || cycleDuration(def, statTotal, config) === null) return fail('not_configured');

  const action: CommercialAction = {
    slot,
    actionId,
    adventurerIds: [...adventurerIds],
    artifactIds: [...artifactIds],
    phase: { kind: 'waiting-start', since: draft.lastSimulatedAt, reason: 'materials' },
  };
  draft.commercial.push(action);
  draft.commercial.sort((a, b) => a.slot - b.slot);
  for (const id of adventurerIds) draft.adventurers[id]!.assignment = { kind: 'commercial', slot };
  beginCycle(tx, action);
  return ok(undefined);
}

/** 停止行動：退還本週期全部材料並清除進度；已結算的週期不受影響（§6.4）。 */
export function stopCommercial(tx: Tx, slot: number): Result {
  const { draft } = tx;
  const action = draft.commercial.find((a) => a.slot === slot);
  if (!action) return fail('slot_empty');
  // 待結算產出的取消規則尚未定案（§14），先禁止停止以免產出遺失。
  if (action.phase.kind === 'waiting-space') return fail('pending_output');
  // 退料放不回倉庫時拒絕停止，確保「全額退還」不打折扣。
  if (action.phase.kind === 'producing' && !depositAll(tx, action.phase.reserved).ok) return fail('refund_blocked');
  draft.commercial = draft.commercial.filter((a) => a !== action);
  for (const id of action.adventurerIds) draft.adventurers[id]!.assignment = { kind: 'idle' };
  return ok(undefined);
}

/** 檢查並扣除材料、鎖定快照後開始一個週期；條件不足時改為等待。回傳是否已開始。 */
export function beginCycle(tx: Tx, action: CommercialAction): boolean {
  const { draft, content } = tx;
  const def = content.commercialActions.get(action.actionId);
  const statTotal = def ? crewStatTotal(draft, content, def, action.adventurerIds) : null;
  const duration = def && statTotal !== null ? cycleDuration(def, statTotal, content.config) : null;
  if (!def || statTotal === null || duration === null || !hasItems(draft, def.inputs)) {
    const reason = duration === null ? 'unavailable' : 'materials';
    if (action.phase.kind !== 'waiting-start' || action.phase.reason !== reason) {
      action.phase = { kind: 'waiting-start', since: draft.lastSimulatedAt, reason };
    }
    return false;
  }
  for (const { itemId, count } of def.inputs) withdrawItem(tx, itemId, count);
  const crewStages: Record<string, Stage> = {};
  for (const id of action.adventurerIds) crewStages[id] = draft.adventurers[id]!.stage;
  action.phase = {
    kind: 'producing',
    startedAt: draft.lastSimulatedAt,
    endsAt: draft.lastSimulatedAt + duration,
    reserved: def.inputs.map((s) => ({ ...s })),
    outputs: def.outputs.map((s) => ({ ...s })),
    exp: def.exp,
    statTotal,
    crewStages,
  };
  return true;
}

/** 週期時間到：先轉為待結算，由 settleOutput 入庫。 */
export function completeCycle(tx: Tx, action: CommercialAction): void {
  if (action.phase.kind !== 'producing') return;
  const { outputs, exp } = action.phase;
  action.phase = { kind: 'waiting-space', since: tx.draft.lastSimulatedAt, outputs, exp };
}

/** 產出全部可入庫時，一次結算產出與 EXP；否則原樣保留（§9.2）。回傳是否已結算。 */
export function settleOutput(tx: Tx, action: CommercialAction): boolean {
  if (action.phase.kind !== 'waiting-space') return false;
  if (!depositAll(tx, action.phase.outputs).ok) return false;
  const { gained, wasted } = addExp(tx, action.phase.exp);
  tx.events.push({ type: 'commercialSettled', actionId: action.actionId, expGained: gained, expWasted: wasted });
  action.phase = { kind: 'waiting-start', since: tx.draft.lastSimulatedAt, reason: 'materials' };
  return true;
}
