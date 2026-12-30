import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { GameSession, SaveStatus, SessionSnapshot } from '../app/session';
import { registerPwa } from '../pwa/updates';
import { ConfirmDialog, Meter } from './components/ui';
import type { ConfirmRequest } from './components/ui';
import { GameUiContext } from './context';
import type { GameUi } from './context';
import { downloadJson } from './download';
import { AwayPanel } from './components/AwayPanel';
import { AdventurersPage } from './pages/AdventurersPage';
import { CollectionPage } from './pages/CollectionPage';
import { CombatPage } from './pages/CombatPage';
import { CommercialPage } from './pages/CommercialPage';
import { DemoPage } from './pages/DemoPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShopPage } from './pages/ShopPage';
import { TavernPage } from './pages/TavernPage';
import { UpgradesPage } from './pages/UpgradesPage';
import { WarehousePage } from './pages/WarehousePage';
import { stopReasonText } from './combatText';
import { formatDuration, formatNumber, nodeName, ruleErrorText, saveErrorText } from './text';

/** primary：手機底部常駐；其餘收在「更多」。桌面版全部直接顯示。 */
const pages = [
  { id: 'overview', label: '總覽', Page: OverviewPage, primary: true, demoOnly: false },
  { id: 'adventurers', label: '冒險者', Page: AdventurersPage, primary: true, demoOnly: false },
  { id: 'combat', label: '戰鬥', Page: CombatPage, primary: true, demoOnly: false },
  { id: 'commercial', label: '商業', Page: CommercialPage, primary: true, demoOnly: false },
  { id: 'warehouse', label: '倉庫', Page: WarehousePage, primary: true, demoOnly: false },
  { id: 'shop', label: '商店', Page: ShopPage, primary: false, demoOnly: false },
  { id: 'tavern', label: '酒館', Page: TavernPage, primary: false, demoOnly: false },
  { id: 'upgrades', label: '擴建', Page: UpgradesPage, primary: false, demoOnly: false },
  { id: 'collection', label: '圖鑑', Page: CollectionPage, primary: false, demoOnly: false },
  { id: 'settings', label: '設定', Page: SettingsPage, primary: false, demoOnly: false },
  { id: 'demo', label: '測試', Page: DemoPage, primary: false, demoOnly: true },
] as const;

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

const TOAST_MS = 4000;
let lastToastId = 0;

function saveText(save: SaveStatus): string {
  if (save.kind === 'saving') return '存檔中…';
  if (save.kind === 'error') return '存檔失敗';
  return `已存檔 ${new Date(save.at).toLocaleTimeString('zh-TW', { hour12: false })}`;
}

