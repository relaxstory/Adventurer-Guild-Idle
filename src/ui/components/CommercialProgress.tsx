import type { CommercialAction } from '../../domain/types';
import { itemCount } from '../../domain/warehouse';
import { useGame } from '../context';
import { formatDuration, stacksText } from '../text';
import { useNow } from '../useNow';

/** 進度條或等待原因；總覽與商業頁共用。 */
export function CommercialProgress({ action }: { action: CommercialAction }) {
  const { content, state } = useGame();
  const now = useNow();
  const def = content.commercialActions.get(action.actionId);
  const name = def?.name ?? `未知行動（${action.actionId}）`;
  const { phase } = action;

  if (phase.kind === 'producing') {
    const total = phase.endsAt - phase.startedAt;
    const remaining = Math.min(total, Math.max(0, phase.endsAt - now));
    const ratio = 1 - remaining / total;
    return (
      <div className="meter">
        <div className="meter-text">
          <span>{name}</span>
          <span className="num">剩餘 {formatDuration(remaining)}</span>
        </div>
        <div className="meter-track" role="progressbar" aria-label={name} aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="meter-fill" style={{ width: `${ratio * 100}%` }} />
        </div>
      </div>
    );
  }

  let reason: string;
  if (phase.kind === 'waiting-space') {
    reason = `倉庫沒有空格，待入庫：${stacksText(content, phase.outputs)}`;
  } else if (phase.reason === 'materials' && def) {
    const missing = def.inputs
      .map((s) => ({ itemId: s.itemId, count: s.count - itemCount(state, s.itemId) }))
      .filter((s) => s.count > 0);
    reason = `材料不足，尚缺：${stacksText(content, missing)}`;
  } else {
    reason = '行動資料無法使用';
  }
  return (
    <div className="meter">
      <div className="meter-text">
        <span>{name}</span>
        <span className="gold">暫停</span>
      </div>
      <p className="small">{reason}</p>
    </div>
  );
}
