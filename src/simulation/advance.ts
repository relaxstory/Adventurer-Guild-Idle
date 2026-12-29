import type { Tx } from '../domain/types';

export interface AdvanceReport {
  /** 本次結算的時間長度；時鐘回撥時為 0。 */
  elapsedMs: number;
  /** 現在時間早於已結算時間的差距；正常為 0。 */
  clockBehindMs: number;
}

/**
 * 將遊戲推進到目標時間。線上與離線都只透過此函式推進（§11.1）。
 * M1 尚無任何會隨時間產出的活動，因此只推進時間；M2 的事件排程應加在此處。
 */
export function advanceTo(tx: Tx, targetTime: number): AdvanceReport {
  const diff = targetTime - tx.draft.lastSimulatedAt;
  if (diff <= 0) return { elapsedMs: 0, clockBehindMs: -diff || 0 };
  tx.draft.lastSimulatedAt = targetTime;
  return { elapsedMs: diff, clockBehindMs: 0 };
}
