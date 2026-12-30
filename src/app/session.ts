import { refreshCollectionGp } from '../domain/collection';
import { itemCount } from '../domain/warehouse';
import { initializeTavern } from '../domain/tavern';
import { ok, fail } from '../domain/types';
import type { ContentPack, GameEvent, GameState, Result } from '../domain/types';
import { SaveError, parseSaveJson, readSaveFile, toSaveFile } from '../persistence/saveFile';
import { RevisionConflictError } from '../persistence/saveRepository';
import type { SaveRepository } from '../persistence/saveRepository';
import { advanceTo, nextEventTime } from '../simulation/advance';
import { beginTx, runCommand, transact } from '../state/commands';
import type { Command } from '../state/commands';
import { createNewGame } from '../state/newGame';
import type { WriterLock } from './writerLock';

export type Phase =
  | { kind: 'booting' }
  | { kind: 'blocked' } // 其他分頁正在使用
  /** 事件量較大，分批結算中；progress 為 0～1。期間不接受任何操作（§11.2）。 */
  | { kind: 'settling'; progress: number }
  | { kind: 'running' }
  | { kind: 'load-failed'; error: SaveError } // 存檔存在但無法讀取：絕不自動覆寫
  | { kind: 'storage-error'; message: string }
  | { kind: 'conflict' }; // 存檔已被其他寫入者更新，停止寫入

export type SaveStatus = { kind: 'saved'; at: number } | { kind: 'saving' } | { kind: 'error'; message: string };

/** 重新開啟或久未開啟後的結算摘要；收益已入帳，僅供檢視（§11.2）。 */
export interface AwaySummary {
  from: number;
  to: number;
  expGained: number;
  expWasted: number;
  /** 行動 id → 完成週期數 */
  cycles: Record<string, number>;
  battles: number;
  clears: number;
  battleGold: number;
  wages: number;
  /** 物品 id → 淨增減 */
  itemChanges: Record<string, number>;
}

interface Settled {
  state: GameState;
  /** 不含逐週期結算事件，僅供畫面提示。 */
  events: GameEvent[];
  rolledBackMs: number;
  away: AwaySummary;
}

/** 每批最多處理的事件數；批次之間讓出主執行緒。只影響流暢度，不影響結果。 */
const EVENTS_PER_BATCH = 20_000;
/** 結算時間超過此長度才顯示離線摘要。 */
const AWAY_SUMMARY_MS = 60_000;

const yieldToBrowser = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** 逐批推進；每次 next() 處理一批並回報進度，全部完成後回傳結果。原狀態不會被修改。 */
function* settleInBatches(from: GameState, content: ContentPack, target: number): Generator<number, Settled> {
  const tx = beginTx(from, content);
  const away: AwaySummary = {
    from: from.lastSimulatedAt,
    to: from.lastSimulatedAt,
    expGained: 0,
    expWasted: 0,
    cycles: {},
    battles: 0,
    clears: 0,
    battleGold: 0,
    wages: 0,
    itemChanges: {},
  };
  const events: GameEvent[] = [];
  for (;;) {
    const { done, rolledBackMs } = advanceTo(tx, target, EVENTS_PER_BATCH);
    for (const event of tx.events.splice(0)) {
      if (event.type !== 'commercialSettled') {
        events.push(event);
        continue;
      }
      away.cycles[event.actionId] = (away.cycles[event.actionId] ?? 0) + 1;
      away.expGained += event.expGained;
      away.expWasted += event.expWasted;
    }
    if (done) {
      away.to = tx.draft.lastSimulatedAt;
      for (const id of new Set([...Object.keys(from.warehouse), ...Object.keys(tx.draft.warehouse)])) {
        const change = itemCount(tx.draft, id) - itemCount(from, id);
        if (change !== 0) away.itemChanges[id] = change;
      }
      const [then, now] = [from.combatRecord, tx.draft.combatRecord];
      away.battles = now.attempts - then.attempts;
      away.clears = now.clears - then.clears;
      away.wages = now.total.wages - then.total.wages;
      away.battleGold = now.total.gold - then.total.gold;
      away.expGained += now.total.exp - then.total.exp;
      away.expWasted += now.total.expWasted - then.total.expWasted;
      return { state: tx.draft, events, rolledBackMs, away };
    }
    yield (tx.draft.lastSimulatedAt - from.lastSimulatedAt) / (target - from.lastSimulatedAt);
  }
}

