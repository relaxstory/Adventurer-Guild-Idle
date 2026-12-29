import { ok, fail } from '../domain/types';
import type { ContentPack, GameEvent, GameState, Result, Tx } from '../domain/types';
import { SaveError, parseSaveJson, readSaveFile, toSaveFile } from '../persistence/saveFile';
import { RevisionConflictError } from '../persistence/saveRepository';
import type { SaveRepository } from '../persistence/saveRepository';
import { advanceTo } from '../simulation/advance';
import type { AdvanceReport } from '../simulation/advance';
import { runCommand, transact } from '../state/commands';
import type { Command } from '../state/commands';
import { createNewGame } from '../state/newGame';
import type { WriterLock } from './writerLock';

export type Phase =
  | { kind: 'booting' }
  | { kind: 'blocked' } // 其他分頁正在使用
  | { kind: 'running' }
  | { kind: 'load-failed'; error: SaveError } // 存檔存在但無法讀取：絕不自動覆寫
  | { kind: 'storage-error'; message: string }
  | { kind: 'conflict' }; // 存檔已被其他寫入者更新，停止寫入

export type SaveStatus = { kind: 'saved'; at: number } | { kind: 'saving' } | { kind: 'error'; message: string };

export interface SessionSnapshot {
  phase: Phase;
  state: GameState | null;
  save: SaveStatus;
  /** 裝置時間早於存檔已結算時間的差距；0 為正常。 */
  clockBehindMs: number;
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
    clockBehindMs: 0,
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
    const { state, report } = this.advance(loaded);
    await this.write(state, backupPrevious);
    this.update({ phase: { kind: 'running' }, state, clockBehindMs: report.clockBehindMs });
  }

  private advance(from: GameState): { state: GameState; events: GameEvent[]; report: AdvanceReport } {
    const result = transact(from, this.content, (tx: Tx) => ok(advanceTo(tx, this.deps.now())));
    if (!result.ok) throw new Error(result.error); // advanceTo 不會失敗，僅為型別收斂
    return { state: result.value.state, events: result.value.events, report: result.value.value };
  }

  private get writable(): boolean {
    return this.snapshot.phase.kind === 'running' && !this.replacing;
  }

  dispatch(command: Command): Result {
    const { state: before } = this.snapshot;
    if (!this.writable || !before) return fail('not_ready');
    const advanced = this.advance(before);
    const result = transact(advanced.state, this.content, (tx) => runCommand(tx, command));
    if (!result.ok) return result;
    this.update({ state: result.value.state, clockBehindMs: advanced.report.clockBehindMs });
    this.emit([...advanced.events, ...result.value.events]);
    void this.saveNow();
    return ok(undefined);
  }

  private emit(events: GameEvent[]): void {
    if (events.length === 0) return;
    for (const listener of this.eventListeners) listener(events);
  }

  /** 推進到現在並存檔；由定時器與頁面生命週期事件呼叫。 */
  async sync(): Promise<void> {
    const { state } = this.snapshot;
    if (!this.writable || !state) return;
    const advanced = this.advance(state);
    this.update({ state: advanced.state, clockBehindMs: advanced.report.clockBehindMs });
    this.emit(advanced.events);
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
    const { kind } = this.snapshot.phase;
    if (this.replacing || (kind !== 'running' && kind !== 'load-failed')) throw new Error('目前無法取代存檔');
    this.replacing = true;
    try {
      await this.writeQueue;
      await this.begin(next, true);
    } catch (error) {
      this.fail(error, null);
      throw error;
    } finally {
      this.replacing = false;
    }
  }
}
