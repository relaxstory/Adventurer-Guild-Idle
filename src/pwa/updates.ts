import { registerSW } from 'virtual:pwa-register';

export interface PwaCallbacks {
  /** 新版已下載並等待套用；呼叫 apply 才會啟用新版並重新載入。 */
  onUpdateReady: (apply: () => Promise<void>) => void;
  onOfflineReady: () => void;
}

export function registerPwa({ onUpdateReady, onOfflineReady }: PwaCallbacks): void {
  const update = registerSW({
    onNeedRefresh: () => onUpdateReady(() => update(true)),
    onOfflineReady,
  });
}