export interface SessionSnapshot {
  phase: Phase;
  state: GameState | null;
  save: SaveStatus;
  /** 最近一次裝置時間倒退的幅度；玩家關閉提示後歸零。 */
  rolledBackMs: number;
  away: AwaySummary | null;
}

export interface SessionDeps {
  content: ContentPack;
  repository: SaveRepository;
  lock: WriterLock;
  now: () => number;
  seed: () => readonly [number, number, number];
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * 遊戲執行階段的唯一入口：載入、時間推進、指令與存檔都經過這裡。
 * UI 只能讀取 snapshot 與送出 Command，不直接修改狀態。
 */
export class GameSession {
  readonly content: ContentPack;
  private readonly deps: SessionDeps;
  private snapshot: SessionSnapshot = {
    phase: { kind: 'booting' },
    state: null,
    save: { kind: 'saving' },
    rolledBackMs: 0,
    away: null,
  };
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(events: GameEvent[]) => void>();
  private revision = 0;
  /** 寫入一律排隊，避免同頁的兩次寫入互相競爭版次。 */
  private writeQueue: Promise<void> = Promise.resolve();
  private writeQueued = false;
  /** 匯入／重置期間鎖住指令，避免變更被隨後的整份取代吃掉。 */
  private replacing = false;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.content = deps.content;
  }

  getSnapshot = (): SessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  onEvents = (listener: (events: GameEvent[]) => void): (() => void) => {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  };

