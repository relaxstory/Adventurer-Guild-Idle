import { CombatForm } from '../components/CombatForm';
import { CombatProgress } from '../components/CombatProgress';
import { LootPanel } from '../components/LootPanel';
import { Panel } from '../components/ui';
import { logText, outcomeText, stopReasonText } from '../combatText';
import { useGame } from '../context';
import { formatDuration, formatNumber, formatTime, stacksText } from '../text';
import type { BattleTally, CombatState, ContentPack } from '../../domain/types';

export function CombatPage() {
  const { state, content } = useGame();
  const { combat, combatRecord } = state;
  const hasDungeons = [...content.dungeons.values()].some((d) => d.battle);
  return (
    <>
      {combat ? (
        <RunningCombat combat={combat} />
      ) : (
        <>
          {combatRecord.lastStop && (
            <p className="banner info" data-testid="last-stop">
              {content.dungeons.get(combatRecord.lastStop.dungeonId)?.name ?? '地牢'}：{stopReasonText[combatRecord.lastStop.reason]}（
              {formatTime(combatRecord.lastStop.at)}）
            </p>
          )}
          {hasDungeons ? (
            <CombatForm />
          ) : (
            <Panel title="派遣隊伍">
              <p className="muted">尚無正式地牢資料。</p>
            </Panel>
          )}
        </>
      )}
      <LootPanel />
      {combatRecord.attempts > 0 && <RecordPanel />}
    </>
  );
}

function RunningCombat({ combat }: { combat: CombatState }) {
  const { content, run, confirm } = useGame();
  const { setup, round, phase, stopAfterRound } = combat;
  const names = setup.adventurerIds.map((id) => {
    const stage = phase.kind === 'fighting' ? phase.run.report.crewStages[id] : undefined;
    return `${content.adventurers.get(id)?.name ?? id}${stage ? `（${stage}）` : ''}`;
  });
  return (
    <Panel
      title={content.dungeons.get(setup.dungeonId)?.name ?? '地牢'}
      aside={
        <span className="muted" data-testid="combat-round">
          第 {round} 輪{setup.rounds !== null && `／共 ${setup.rounds} 輪`}
        </span>
      }
    >
      <CombatProgress combat={combat} />
      <dl className="facts">
        <div>
          <dt>人員</dt>
          <dd>{names.join('、')}</dd>
        </div>
        {setup.artifactIds.length > 0 && (
          <div>
            <dt>神器</dt>
            <dd>{setup.artifactIds.map((id) => content.artifacts.get(id)?.name ?? id).join('、')}</dd>
          </div>
        )}
        {phase.kind === 'fighting' && phase.run.consumables.length > 0 && (
          <div>
            <dt>本輪消耗品</dt>
            <dd>
              {phase.run.consumables
                .map((c) => `${content.items.get(c.itemId)?.name ?? c.itemId} 已用 ${c.uses}${c.maxUses === null ? '' : `／${c.maxUses}`}`)
                .join('、')}
            </dd>
          </div>
        )}
      </dl>
      <div className="row end">
        {phase.kind === 'fighting' ? (
          <>
            <button type="button" aria-pressed={stopAfterRound} onClick={() => run({ type: 'combat/stopAfterRound', stop: !stopAfterRound })}>
              {stopAfterRound ? '取消停止，繼續重複' : '本輪完成後停止'}
            </button>
            <button
              type="button"
              className="danger"
              onClick={() =>
                confirm({
                  title: '立即撤退？',
                  body: <p>保留已取得的 EXP 與掉落，但不會得到本輪通關獎勵，薪資與已使用的消耗品也不退還。</p>,
                  confirmLabel: '確認撤退',
                  danger: true,
                  onConfirm: () => run({ type: 'combat/retreat', round }),
                })
              }
            >
              撤退
            </button>
          </>
        ) : (
          <button type="button" className="danger" onClick={() => run({ type: 'combat/stopAfterRound', stop: true })}>
            停止等待
          </button>
        )}
      </div>
    </Panel>
  );
}

const countsText = (content: ContentPack, counts: Record<string, number>): string =>
  stacksText(content, Object.entries(counts).map(([itemId, count]) => ({ itemId, count })));

function TallyFacts({ tally }: { tally: BattleTally }) {
  const { content } = useGame();
  const rows: [string, string][] = [
    ['金幣', `+${formatNumber(tally.gold)}，薪資 −${formatNumber(tally.wages)}`],
    ['EXP', `+${formatNumber(tally.exp)}${tally.expWasted > 0 ? `，經驗池滿捨棄 ${formatNumber(tally.expWasted)}` : ''}`],
  ];
  if (Object.keys(tally.items).length > 0) rows.push(['物品', countsText(content, tally.items)]);
  if (tally.artifactIds.length > 0) rows.push(['神器', tally.artifactIds.map((id) => content.artifacts.get(id)?.name ?? id).join('、')]);
  if (Object.keys(tally.consumables).length > 0) rows.push(['使用消耗品', countsText(content, tally.consumables)]);
  if (Object.keys(tally.discarded).length > 0) rows.push(['空間不足捨棄', countsText(content, tally.discarded)]);
  return (
    <dl className="facts">
      {rows.map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 累積統計，以及最近一輪完整紀錄（F-16）。 */
function RecordPanel() {
  const { state, content } = useGame();
  const { attempts, clears, failures, retreats, total, lastRun } = state.combatRecord;
  return (
    <Panel title="戰鬥紀錄">
      <p data-testid="combat-totals">
        挑戰 {formatNumber(attempts)}・通關 {formatNumber(clears)}・失敗 {formatNumber(failures)}・撤退 {formatNumber(retreats)}
      </p>
      <TallyFacts tally={total} />
      {lastRun && (
        <details>
          <summary>
            <span className="grow">最近一輪：{content.dungeons.get(lastRun.dungeonId)?.name ?? lastRun.dungeonId}</span>
            <span className={lastRun.outcome === 'cleared' ? 'gold' : 'bad'}>{outcomeText[lastRun.outcome]}</span>
            <span className="num">{formatDuration(lastRun.endedAt - lastRun.startedAt)}</span>
          </summary>
          <TallyFacts tally={lastRun.tally} />
          {lastRun.omitted > 0 && <p className="muted small">較早的 {formatNumber(lastRun.omitted)} 筆紀錄已省略。</p>}
          <ol className="battle-log small">
            {lastRun.log.map((entry, i) => (
              <li key={i}>
                <span className="num muted">{(entry.at / 1000).toFixed(1)}s</span> {logText(content, entry)}
              </li>
            ))}
          </ol>
        </details>
      )}
    </Panel>
  );
}