export function App({ session }: { session: GameSession }) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { content } = session;
  const [pageId, setPageId] = useState<string>('overview');
  const [moreOpen, setMoreOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  /** 新版就緒時為套用函式，否則為 null。 */
  const [applyUpdate, setApplyUpdate] = useState<(() => Promise<void>) | null>(null);

  const notify = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    lastToastId += 1;
    const id = lastToastId;
    setToasts((list) => [...list.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  useEffect(
    () =>
      session.onEvents((events) => {
        for (const event of events) {
          if (event.type === 'collected') notify(`圖鑑登錄：${nodeName(content, event.nodeId)}，GP +${event.gp}`);
          else if (event.type === 'guildLevelUp') notify(`公會升至 Lv.${event.to}`);
          else if (event.type === 'combatStopped') {
            notify(`${content.dungeons.get(event.dungeonId)?.name ?? '地牢'}：${stopReasonText[event.reason]}`);
          }
        }
      }),
    [session, content, notify],
  );

  useEffect(() => {
    registerPwa({
      onUpdateReady: (apply) => setApplyUpdate(() => apply),
      onOfflineReady: () => notify('已可離線遊玩'),
    });
  }, [notify]);

  const ui = useMemo<GameUi | null>(
    () =>
      snapshot.state && {
        session,
        content,
        state: snapshot.state,
        notify,
        confirm: setConfirmRequest,
        run: (command, successText) => {
          const result = session.dispatch(command);
          if (!result.ok) notify(ruleErrorText[result.error], 'error');
          else if (successText) notify(successText);
        },
      },
    [session, content, snapshot.state, notify],
  );

  const visiblePages = pages.filter((p) => !p.demoOnly || content.id === 'demo');
  const Page = visiblePages.find((p) => p.id === pageId)?.Page ?? OverviewPage;
  const inMore = visiblePages.some((p) => p.id === pageId && !p.primary);
  const tab = (p: (typeof pages)[number]) => (
    <button
      key={p.id}
      type="button"
      aria-current={p.id === pageId ? 'page' : undefined}
      onClick={() => {
        setPageId(p.id);
        setMoreOpen(false);
        window.scrollTo(0, 0);
      }}
    >
      {p.label}
    </button>
  );
  const running = snapshot.phase.kind === 'running' && ui !== null;

  return (
    <div className="app">
      <header className="topbar">
        <h1>冒險者公會</h1>
        {running && (
          <div className="topbar-stats">
            <span className="num gold" data-testid="gold">
              {formatNumber(ui.state.gold)} 金幣
            </span>
            <span className={snapshot.save.kind === 'error' ? 'save bad' : 'save'} data-testid="save-status" data-kind={snapshot.save.kind}>
              {saveText(snapshot.save)}
            </span>
          </div>
        )}
      </header>

      {content.id === 'demo' && <p className="banner demo">測試資料版：數值、物品與能力皆非正式內容</p>}
      {applyUpdate && (
        <div className="banner update" role="status">
          <span>新版本已就緒，更新前會先存檔。</span>
          <button
            type="button"
            onClick={() => void session.sync().then(applyUpdate)}
          >
            立即更新
          </button>
        </div>
      )}
      {running && snapshot.save.kind === 'error' && (
        <p className="banner error" role="alert">
          存檔失敗，將自動重試。請先到「設定」匯出存檔備份。（{snapshot.save.message}）
        </p>
      )}
      {running && snapshot.rolledBackMs > 60_000 && (
        <div className="banner error" role="alert">
          <span>裝置時間倒退了 {formatDuration(snapshot.rolledBackMs)}。已改以目前時間繼續計時，進度與剩餘時間不變。</span>
          <button type="button" onClick={() => session.dismissRollback()}>
            知道了
          </button>
        </div>
      )}

      <main>
        {running ? (
          <GameUiContext value={ui}>
            {snapshot.away && <AwayPanel summary={snapshot.away} />}
            <Page />
          </GameUiContext>
        ) : (
          <PhaseScreen snapshot={snapshot} session={session} confirm={setConfirmRequest} notify={notify} />
        )}
      </main>

      {running && (
        <nav className="tabs" aria-label="主要頁面">
          {visiblePages.filter((p) => p.primary).map(tab)}
          <button type="button" className="more-toggle" aria-expanded={moreOpen} aria-current={inMore ? 'page' : undefined} onClick={() => setMoreOpen(!moreOpen)}>
            更多
          </button>
          <div className={moreOpen ? 'more open' : 'more'}>{visiblePages.filter((p) => !p.primary).map(tab)}</div>
        </nav>
      )}

      <div className="toasts" role="status">
        {toasts.map((t) => (
          <p key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </p>
        ))}
      </div>
      {confirmRequest && <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />}
    </div>
  );
}

function PhaseScreen({
  snapshot,
  session,
  confirm,
  notify,
}: {
  snapshot: SessionSnapshot;
  session: GameSession;
  confirm: (request: ConfirmRequest) => void;
  notify: GameUi['notify'];
}) {
  const { phase } = snapshot;
  const reload = (
    <button type="button" className="primary" onClick={() => window.location.reload()}>
      重新載入
    </button>
  );
  switch (phase.kind) {
    case 'booting':
    case 'running':
      return <p className="screen">讀取存檔並結算中…</p>;
    case 'settling':
      return (
        <div className="screen">
          <Meter label="離線進度結算中（%）" value={Math.floor(phase.progress * 100)} max={100} />
        </div>
      );
    case 'blocked':
      return (
        <div className="screen">
          <h2>遊戲已在另一個分頁開啟</h2>
          <p>為避免重複結算，同時只能有一個分頁進行遊戲。關閉另一個分頁後，這裡會自動繼續。</p>
        </div>
      );
    case 'conflict':
      return (
        <div className="screen">
          <h2>存檔已被其他分頁更新</h2>
          <p>此分頁已停止存檔，以免覆蓋較新的進度。</p>
          {reload}
        </div>
      );
    case 'storage-error':
      return (
        <div className="screen">
          <h2>無法使用瀏覽器儲存空間</h2>
          <p>請確認未使用封鎖網站資料的模式，且裝置仍有可用空間。（{phase.message}）</p>
          {reload}
        </div>
      );
    case 'load-failed':
      return (
        <div className="screen">
          <h2>無法讀取存檔</h2>
          <p>{saveErrorText[phase.error.code]}。原始存檔未被更動，建議先匯出備份。</p>
          {phase.error.details.length > 0 && (
            <ul>
              {phase.error.details.slice(0, 5).map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
          <div className="row">
            <button
              type="button"
              className="primary"
              onClick={() => {
                session.exportStoredJson('current').then(
                  (json) => json && downloadJson(json, 'raw'),
                  () => notify('匯出失敗', 'error'),
                );
              }}
            >
              匯出原始存檔
            </button>
            <button
              type="button"
              className="danger"
              onClick={() =>
                confirm({
                  title: '重新開始遊戲？',
                  body: <p>目前無法讀取的存檔會移至備份，並建立全新進度。</p>,
                  confirmLabel: '重新開始',
                  danger: true,
                  onConfirm: () => void session.reset().catch(() => notify('重置失敗', 'error')),
                })
              }
            >
              重新開始
            </button>
          </div>
        </div>
      );
  }
}
