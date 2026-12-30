import type { BattleRun, CombatState, Fighter } from '../../domain/types';
import { missingSupplies, prepareParty } from '../../domain/combat';
import { effectText } from '../combatText';
import { useGame } from '../context';
import { formatDuration, formatNumber } from '../text';
import { useNow } from '../useNow';
import { Meter } from './ui';

/** 目前魔物、雙方生命、攻擊進度與剩餘時間；總覽與戰鬥頁共用。 */
export function CombatProgress({ combat }: { combat: CombatState }) {
  const { state, content } = useGame();
  const { phase, setup } = combat;
  if (phase.kind === 'fighting') return <Fighting run={phase.run} />;
  const party = prepareParty(state, content, setup);
  return (
    <p>
      <span className="gold">等待中：</span>
      {phase.reason === 'gold'
        ? `金幣不足以支付下一輪薪資${party ? `，需 ${formatNumber(party.wage)}` : ''}`
        : `消耗品不足：${missingSupplies(state, setup)
            .map((id) => content.items.get(id)?.name ?? id)
            .join('、')}`}
      。補足後自動開始下一輪。
    </p>
  );
}

function Fighting({ run }: { run: BattleRun }) {
  const { content } = useGame();
  const elapsed = useNow() - run.startedAt;
  const monsterIds = content.dungeons.get(run.report.dungeonId)?.battle?.monsterIds ?? [];
  const monsterName = content.monsters.get(monsterIds[run.monsterIndex] ?? '')?.name ?? '魔物';
  const remaining = Math.min(run.timeLimitMs, Math.max(0, run.timeLimitMs - elapsed));
  const effects = run.effects.filter((e) => e.until === null || e.until > elapsed);
  return (
    <>
      <p className="muted small">
        第 {run.monsterIndex + 1}／{monsterIds.length} 隻魔物，剩餘時間 <span className="num">{formatDuration(remaining)}</span>
      </p>
      <div className="versus">
        <FighterView name="隊伍" fighter={run.party} elapsed={elapsed} />
        <FighterView name={monsterName} fighter={run.monster} elapsed={elapsed} />
      </div>
      {effects.length > 0 && (
        <ul className="plain small">
          {effects.map((e, i) => (
            <li key={`${e.key}-${i}`}>
              {e.side === 'party' ? '隊伍' : '魔物'}效果：{effectText(content, e.effect)}
              {e.until !== null && `，剩 ${formatDuration(e.until - elapsed)}`}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FighterView({ name, fighter, elapsed }: { name: string; fighter: Fighter; elapsed: number }) {
  const { attackIntervalMs, maxHp } = fighter.stats;
  const ratio = Math.min(1, Math.max(0, 1 - (fighter.attackAt - elapsed) / attackIntervalMs));
  return (
    <div>
      <Meter label={`${name}生命`} value={fighter.hp} max={Math.round(maxHp)} />
      <div className="meter-track thin" role="progressbar" aria-label={`${name}攻擊進度`} aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="meter-fill alt" style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}
