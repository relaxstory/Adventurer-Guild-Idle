import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { CollectionCategory } from '../../domain/collection';
import type { ParamStatus } from '../../domain/params';
import { formatNumber, paramStatusText } from '../text';

export function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function Meter({ label, value, max }: { label: string; value: number; max: number | null }) {
  const ratio = max === null || max === 0 ? 0 : Math.min(1, value / max);
  return (
    <div className="meter">
      <div className="meter-text">
        <span>{label}</span>
        <span className="num">
          {formatNumber(value)}
          {max !== null && ` / ${formatNumber(max)}`}
        </span>
      </div>
      {max !== null && (
        <div className="meter-track" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
          <div className="meter-fill" style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
    </div>
  );
}

export const StatusTag = ({ status }: { status: ParamStatus }) => (
  <span className={`tag tag-${status}`}>{paramStatusText[status]}</span>
);

const glyphPaths: Record<CollectionCategory, string> = {
  item: 'M12 3 20 7.5v9L12 21l-8-4.5v-9zM4.5 7.7 12 12l7.5-4.3M12 12v9',
  adventurer: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z',
  artifact: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
  dungeon: 'M4 21V10a8 8 0 0 1 16 0v11zM9 21v-8M12 21v-9M15 21v-8',
};

/** 暫用圖像；未收集時以實心剪影呈現（§7.3）。 */
export const Glyph = ({ category, silhouette = false }: { category: CollectionCategory; silhouette?: boolean }) => (
  <svg className={silhouette ? 'glyph silhouette' : 'glyph'} viewBox="0 0 24 24" aria-hidden="true">
    <path d={glyphPaths[category]} />
  </svg>
);

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

/** 取消、Esc 與關閉都不會產生任何變更。 */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="confirm-title">
      <h2 id="confirm-title">{request.title}</h2>
      <div className="dialog-body">{request.body}</div>
      <div className="row end">
        <button type="button" onClick={() => ref.current?.close()}>
          取消
        </button>
        <button
          type="button"
          className={request.danger ? 'danger' : 'primary'}
          onClick={() => {
            request.onConfirm();
            ref.current?.close();
          }}
        >
          {request.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
