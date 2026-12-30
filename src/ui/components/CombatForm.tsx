import { useState } from 'react';
import { resolveMonster } from '../../domain/battleStats';
import { combatPartyLimit, consumableSlotLimit, prepareParty, previewStats } from '../../domain/combat';
import { occupiedArtifacts } from '../../domain/commercial';
import { meetsCondition } from '../../domain/guild';
import type { BattleStats, CombatSetup, ConsumableSetting, ContentPack } from '../../domain/types';
import { itemCount } from '../../domain/warehouse';
import { artifactText, combatStatText, consumableText, skillText } from '../combatText';
import { useGame } from '../context';
import { conditionText, formatDuration, formatNumber, stacksText } from '../text';
import { Panel } from './ui';

const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const newSetup: CombatSetup = {
  dungeonId: '',
  adventurerIds: [],
  artifactIds: [],
  consumables: [],
  rounds: null,
  onGoldShort: 'stop',
  onSupplyShort: 'continue',
};

const defaultSetting = (content: ContentPack, itemId: string): ConsumableSetting => {
  const trigger = content.items.get(itemId)?.consumable?.trigger;
  return { itemId, thresholdPercent: trigger?.type === 'hpBelow' ? trigger.defaultPercent : null, maxUses: null };
};

/** 派遣設定；沿用上次設定，換地牢時不必重選（F-5）。 */
export function CombatForm() {
  const { state, content, run } = useGame();
  const { config } = content;
  const [draft, setDraft] = useState<CombatSetup>(state.combatSetup ?? newSetup);
  const change = (patch: Partial<CombatSetup>) => setDraft({ ...draft, ...patch });

  const partyLimit = combatPartyLimit(state, config);
  const slotLimit = consumableSlotLimit(state, config);
  const idle = Object.entries(state.adventurers)
    .filter(([, a]) => a.assignment.kind === 'idle')
    .map(([id]) => id);
  const taken = state.commercial.flatMap(occupiedArtifacts);
  const artifacts = state.artifacts.filter((id) => content.artifacts.get(id)?.kind === 'combat' && !taken.includes(id));
  // 上次設定的人員或神器可能已被其他活動占用。
  const setup: CombatSetup = {
    ...draft,
    adventurerIds: draft.adventurerIds.filter((id) => idle.includes(id)),
    artifactIds: draft.artifactIds.filter((id) => artifacts.includes(id)),
    consumables: draft.consumables.filter((c) => content.items.get(c.itemId)?.consumable),
  };

  const dungeons = [...content.dungeons.values()].filter((d) => d.battle);
  const locked = (condition: Parameters<typeof meetsCondition>[1]) => condition !== null && !meetsCondition(state, condition);
  const dungeon = content.dungeons.get(setup.dungeonId);
  const battle = dungeon?.battle ?? null;
  const party = prepareParty(state, content, setup);
  const problem = !battle
    ? '請選擇地牢'
    : locked(battle.unlockCondition)
      ? '尚未達成解鎖條件'
      : setup.adventurerIds.length === 0
        ? '請選擇人員'
        : !party
          ? '有角色的戰鬥資料尚未設計，無法派遣'
          : null;

  const consumableItems = [...content.items.values()].filter((i) => i.consumable);
  const setConsumable = (index: number, value: ConsumableSetting | null) => {
    const list = [...setup.consumables];
    if (value) list[index] = value;
    else list.splice(index, 1);
    change({ consumables: list });
  };
  const slotCount = Math.min(slotLimit, setup.consumables.length + 1);

  return (
    <Panel title="派遣隊伍">
      <label>
        地牢
        <select value={setup.dungeonId} onChange={(e) => change({ dungeonId: e.target.value })}>
          <option value="">選擇地牢</option>
          {dungeons.map((d) => (
            <option key={d.id} value={d.id} disabled={locked(d.battle!.unlockCondition)}>
              {d.name}
              {locked(d.battle!.unlockCondition) && `（需${conditionText(content, d.battle!.unlockCondition!)}）`}
            </option>
          ))}
        </select>
      </label>
      {battle && <DungeonInfo dungeonId={setup.dungeonId} />}

      <fieldset>
        <legend>
          人員 {setup.adventurerIds.length}/{partyLimit}
        </legend>
        {idle.length === 0 && <p className="muted">沒有待命中的冒險者。</p>}
        <div className="chips">
          {idle.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={setup.adventurerIds.includes(id)}
              disabled={!setup.adventurerIds.includes(id) && setup.adventurerIds.length >= partyLimit}
              onClick={() => change({ adventurerIds: toggle(setup.adventurerIds, id) })}
            >
              {content.adventurers.get(id)?.name ?? id} {state.adventurers[id]?.stage}
            </button>
          ))}
        </div>
      </fieldset>

      {artifacts.length > 0 && (
        <fieldset>
          <legend>
            戰鬥神器 {setup.artifactIds.length}/{config.artifactSlotsPerAction}
          </legend>
          <div className="chips">
            {artifacts.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={setup.artifactIds.includes(id)}
                disabled={!setup.artifactIds.includes(id) && setup.artifactIds.length >= config.artifactSlotsPerAction}
                onClick={() => change({ artifactIds: toggle(setup.artifactIds, id) })}
              >
                {content.artifacts.get(id)?.name ?? id}
              </button>
            ))}
          </div>
          {setup.artifactIds.map((id) => (
            <p key={id} className="muted small">
              {artifactText(content, id)}
            </p>
          ))}
        </fieldset>
      )}

      {consumableItems.length > 0 && (
        <fieldset>
          <legend>
            消耗品 {setup.consumables.length}/{slotLimit}（依順序判斷，直接使用倉庫庫存）
          </legend>
          {Array.from({ length: slotCount }, (_, i) => {
            const setting = setup.consumables[i];
            const def = content.items.get(setting?.itemId ?? '')?.consumable;
            return (
              <div key={i} className="supply">
                <div className="row">
                  <label>
                    消耗品 {i + 1}
                    <select value={setting?.itemId ?? ''} onChange={(e) => setConsumable(i, e.target.value ? defaultSetting(content, e.target.value) : null)}>
                      <option value="">不使用</option>
                      {consumableItems.map((item) => (
                        <option key={item.id} value={item.id} disabled={setup.consumables.some((c, j) => j !== i && c.itemId === item.id)}>
                          {item.name}（{formatNumber(itemCount(state, item.id))}）
                        </option>
                      ))}
                    </select>
                  </label>
                  {setting && def?.trigger.type === 'hpBelow' && (
                    <label>
                      生命門檻（{def.trigger.minPercent}～{def.trigger.maxPercent}%）
                      <input
                        type="number"
                        min={def.trigger.minPercent}
                        max={def.trigger.maxPercent}
                        value={setting.thresholdPercent ?? ''}
                        onChange={(e) => setConsumable(i, { ...setting, thresholdPercent: e.target.value === '' ? null : Number(e.target.value) })}
                      />
                    </label>
                  )}
                  {setting && (
                    <label>
                      每輪上限（空白不限）
                      <input
                        type="number"
                        min={1}
                        value={setting.maxUses ?? ''}
                        onChange={(e) => setConsumable(i, { ...setting, maxUses: e.target.value === '' ? null : Number(e.target.value) })}
                      />
                    </label>
                  )}
                </div>
                {def && <p className="muted small">{consumableText(content, def)}</p>}
              </div>
            );
          })}
        </fieldset>
      )}

      <div className="row">
        <label>
          通關輪數（空白為無限重複）
          <input type="number" min={1} value={setup.rounds ?? ''} onChange={(e) => change({ rounds: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label>
          薪資不足時
          <select value={setup.onGoldShort} onChange={(e) => change({ onGoldShort: e.target.value as CombatSetup['onGoldShort'] })}>
            <option value="stop">停止</option>
            <option value="wait">等待金幣</option>
          </select>
        </label>
        {setup.consumables.length > 0 && (
          <label>
            消耗品用完時
            <select value={setup.onSupplyShort} onChange={(e) => change({ onSupplyShort: e.target.value as CombatSetup['onSupplyShort'] })}>
              <option value="continue">繼續戰鬥</option>
              <option value="stop">本輪後停止</option>
              <option value="wait">本輪後等待補足</option>
            </select>
          </label>
        )}
      </div>

      {party && setup.adventurerIds.length > 0 && (
        <details>
          <summary>隊伍數值</summary>
          <StatTable rows={[['隊伍', previewStats(party, config)]]} />
          <p className="muted small">已計入職業、常駐技能與神器；不含觸發型與對敵方的效果。</p>
          {setup.adventurerIds.flatMap((id) => {
            const def = content.adventurers.get(id);
            const stage = state.adventurers[id]!.stage;
            return (def?.stages?.[stage].combatSkills ?? []).map((s) => (
              <p key={`${id}-${s.id}`} className="muted small">
                {def!.name}・{skillText(content, s)}
              </p>
            ));
          })}
        </details>
      )}
      <div className="row between">
        <p className="muted" data-testid="combat-ready">
          {problem ?? `每輪薪資 ${formatNumber(party!.wage)} 金幣，失敗或撤退不退還`}
        </p>
        <button type="button" className="primary" disabled={problem !== null} onClick={() => run({ type: 'combat/start', setup }, `已派遣：${dungeon?.name ?? ''}`)}>
          派遣
        </button>
      </div>
    </Panel>
  );
}

const statRows = (s: BattleStats): [string, string][] => [
  ['生命', formatNumber(Math.round(s.maxHp))],
  [combatStatText.physicalDamage, formatNumber(Math.round(s.physicalDamage))],
  [combatStatText.magicDamage, formatNumber(Math.round(s.magicDamage))],
  [combatStatText.physicalDefense, formatNumber(Math.round(s.physicalDefense))],
  [combatStatText.magicDefense, formatNumber(Math.round(s.magicDefense))],
  [combatStatText.critRate, `${Math.round(s.critRate * 10) / 10}%`],
  ['攻擊間隔', `${(s.attackIntervalMs / 1000).toFixed(2)} 秒`],
  [combatStatText.regeneration, formatNumber(Math.round(s.regeneration))],
];

function StatTable({ rows }: { rows: [string, BattleStats][] }) {
  const columns = rows.map(([, stats]) => statRows(stats));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">能力</th>
            {rows.map(([name], i) => (
              <th key={i} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(columns[0] ?? []).map(([label], r) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {columns.map((c, i) => (
                <td key={i} className="num">
                  {c[r]![1]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 派遣前公開魔物順序、數值、時限與固定獎勵（F-15）。 */
function DungeonInfo({ dungeonId }: { dungeonId: string }) {
  const { state, content } = useGame();
  const dungeon = content.dungeons.get(dungeonId);
  const battle = dungeon?.battle;
  if (!battle) return null;
  const monsters = battle.monsterIds.flatMap((id) => {
    const profile = resolveMonster(content, id);
    return profile ? [{ name: content.monsters.get(id)!.name, profile }] : [];
  });
  const rewardText = (r: { gold: number; exp: number; items: readonly { itemId: string; count: number }[] }) =>
    [r.gold > 0 && `金幣 ${formatNumber(r.gold)}`, r.exp > 0 && `EXP ${formatNumber(r.exp)}`, r.items.length > 0 && stacksText(content, r.items)].filter(Boolean);
  const first = [...rewardText(battle.firstClearReward), ...battle.firstClearReward.artifactIds.map((id) => content.artifacts.get(id)?.name ?? id)];
  const cleared = state.dungeonClears[dungeonId] ?? 0;
  return (
    <div className="supply">
      <p>{dungeon.description}</p>
      <dl className="facts">
        <div>
          <dt>時間上限</dt>
          <dd>{formatDuration(battle.timeLimitMs)}</dd>
        </div>
        <div>
          <dt>魔物順序</dt>
          <dd>{monsters.map((m) => m.name).join(' → ')}</dd>
        </div>
        <div>
          <dt>通關獎勵</dt>
          <dd>{rewardText(battle.clearReward).join('、') || '無'}</dd>
        </div>
        {first.length > 0 && (
          <div>
            <dt>首次獎勵</dt>
            <dd>
              {first.join('、')}
              {cleared > 0 && '（已領取）'}
            </dd>
          </div>
        )}
        <div>
          <dt>已通關</dt>
          <dd>{formatNumber(cleared)} 次</dd>
        </div>
      </dl>
      <details>
        <summary>魔物數值</summary>
        <StatTable
          rows={monsters.map(({ name, profile: p }) => [
            name,
            { ...p, maxHp: p.hp, critRate: p.critRatePercent, critDamage: content.config.combatCritDamagePercent, immune: [] },
          ])}
        />
        {monsters.flatMap(({ name, profile }, i) =>
          profile.skills.map((s) => (
            <p key={`${i}-${s.id}`} className="muted small">
              {name}・{skillText(content, s)}
            </p>
          )),
        )}
      </details>
    </div>
  );
}
