import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import type { Param } from '../../domain/params';
import { SaveError, parseSaveJson } from '../../persistence/saveFile';
import { Panel, StatusTag } from '../components/ui';
import { useGame } from '../context';
import { downloadJson } from '../download';
import { formatNumber, formatTime, saveErrorText } from '../text';

function paramValueText(value: unknown): string {
  if (value === null) return '—';
  if (typeof value === 'number') return formatNumber(value);
  if (Array.isArray(value)) return value.map(paramValueText).join(' → ');
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => `${k} ${paramValueText(v)}`).join('、');
  return String(value);
}

const errorText = (error: unknown): string =>
  error instanceof SaveError ? saveErrorText[error.code] : '操作失敗，目前進度未變更';

export function SettingsPage() {
  const { session, content, state, notify, confirm } = useGame();
  const fileInput = useRef<HTMLInputElement>(null);

  const chooseImport = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const json = await file.text();
      const incoming = parseSaveJson(json, content.id); // 先驗證，通過才詢問
      confirm({
        title: '匯入並取代目前進度？',
        body: (
          <>
            <p>
              匯入檔：{formatTime(incoming.savedAt)} 存檔，GP {formatNumber(incoming.state.guildGp)}、金幣{' '}
              {formatNumber(incoming.state.gold)}。
            </p>
            <p>
              目前進度（GP {formatNumber(state.guildGp)}、金幣 {formatNumber(state.gold)}）會保留為備份。
            </p>
          </>
        ),
        confirmLabel: '匯入',
        danger: true,
        onConfirm: () => {
          session.importJson(json).then(
            () => notify('存檔已匯入'),
            (error: unknown) => notify(errorText(error), 'error'),
          );
        },
      });
    } catch (error) {
      notify(errorText(error), 'error');
    } finally {
      input.value = ''; // 允許再次選擇同一檔案
    }
  };

  const exportBackup = async (): Promise<void> => {
    const json = await session.exportStoredJson('backup');
    if (json) downloadJson(json, 'backup');
    else notify('目前沒有備份');
  };

  return (
    <>
      <Panel title="存檔">
        <p className="muted">進度只存在這台裝置的瀏覽器。清除網站資料會一併刪除，建議定期匯出。</p>
        <div className="row">
          <button type="button" className="primary" onClick={() => downloadJson(session.exportJson(), 'save')}>
            匯出存檔
          </button>
          <button type="button" onClick={() => fileInput.current?.click()}>
            匯入存檔
          </button>
          <button type="button" onClick={() => void exportBackup().catch(() => notify('匯出失敗', 'error'))}>
            匯出前一份備份
          </button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => void chooseImport(e)} />
        </div>
        <p className="muted small">匯入、重置或版本轉換前會自動保留一份備份，僅保留最近一次。</p>
      </Panel>

      <Panel title="安裝到裝置">
        <ul className="plain">
          <li>iPhone／iPad：以 Safari 開啟，點「分享」→「加入主畫面」。</li>
          <li>Android：以 Chrome 開啟選單 →「安裝應用程式」。</li>
          <li>電腦：Chrome 或 Edge 網址列右側的安裝圖示。</li>
        </ul>
        <p className="muted small">首次載入需要網路，完成後可離線開啟。</p>
      </Panel>

      <Panel title="規則參數">
        <p className="muted small">已定案為正式規則；暫定可調整；待決尚無正式數值；測試值僅供驗證。</p>
        <dl className="params">
          {Object.entries(content.params).map(([key, p]) => {
            const param = p as Param<unknown>;
            return (
              <div key={key}>
                <dt>
                  {param.label} <span className="muted small">{param.spec}</span>
                </dt>
                <dd>
                  <span className="num">{paramValueText(param.value)}</span> <StatusTag status={param.status} />
                </dd>
              </div>
            );
          })}
        </dl>
      </Panel>

      <Panel title="重置">
        <div className="row between">
          <p className="muted">刪除目前進度並重新開始。</p>
          <button
            type="button"
            className="danger"
            onClick={() =>
              confirm({
                title: '重置所有進度？',
                body: <p>金幣、物品、冒險者、圖鑑與 GP 都會回到開局狀態。目前進度會保留為一份備份，下次匯入或重置時會被取代。</p>,
                confirmLabel: '確認重置',
                danger: true,
                onConfirm: () => {
                  session.reset().then(
                    () => notify('已重新開始'),
                    (error: unknown) => notify(errorText(error), 'error'),
                  );
                },
              })
            }
          >
            重置遊戲
          </button>
        </div>
      </Panel>
    </>
  );
}
