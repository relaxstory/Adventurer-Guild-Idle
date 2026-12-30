import { guildLevel } from '../../domain/guild';
import type { GuildUpgradeDef, GuildUpgradeTrack } from '../../domain/types';
import { upgradeEffects } from '../../domain/upgrades';
import { hasItems } from '../../domain/warehouse';
import { WarehouseExpansion } from '../components/WarehouseExpansion';
import { Panel } from '../components/ui';
import { useGame } from '../context';
import { formatNumber, stacksText } from '../text';

const units: Record<GuildUpgradeTrack, string> = {
  combatParty: ' 人',
  combatConsumables: ' 種',
  commercialSlots: ' 欄',
  commercialCrew: ' 人',
  tavernOffers: ' 格',
  tavernDiscount: '%',
  expPool: ' EXP',
  shopStation: ' 人',
};
/** 戰鬥系統開放前購買不會有作用，需事先告知。 */
const combatOnly: readonly GuildUpgradeTrack[] = ['combatParty', 'combatConsumables'];

export function UpgradesPage() {
  const { state, content } = useGame();
  return (
    <>
      <Panel title="公會擴建" aside={<span className="muted">公會 Lv.{guildLevel(state.guildGp, content.config)}</span>}>
        <p className="muted small">達到公會等級取得資格，支付後立即完成，不消耗 GP。</p>
        <ul className="cards" data-testid="upgrades">
          {[...content.guildUpgrades.values()].map((def) => (
            <UpgradeRow key={def.id} def={def} />
          ))}
        </ul>
      </Panel>
      <Panel title="倉庫">
        <WarehouseExpansion />
      </Panel>
    </>
  );
}

function UpgradeRow({ def }: { def: GuildUpgradeDef }) {
  const { state, content, run, confirm } = useGame();
  const done = state.upgrades[def.id];
  const effects = upgradeEffects(content.config, def.id);
  const show = (tier: number) => `${formatNumber(effects[Math.min(tier, effects.length - 1)] ?? 0)}${units[def.id]}`;
  const step = def.steps[done];
  if (!step) {
    return (
      <li className="upgrade">
        <span className="grow">
          {def.name}
          <span className="muted small block">{show(done)}</span>
        </span>
        <span className="muted">已完成</span>
      </li>
    );
  }
  const { cost, requiredLevel } = step;
  const costText =
    cost === null
      ? '成本尚未議定'
      : [cost.gold > 0 && `${formatNumber(cost.gold)} 金幣`, cost.items.length > 0 && stacksText(content, cost.items)].filter(Boolean).join('、') || '免費';
  const problem =
    guildLevel(state.guildGp, content.config) < requiredLevel
      ? `需公會 Lv.${requiredLevel}`
      : cost === null
        ? '尚未開放'
        : state.gold < cost.gold
          ? '金幣不足'
          : !hasItems(state, cost.items)
            ? '材料不足'
            : null;
  return (
    <li className="upgrade">
      <span className="grow">
        {def.name}
        <span className="block">
          {show(done)} → {show(done + 1)}
        </span>
        <span className="muted small block">
          Lv.{requiredLevel}・{costText}
          {combatOnly.includes(def.id) && '・戰鬥開放後生效'}
        </span>
      </span>
      {problem ? (
        <span className="muted">{problem}</span>
      ) : (
        <button
          type="button"
          className="primary"
          aria-label={`擴建${def.name}`}
          onClick={() =>
            confirm({
              title: `擴建${def.name}？`,
              body: (
                <p>
                  支付 {costText}，{show(done)} → {show(done + 1)}，立即完成。
                </p>
              ),
              confirmLabel: '支付並擴建',
              onConfirm: () => run({ type: 'guild/upgrade', track: def.id, targetTier: done + 1 }, `${def.name}擴建完成`),
            })
          }
        >
          擴建
        </button>
      )}
    </li>
  );
}