  private update(patch: Partial<SessionSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  async start(): Promise<void> {
    const { content, repository, lock, now, seed } = this.deps;
    try {
      await lock.acquire(() => this.update({ phase: { kind: 'blocked' } }));
      this.update({ phase: { kind: 'booting' } });
      const record = await repository.read(content.id);
      this.revision = record?.revision ?? 0;
      if (!record) {
        await this.begin(createNewGame(content, now(), seed()), false);
        return;
      }
      const { state, migratedFrom } = readSaveFile(record.file, content.id);
      await this.begin(state, migratedFrom !== null);
    } catch (error) {
      if (error instanceof SaveError) this.update({ phase: { kind: 'load-failed', error } });
      else this.fail(error, { kind: 'storage-error', message: messageOf(error) });
    }
  }

  /** 結算完成並寫入後才開放操作，重新整理也不會重複結算（§11.2、§12.3）。 */
  private async begin(loaded: GameState, backupPrevious: boolean): Promise<void> {
    const ready = transact(loaded, this.content, (tx) => {
      refreshCollectionGp(tx);
      initializeTavern(tx);
      return ok(undefined);
    });
    const settled = await this.settle(ready.ok ? ready.value.state : loaded);
    await this.write(settled.state, backupPrevious);
    this.commit(settled, { away: null });
  }

  /** 推進到現在；事件量大時分批執行並回報進度，不截斷離線時間。 */
  private async settle(from: GameState): Promise<Settled> {
    const batches = settleInBatches(from, this.content, this.deps.now());
    for (;;) {
      const step = batches.next();
      if (step.done) return step.value;
      this.update({ phase: { kind: 'settling', progress: step.value } });
      await yieldToBrowser();
    }
  }

  private commit({ state, events, rolledBackMs, away }: Settled, patch: Partial<SessionSnapshot> = {}): void {
    const showAway = away.to - away.from >= AWAY_SUMMARY_MS && (Object.keys(away.cycles).length > 0 || away.battles > 0);
    this.update({ phase: { kind: 'running' }, state, ...(rolledBackMs > 0 ? { rolledBackMs } : {}), ...patch, ...(showAway ? { away } : {}) });
    this.emit(events);
  }

  private get writable(): boolean {
    return this.snapshot.phase.kind === 'running' && !this.replacing;
  }

  dispatch(command: Command): Result {
    const { state: before } = this.snapshot;
    if (!this.writable || !before) return fail('not_ready');
    // 指令必須作用在「現在」的狀態；若待處理事件太多，先轉為分批結算。
    const step = settleInBatches(before, this.content, this.deps.now()).next();
    if (!step.done) {
      void this.sync();
      return fail('not_ready');
    }
    const result = transact(step.value.state, this.content, (tx) => runCommand(tx, command));
    if (!result.ok) return result;
    this.commit({ ...step.value, state: result.value.state, events: [...step.value.events, ...result.value.events] });
    void this.saveNow();
    return ok(undefined);
  }

  /** 有事件到期時更新畫面；不存檔，因為從上次存檔重新推進會得到相同結果。 */
  tick(): void {
    const { state } = this.snapshot;
    if (!this.writable || !state) return;
    const due = nextEventTime(state, this.content);
    const now = this.deps.now();
    // 裝置時間倒退時也要處理，否則畫面會停住（X-5）。
    if (now >= state.lastSimulatedAt && (due === null || due > now)) return;
    const step = settleInBatches(state, this.content, now).next();
    if (step.done) this.commit(step.value);
    else void this.sync();
  }

  dismissAway(): void {
    this.update({ away: null });
  }

  dismissRollback(): void {
    this.update({ rolledBackMs: 0 });
  }

  private emit(events: GameEvent[]): void {
    if (events.length === 0) return;
    for (const listener of this.eventListeners) listener(events);
  }

  /** 推進到現在並存檔；由定時器與頁面生命週期事件呼叫。 */
  async sync(): Promise<void> {
    const { state } = this.snapshot;
    if (!this.writable || !state) return;
    // 一批內可完成時必須同步提交；否則 await 期間進來的指令會被這份舊狀態蓋掉。
    const step = settleInBatches(state, this.content, this.deps.now()).next();
    this.commit(step.done ? step.value : await this.settle(state));
    await this.saveNow();
  }

  /** 排入一次寫入；尚未開始的寫入會合併，實際寫入時取當下最新狀態。 */
  private saveNow(): Promise<void> {
    if (!this.writeQueued) {
      this.writeQueued = true;
      this.writeQueue = this.writeQueue.then(async () => {
        this.writeQueued = false;
        const { state, phase } = this.snapshot;
        if (!state || phase.kind !== 'running') return;
        try {
          await this.write(state, false);
        } catch (error) {
          this.fail(error, null);
        }
      });
    }
    return this.writeQueue;
  }

  private async write(state: GameState, backupPrevious: boolean): Promise<void> {
    const at = this.deps.now();
    this.update({ save: { kind: 'saving' } });
    this.revision = await this.deps.repository.write(
      this.content.id,
      toSaveFile(state, this.content.id, at),
      this.revision,
      { backupPrevious },
    );
    this.update({ save: { kind: 'saved', at } });
  }

  private fail(error: unknown, phase: Phase | null): void {
    const save: SaveStatus = { kind: 'error', message: messageOf(error) };
    if (error instanceof RevisionConflictError) this.update({ phase: { kind: 'conflict' }, save });
    else this.update(phase ? { phase, save } : { save });
  }

  exportJson(): string {
    const { state } = this.snapshot;
    if (!state) throw new Error('尚無可匯出的存檔');
    return JSON.stringify(toSaveFile(state, this.content.id, this.deps.now()), null, 2);
  }

  /** 讀取失敗時仍可匯出原始資料供備份。 */
  async exportStoredJson(which: 'current' | 'backup'): Promise<string | null> {
    const { repository } = this.deps;
    const record = await (which === 'current' ? repository.read(this.content.id) : repository.readBackup(this.content.id));
    return record ? JSON.stringify(record.file, null, 2) : null;
  }

  /** 驗證後以匯入內容取代目前存檔；驗證或寫入失敗時目前進度不變。 */
  async importJson(json: string): Promise<void> {
    const { state } = parseSaveJson(json, this.content.id);
    await this.replaceWith(state);
  }

  async reset(): Promise<void> {
    await this.replaceWith(createNewGame(this.content, this.deps.now(), this.deps.seed()));
  }

  private async replaceWith(next: GameState): Promise<void> {
    const { phase } = this.snapshot;
    if (this.replacing || (phase.kind !== 'running' && phase.kind !== 'load-failed')) throw new Error('目前無法取代存檔');
    this.replacing = true;
    try {
      await this.writeQueue;
      await this.begin(next, true);
    } catch (error) {
      this.update({ phase }); // 結算期間可能已改為 settling，失敗時還原
      this.fail(error, null);
      throw error;
    } finally {
      this.replacing = false;
    }
  }
}
