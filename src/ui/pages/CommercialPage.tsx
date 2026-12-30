import { useState } from 'react';
import { commercialBonus, commercialSlotCount, crewStatTotal, cycleDuration, stopOutcome } from '../../domain/commercial';
import { meetsCondition } from '../../domain/guild';
import type { CommercialAction, CommercialActionDef, CommercialCrew } from '../../domain/types';
import { hasItems } from '../../domain/warehouse';
import { CommercialProgress } from '../components/CommercialProgress';
import { CrewPicker } from '../components/CrewPicker';
import { useAvailableCrew } from '../useAvailableCrew';
import { Panel } from '../components/ui';
import { useGame } from '../context';
import { attributeText, commercialTypeText, conditionText, formatDuration, formatNumber, stacksText } from '../text';

export function CommercialPage() {
  const { state, content } = useGame();
  const { config } = content;
  const open = commercialSlotCount(state, config);
  const slots = Array.from({ length: Math.max(...config.commercialSlotCounts) }, (_, i) => i);

  if (content.commercialActions.size === 0) {
    return (
      <Panel title="商業行動">
        <p className="muted">尚無正式商業行動資料。</p>
      </Panel>
    );
  }
  return slots.map((slot) => {
    const action = state.commercial.find((a) => a.slot === slot);
    if (action) return <RunningSlot key={slot} action={action} />;
    if (slot < open) return <EmptySlot key={slot} slot={slot} />;
    return (
      <Panel key={slot} title={`欄位 ${slot + 1}`}>
        <p className="muted">完成公會擴建後開放。</p>
      </Panel>
    );
  });
}

function RunningSlot({ action }: { action: CommercialAction }) {
  const { state, content, run, confirm } = useGame();
  const [editing, setEditing] = useState(false);
  const def = content.commercialActions.get(action.actionId);
  const { phase, pending } = action;
  const adventurerNames = (ids: string[]) => ids.map((id) => content.adventurers.get(id)?.name ?? id).join('、');
  const artifactNames = (ids: string[]) => ids.map((id) => content.artifacts.get(id)?.name ?? id).join('、') || '無';
  const crew = action.adventurerIds.map((id) => {
    const name = content.adventurers.get(id)?.name ?? id;
    const current = state.adventurers[id]?.stage;
    const used = phase.kind === 'producing' ? phase.crewStages[id] : undefined;
    return used && used !== current ? `${name}（${current}，下一週期生效）` : `${name}（${current}）`;
  });
  const outcome = stopOutcome(state, content.config, action);
  const lostText = stacksText(content, outcome.lost);

  return (
    <Panel title={`欄位 ${action.slot + 1}`} aside={def && <span className="muted">{commercialTypeText[def.type]}</span>}>
      <CommercialProgress action={action} />
      <dl className="facts">
        <div>
          <dt>人員</dt>
          <dd>{crew.join('、')}</dd>
        </div>
        {action.artifactIds.length > 0 && (
          <div>
            <dt>神器</dt>
            <dd>{artifactNames(action.artifactIds)}</dd>
          </div>
        )}
        {pending && (
          <div className="gold">
            <dt>下一週期</dt>
            <dd>
              {adventurerNames(pending.adventurerIds)}；神器 {artifactNames(pending.artifactIds)}
            </dd>
          </div>
        )}
        {def && (
          <>
            <div>
              <dt>每週期消耗</dt>
              <dd>{stacksText(content, def.inputs)}</dd>
            </div>
            <div>
              <dt>每週期產出</dt>
              <dd>
                {stacksText(content, def.outputs)}，EXP {formatNumber(def.exp)}
              </dd>
            </div>
          </>
        )}
        {phase.kind === 'producing' && (
          <div>
            <dt>本週期</dt>
            <dd>
              {formatDuration(phase.endsAt - phase.startedAt)}
              {def && `（${attributeText[def.primaryStat]}合計 ${phase.statTotal}）`}
            </dd>
          </div>
        )}
      </dl>
      {phase.kind === 'waiting-space' && <p className="muted small">騰出倉庫空格後會自動入庫並繼續，也可以停止並捨棄這批產出。</p>}
      {editing && def && (
        <ReconfigureForm action={action} def={def} onClose={() => setEditing(false)} />
      )}
      <div className="row end">
        {def && !editing && (
          <button type="button" onClick={() => setEditing(true)}>
            調整配置
          </button>
        )}
        <button
          type="button"
          className="danger"
          onClick={() =>
            confirm({
              title: `停止${def?.name ?? '行動'}？`,
              body:
                phase.kind === 'waiting-space' ? (
                  <>
                    <p>將捨棄待入庫的產出：{lostText}。</p>
                    <p>這批不會給予經驗，已消耗的材料也不退還。若想保留，請取消並先整理倉庫。</p>
                  </>
                ) : (
                  <>
                    <p>本週期進度會清除，已完成的收益不受影響。</p>
                    {outcome.returned.length > 0 && <p>退還材料：{stacksText(content, outcome.returned)}。</p>}
                    {outcome.lost.length > 0 && <p>倉庫放不下，將捨棄：{lostText}。若想保留，請取消並先整理倉庫。</p>}
                  </>
                ),
              confirmLabel: outcome.lost.length > 0 ? '捨棄並停止' : '停止行動',
              danger: true,
              onConfirm: () => run({ type: 'commercial/stop', slot: action.slot, acceptedLoss: outcome.lost }, '已停止行動'),
            })
          }
        >
          停止
        </button>
      </div>
    </Panel>
  );
}

