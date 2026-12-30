import { applyPercent, matchesFilter, randomRound } from './effects';
import { addExp } from './expPool';
import { tierValue } from './tiers';
import { meetsCondition } from './guild';
import type { GameConfig } from './params';
import { fail, ok } from './types';
import type { CommercialAction, CommercialActionDef, CommercialEffect, ContentPack, GameState, ItemDef, ItemStack, Result, Stage, Tx } from './types';
import { depositAll, hasItems, itemCount, warehouseCapacity, warehouseUsedSlots, withdrawItem } from './warehouse';

export interface CrewRequest {
  slot: number;
  adventurerIds: readonly string[];
  artifactIds: readonly string[];
}

export interface StartCommercial extends CrewRequest {
  actionId: string;
}

export const commercialSlotCount = (state: GameState, config: GameConfig): number =>
  tierValue(config.commercialSlotCounts, state.upgrades.commercialSlots);

/** 全公會共用，一次提升同時套用到所有欄位（§2.2）。 */
export const commercialCrewLimit = (state: GameState, config: GameConfig): number =>
  tierValue(config.commercialCrewSizes, state.upgrades.commercialCrew);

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

/** T = T0 / (1 + S × 每點加成)，取整到毫秒且至少 1（B-1、B-3g）。其他速度加成在括號內相加（B-2）。 */
export function cycleDuration(def: CommercialActionDef, statTotal: number, config: GameConfig, speedPercent = 0): number {
  const speed = 1 + statTotal * config.commercialSpeedPerPoint + speedPercent / 100;
  return Math.max(1, Math.round(def.baseDurationMs / Math.max(config.minSpeedPercent / 100, speed)));
}

/** 配置神器的商業效果；同類相加（F-9b）。 */
export function commercialBonus(content: ContentPack, artifactIds: readonly string[], kind: CommercialEffect['kind'], item?: ItemDef): number {
  let total = 0;
  for (const id of artifactIds) {
    const def = content.artifacts.get(id);
    if (def?.kind !== 'commercial') continue;
    for (const effect of def.effects) {
      if (effect.kind !== kind) continue;
      if (effect.kind === 'output' && (!item || !matchesFilter(effect.filter, item))) continue;
      total += effect.value;
    }
  }
  return total;
}

/** 行動占用的所有人員，包含已預留、下一週期才上工者。 */
export const occupiedCrew = (action: CommercialAction): string[] => [
  ...new Set([...action.adventurerIds, ...(action.pending?.adventurerIds ?? [])]),
];
export const occupiedArtifacts = (action: CommercialAction): string[] => [
  ...new Set([...action.artifactIds, ...(action.pending?.artifactIds ?? [])]),
];

/** 檢查人數、一人一職、神器上限與唯一性；同一欄位自己占用的人員與神器可沿用。 */
function validateCrew(tx: Tx, def: CommercialActionDef, request: CrewRequest): Result {
  const { draft, content } = tx;
  const { slot, adventurerIds, artifactIds } = request;
  if (
    adventurerIds.length === 0 ||
    adventurerIds.length > commercialCrewLimit(draft, content.config) ||
    new Set(adventurerIds).size !== adventurerIds.length ||
    !adventurerIds.every((id) => Object.hasOwn(draft.adventurers, id))
  ) {
    return fail('invalid_crew');
  }
  const available = (id: string): boolean => {
    const assignment = draft.adventurers[id]!.assignment;
    return assignment.kind === 'idle' || (assignment.kind === 'commercial' && assignment.slot === slot);
  };
  if (!adventurerIds.every(available)) return fail('adventurer_busy');

  if (
    artifactIds.length > content.config.artifactSlotsPerAction ||
    new Set(artifactIds).size !== artifactIds.length ||
    !artifactIds.every((id) => draft.artifacts.includes(id) && content.artifacts.get(id)?.kind === 'commercial')
  ) {
    return fail('invalid_artifacts');
  }
  const others = [...draft.commercial.filter((a) => a.slot !== slot).flatMap(occupiedArtifacts), ...(draft.combat?.setup.artifactIds ?? [])];
  if (artifactIds.some((id) => others.includes(id))) return fail('artifact_busy');

  return crewStatTotal(draft, content, def, adventurerIds) === null ? fail('not_configured') : ok(undefined);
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
  if (!meetsCondition(draft, def.unlockCondition)) return fail('locked');

  const crew = validateCrew(tx, def, request);
  if (!crew.ok) return crew;

  const action: CommercialAction = {
    slot,
    actionId,
    adventurerIds: [...adventurerIds],
    artifactIds: [...artifactIds],
    phase: { kind: 'waiting-start', since: draft.lastSimulatedAt, reason: 'materials' },
    pending: null,
  };
  draft.commercial.push(action);
  draft.commercial.sort((a, b) => a.slot - b.slot);
  for (const id of adventurerIds) draft.adventurers[id]!.assignment = { kind: 'commercial', slot };
  beginCycle(tx, action);
  return ok(undefined);
}

const sameMembers = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/** 重新計算欄位占用：釋放不再需要的人員，並預留新配置的人員。 */
function syncAssignments(tx: Tx, slot: number): void {
  const action = tx.draft.commercial.find((a) => a.slot === slot);
  const occupied = action ? occupiedCrew(action) : [];
  for (const [id, adventurer] of Object.entries(tx.draft.adventurers)) {
    const { assignment } = adventurer;
    if (occupied.includes(id)) adventurer.assignment = { kind: 'commercial', slot };
    else if (assignment.kind === 'commercial' && assignment.slot === slot) adventurer.assignment = { kind: 'idle' };
  }
}

