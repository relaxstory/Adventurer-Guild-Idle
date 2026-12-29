import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import type { SaveFile } from './saveFile';

export interface SaveRecord {
  /** 每次寫入遞增，用來偵測其他分頁是否改過存檔。 */
  revision: number;
  /** 讀出時一律視為未知資料，需經 readSaveFile 驗證。 */
  file: unknown;
}

interface SaveDb extends DBSchema {
  saves: { key: string; value: SaveRecord };
  /** 每個槽位保留一份：匯入、重置或 schema 遷移前的存檔。 */
  backups: { key: string; value: SaveRecord };
}

export class RevisionConflictError extends Error {
  override readonly name = 'RevisionConflictError';
}

export class SaveRepository {
  private readonly dbName: string;
  private db: Promise<IDBPDatabase<SaveDb>> | null = null;

  constructor(dbName = 'adventurer-guild-idle') {
    this.dbName = dbName;
  }

  private open(): Promise<IDBPDatabase<SaveDb>> {
    if (this.db) return this.db;
    const forget = (): void => {
      this.db = null;
    };
    this.db = openDB<SaveDb>(this.dbName, 1, {
      upgrade(db) {
        db.createObjectStore('saves');
        db.createObjectStore('backups');
      },
      // 未來版本要升級資料庫時主動讓出連線，避免卡住新版。
      blocking(_current, _blocked, event) {
        (event.target as IDBDatabase).close();
        forget();
      },
      terminated: forget,
    });
    this.db.catch(forget); // 開啟失敗時允許下次重試
    return this.db;
  }

  async read(slot: string): Promise<SaveRecord | undefined> {
    return (await this.open()).get('saves', slot);
  }

  async readBackup(slot: string): Promise<SaveRecord | undefined> {
    return (await this.open()).get('backups', slot);
  }

  /**
   * 在單一交易內比對版次並寫入；版次不符代表另有寫入者，此時不覆寫。
   * expectedRevision 為 0 代表預期尚無存檔。
   */
  async write(
    slot: string,
    file: SaveFile,
    expectedRevision: number,
    options: { backupPrevious?: boolean } = {},
  ): Promise<number> {
    const tx = (await this.open()).transaction(['saves', 'backups'], 'readwrite');
    const saves = tx.objectStore('saves');
    const previous = await saves.get(slot);
    if ((previous?.revision ?? 0) !== expectedRevision) {
      await tx.done;
      throw new RevisionConflictError(`預期版次 ${expectedRevision}，實際為 ${previous?.revision ?? 0}`);
    }
    const revision = expectedRevision + 1;
    await Promise.all([
      options.backupPrevious && previous ? tx.objectStore('backups').put(previous, slot) : undefined,
      saves.put({ revision, file }, slot),
      tx.done,
    ]);
    return revision;
  }
}