function ReconfigureForm({ action, def, onClose }: { action: CommercialAction; def: CommercialActionDef; onClose: () => void }) {
  const { run } = useGame();
  const [choice, setChoice] = useState<CommercialCrew>(action.pending ?? action);
  const crew = useAvailableCrew(choice, action.slot);
  return (
    <>
      <CrewPicker def={def} slot={action.slot} crew={crew} onChange={setChoice} />
      <div className="row between">
        <p className="muted small">不影響目前週期，下一週期起生效。選定的人員與神器會先保留給此行動。</p>
        <div className="row">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={crew.adventurerIds.length === 0}
            onClick={() => {
              run({ type: 'commercial/reconfigure', slot: action.slot, ...crew }, '已設定下一週期配置');
              onClose();
            }}
          >
            套用
          </button>
        </div>
      </div>
    </>
  );
}

function EmptySlot({ slot }: { slot: number }) {
  const { state, content, run } = useGame();
  const { config } = content;
  const [actionId, setActionId] = useState('');
  const [choice, setChoice] = useState<CommercialCrew>({ adventurerIds: [], artifactIds: [] });
  const crew = useAvailableCrew(choice, slot);

  const defs = [...content.commercialActions.values()];
  const types = [...new Set(defs.map((d) => d.type))];
  const def = content.commercialActions.get(actionId);

  const blockedReason = (id: string): string | null => {
    const candidate = content.commercialActions.get(id);
    if (!candidate) return null;
    if (state.commercial.some((a) => a.actionId === id)) return '進行中';
    if (candidate.unlockCondition && !meetsCondition(state, candidate.unlockCondition)) {
      return `需${conditionText(content, candidate.unlockCondition)}`;
    }
    return null;
  };
  const statTotal = def ? crewStatTotal(state, content, def, crew.adventurerIds) : null;
  const duration = def && statTotal !== null ? cycleDuration(def, statTotal, config, commercialBonus(content, crew.artifactIds, 'speed')) : null;
  const ready = def !== undefined && blockedReason(actionId) === null && crew.adventurerIds.length > 0 && duration !== null;

  return (
    <Panel title={`欄位 ${slot + 1}`} aside={<span className="muted">閒置</span>}>
      <label>
        行動
        <select value={actionId} onChange={(e) => setActionId(e.target.value)}>
          <option value="">選擇行動</option>
          {types.map((type) => (
            <optgroup key={type} label={commercialTypeText[type]}>
              {defs
                .filter((d) => d.type === type)
                .map((d) => {
                  const blocked = blockedReason(d.id);
                  return (
                    <option key={d.id} value={d.id} disabled={blocked !== null}>
                      {d.name}
                      {blocked && `（${blocked}）`}
                    </option>
                  );
                })}
            </optgroup>
          ))}
        </select>
      </label>
      {def && (
        <>
          <p>
            消耗 {stacksText(content, def.inputs)}；產出 {stacksText(content, def.outputs)}，EXP {formatNumber(def.exp)}
          </p>
          <CrewPicker def={def} slot={slot} crew={crew} onChange={setChoice} />
          <div className="row between">
            <p className="muted">
              {crew.adventurerIds.length === 0
                ? '請選擇人員'
                : duration === null
                  ? '角色能力尚未設計，無法開始'
                  : `週期 ${formatDuration(duration)}（基礎 ${formatDuration(def.baseDurationMs)}）${hasItems(state, def.inputs) ? '' : '。材料不足，派遣後會等待材料'}`}
            </p>
            <button
              type="button"
              className="primary"
              disabled={!ready}
              onClick={() => run({ type: 'commercial/start', slot, actionId, ...crew }, `已派遣：${def.name}`)}
            >
              開始
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}