/**
 * 設定下一週期的人員與神器，不影響當前週期（B-3f）。
 * 新人員與神器立即預留、不可他派；舊人員與神器留到本週期結束才釋放。
 */
export function reconfigureCommercial(tx: Tx, request: CrewRequest): Result {
  const { draft, content } = tx;
  const action = draft.commercial.find((a) => a.slot === request.slot);
  if (!action) return fail('slot_empty');
  const def = content.commercialActions.get(action.actionId);
  if (!def) return fail('unknown_id');
  const valid = validateCrew(tx, def, request);
  if (!valid.ok) return valid;
  const unchanged =
    sameMembers(request.adventurerIds, action.adventurerIds) && sameMembers(request.artifactIds, action.artifactIds);
  action.pending = unchanged
    ? null
    : { adventurerIds: [...request.adventurerIds], artifactIds: [...request.artifactIds] };
  syncAssignments(tx, action.slot);
  // 尚未開工時沒有「當前週期」，由 beginCycle 立即套用。
  if (action.phase.kind === 'waiting-start') beginCycle(tx, action);
  return ok(undefined);
}

export interface StopOutcome {
  /** 可退回倉庫的材料。 */
  returned: ItemStack[];
  /** 停止後會失去的物品：放不回倉庫的材料，或待入庫的產出。 */
  lost: ItemStack[];
}

/** 預覽現在停止行動的結果，供確認視窗顯示。 */
export function stopOutcome(state: GameState, config: GameConfig, action: CommercialAction): StopOutcome {
  if (action.phase.kind === 'waiting-space') return { returned: [], lost: action.phase.outputs };
  const outcome: StopOutcome = { returned: [], lost: [] };
  if (action.phase.kind !== 'producing') return outcome;
  let free = warehouseCapacity(state, config) - warehouseUsedSlots(state);
  for (const stack of action.phase.reserved) {
    const isNewKind = itemCount(state, stack.itemId) === 0;
    if (isNewKind && free <= 0) {
      outcome.lost.push(stack);
      continue;
    }
    if (isNewKind) free -= 1;
    outcome.returned.push(stack);
  }
  return outcome;
}

const sameStacks = (a: readonly ItemStack[], b: readonly ItemStack[]): boolean =>
  a.length === b.length && a.every((s) => b.some((t) => t.itemId === s.itemId && t.count === s.count));

/**
 * 停止行動並釋放人員與神器；已結算的週期不受影響（§6.4）。
 * 會失去物品時，acceptedLoss 必須與實際損失完全相同，否則不變動任何狀態（B-3a、B-3d）。
 * 捨棄待入庫產出時不給 EXP，也不退回該批已消耗的材料。
 */
export function stopCommercial(tx: Tx, slot: number, acceptedLoss: readonly ItemStack[]): Result {
  const { draft, content } = tx;
  const action = draft.commercial.find((a) => a.slot === slot);
  if (!action) return fail('slot_empty');
  const { returned, lost } = stopOutcome(draft, content.config, action);
  if (lost.length > 0 && !sameStacks(lost, acceptedLoss)) {
    if (acceptedLoss.length > 0) return fail('stale_request');
    return fail(action.phase.kind === 'waiting-space' ? 'pending_output' : 'refund_blocked');
  }
  const refunded = depositAll(tx, returned);
  if (!refunded.ok) return refunded;
  draft.commercial = draft.commercial.filter((a) => a !== action);
  syncAssignments(tx, slot);
  return ok(undefined);
}

/** 檢查並扣除材料、鎖定快照後開始一個週期；條件不足時改為等待。回傳是否已開始。 */
export function beginCycle(tx: Tx, action: CommercialAction): boolean {
  const { draft, content } = tx;
  if (action.pending) {
    action.adventurerIds = action.pending.adventurerIds;
    action.artifactIds = action.pending.artifactIds;
    action.pending = null;
    syncAssignments(tx, action.slot);
  }
  const def = content.commercialActions.get(action.actionId);
  const statTotal = def ? crewStatTotal(draft, content, def, action.adventurerIds) : null;
  const duration = def && statTotal !== null ? cycleDuration(def, statTotal, content.config, commercialBonus(content, action.artifactIds, 'speed')) : null;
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
  const outputBonus: Record<string, number> = {};
  for (const { itemId } of def.outputs) {
    const bonus = commercialBonus(content, action.artifactIds, 'output', content.items.get(itemId));
    if (bonus !== 0) outputBonus[itemId] = bonus;
  }
  action.phase = {
    kind: 'producing',
    startedAt: draft.lastSimulatedAt,
    endsAt: draft.lastSimulatedAt + duration,
    reserved: def.inputs.map((s) => ({ ...s })),
    outputs: def.outputs.map((s) => ({ ...s })),
    outputBonus,
    exp: Math.round(applyPercent(def.exp, commercialBonus(content, action.artifactIds, 'exp'))),
    statTotal,
    crewStages,
  };
  return true;
}

/** 週期時間到：產量在此抽選一次並保存，再由 settleOutput 入庫；等待空位不會重抽（F-9f）。 */
export function completeCycle(tx: Tx, action: CommercialAction): void {
  if (action.phase.kind !== 'producing') return;
  const { outputBonus, exp } = action.phase;
  const outputs = action.phase.outputs
    .map(({ itemId, count }) => ({
      itemId,
      count: randomRound(applyPercent(count, outputBonus[itemId] ?? 0), tx.draft.rng.commercial),
    }))
    .filter((s) => s.count > 0);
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
