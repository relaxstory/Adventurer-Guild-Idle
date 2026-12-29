import { useState } from 'react';
import { commercialCrewLimit, commercialSlotCount, crewStatTotal, cycleDuration } from '../../domain/commercial';
import { meetsCondition } from '../../domain/guild';
import type { CommercialAction, CommercialType } from '../../domain/types';
import { hasItems } from '../../domain/warehouse';
import { CommercialProgress } from '../components/CommercialProgress';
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
  const def = content.commercialActions.get(action.actionId);
  const { phase } = action;
  const crew = action.adventurerIds.map((id) => {
    const name = content.adventurers.get(id)?.name ?? id;
    const current = state.adventurers[id]?.stage;
    const used = phase.kind === 'producing' ? phase.crewStages[id] : undefined;
    return used && used !== current ? `${name}（${current}，下一週期生效）` : `${name}（${current}）`;
  });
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
            <dd>{action.artifactIds.map((id) => content.artifacts.get(id)?.name ?? id).join('、')}</dd>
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
      <div className="row end">
        <button
          type="button"
          className="danger"
          disabled={phase.kind === 'waiting-space'}
          onClick={() =>
            confirm({
              title: `停止${def?.name ?? '行動'}？`,
              body: (
                <p>
                  {phase.kind === 'producing' && phase.reserved.length > 0
                    ? `本週期進度會清除，並退還材料：${stacksText(content, phase.reserved)}。`
                    : '本週期進度會清除。'}
                  已完成的收益不受影響。
                </p>
              ),
              confirmLabel: '停止行動',
              danger: true,
              onConfirm: () => run({ type: 'commercial/stop', slot: action.slot }, '已停止行動'),
            })
          }
        >
          停止
        </button>
      </div>
      {phase.kind === 'waiting-space' && <p className="muted small">騰出倉庫空格後會自動入庫並繼續；入庫前無法停止。</p>}
    </Panel>
  );
}

const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

function EmptySlot({ slot }: { slot: number }) {
  const { state, content, run } = useGame();
  const { config } = content;
  const [actionId, setActionId] = useState('');
  const [crewChoice, setCrew] = useState<string[]>([]);
  const [artifactChoice, setArtifacts] = useState<string[]>([]);

  const defs = [...content.commercialActions.values()];
  const types = [...new Set(defs.map((d) => d.type))];
  const def = content.commercialActions.get(actionId);
  const crewLimit = commercialCrewLimit(state, config);
  const usedArtifacts = new Set(state.commercial.flatMap((a) => a.artifactIds));
  const idle = Object.entries(state.adventurers).filter(([, a]) => a.assignment.kind === 'idle');
  const freeArtifacts = state.artifacts.filter((id) => !usedArtifacts.has(id));
  // 其他欄位可能已用走先前勾選的人員或神器。
  const crew = crewChoice.filter((id) => idle.some(([idleId]) => idleId === id));
  const artifacts = artifactChoice.filter((id) => freeArtifacts.includes(id));

  const blockedReason = (id: string): string | null => {
    const candidate = content.commercialActions.get(id);
    if (!candidate) return null;
    if (state.commercial.some((a) => a.actionId === id)) return '進行中';
    if (candidate.unlockCondition && !meetsCondition(state, config, candidate.unlockCondition)) {
      return `需${conditionText(content, candidate.unlockCondition)}`;
    }
    return null;
  };
  const statTotal = def ? crewStatTotal(state, content, def, crew) : null;
  const duration = def && statTotal !== null ? cycleDuration(def, statTotal, config) : null;
  const ready = def !== undefined && blockedReason(actionId) === null && crew.length > 0 && duration !== null;

  return (
    <Panel title={`欄位 ${slot + 1}`} aside={<span className="muted">閒置</span>}>
      <label>
        行動
        <select value={actionId} onChange={(e) => setActionId(e.target.value)}>
          <option value="">選擇行動</option>
          {types.map((type: CommercialType) => (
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
          <fieldset>
            <legend>
              人員 {crew.length}/{crewLimit}（{attributeText[def.primaryStat]}）
            </legend>
            {idle.length === 0 && <p className="muted">沒有待命中的冒險者。</p>}
            <div className="chips">
              {idle.map(([id, a]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={crew.includes(id)}
                  disabled={!crew.includes(id) && crew.length >= crewLimit}
                  onClick={() => setCrew(toggle(crew, id))}
                >
                  {content.adventurers.get(id)?.name ?? id}{' '}
                  {content.adventurers.get(id)?.stages?.[a.stage].attributes[def.primaryStat] ?? '—'}
                </button>
              ))}
            </div>
          </fieldset>
          {freeArtifacts.length > 0 && (
            <fieldset>
              <legend>
                神器 {artifacts.length}/{config.artifactSlotsPerAction}（效果尚未定案，目前無作用）
              </legend>
              <div className="chips">
                {freeArtifacts.map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={artifacts.includes(id)}
                    disabled={!artifacts.includes(id) && artifacts.length >= config.artifactSlotsPerAction}
                    onClick={() => setArtifacts(toggle(artifacts, id))}
                  >
                    {content.artifacts.get(id)?.name ?? id}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <div className="row between">
            <p className="muted">
              {crew.length === 0
                ? '請選擇人員'
                : duration === null
                  ? '能力或速度參數尚未定案，無法開始'
                  : `週期 ${formatDuration(duration)}（基礎 ${formatDuration(def.baseDurationMs)}）${hasItems(state, def.inputs) ? '' : '。材料不足，派遣後會等待材料'}`}
            </p>
            <button
              type="button"
              className="primary"
              disabled={!ready}
              onClick={() => run({ type: 'commercial/start', slot, actionId, adventurerIds: crew, artifactIds: artifacts }, `已派遣：${def.name}`)}
            >
              開始
            </button>
          </div>
        </>
      )}
    </Panel>
  );
}
