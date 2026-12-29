/** 確保同一時間只有一個分頁能結算與寫入存檔。 */
export interface WriterLock {
  /** 取得鎖後 resolve；若需等待其他分頁，先呼叫 onBlocked。頁面關閉時由瀏覽器自動釋放。 */
  acquire(onBlocked: () => void): Promise<void>;
}

export function createWriterLock(name: string, locks: LockManager | undefined): WriterLock {
  return {
    async acquire(onBlocked) {
      // 不支援 Web Locks 的環境退回僅靠存檔版次比對（SaveRepository.write）防止覆寫。
      if (!locks) return;
      const request = (options: LockOptions): Promise<boolean> =>
        new Promise((resolve, reject) => {
          locks
            .request(name, options, (lock) => {
              resolve(lock !== null);
              // 永不 resolve 的 Promise 代表持有到頁面結束。
              return lock === null ? undefined : new Promise<void>(() => {});
            })
            .catch(reject);
        });
      if (await request({ ifAvailable: true })) return;
      onBlocked();
      await request({});
    },
  };
}
