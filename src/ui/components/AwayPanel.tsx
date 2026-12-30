import type { AwaySummary } from '../../app/session';
import { useGame } from '../context';
import { formatDuration, formatNumber } from '../text';
import { Panel } from './ui';

/** 收益已自動入帳，此處僅供檢視；完整分項報告於 M5 製作。 */
export function AwayPanel({ summary }: { summary: AwaySummary }) {
  const { content, session } = useGame();
  return (
    <Panel
      title="離線結算"
      aside={
        <button type="button" onClick={() => session.dismissAway()}>
          關閉
        </button>
      }
    >
      <p>
        經過 {formatDuration(summary.to - summary.from)}，經驗 +{formatNumber(summary.expGained)}
        {summary.expWasted > 0 && `（經驗池已滿，捨棄 ${formatNumber(summary.expWasted)}）`}。收益已入帳。
      </p>
      <ul className="plain">
        {summary.battles > 0 && (
          <li>
            戰鬥 {formatNumber(summary.battles)} 輪，通關 {formatNumber(summary.clears)}；金幣 +{formatNumber(summary.battleGold)}，薪資 −
            {formatNumber(summary.wages)}
          </li>
        )}
        {Object.entries(summary.cycles).map(([id, count]) => (
          <li key={id}>
            {content.commercialActions.get(id)?.name ?? id}：完成 {formatNumber(count)} 次
          </li>
        ))}
        {Object.entries(summary.itemChanges).map(([id, change]) => (
          <li key={id}>
            {content.items.get(id)?.name ?? id} {change > 0 ? '+' : '−'}
            {formatNumber(Math.abs(change))}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
