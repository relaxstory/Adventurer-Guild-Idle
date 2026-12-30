import { nextStage } from '../../domain/promotion';
import { isStationReady } from '../../domain/shop';
import { ATTRIBUTES } from '../../domain/types';
import type { AdventurerDef, AdventurerState } from '../../domain/types';
import { useGame } from '../context';
import { attributeText, formatNumber } from '../text';

export function PromotionPanel({ def, adventurer }: { def: AdventurerDef; adventurer: AdventurerState }) {
  const { state, content, run, confirm } = useGame();
  const { config } = content;
  const next = nextStage(adventurer.stage);
  if (next === null) return <p className="muted">已達最高階段。</p>;

  const cost = config.promotionExpCost[next];
  const missing = cost - state.expPool;
  const timing = {
    idle: '立即生效',
    commercial: '下一個生產週期生效，目前週期不變',
    combat: '下一輪地牢生效，目前輪次不變',
    shop: isStationReady(state) ? '商店技能立即更新' : '商店準備時間不重置，準備完成後生效',
  }[adventurer.assignment.kind];
  const before = def.stages?.[adventurer.stage];
  const after = def.stages?.[next];
  const show = (n: number | null) => (n === null ? '未設計' : formatNumber(n));

  return (
    <div className="row between">
      <p className="muted">
        升至 {next} 需 {formatNumber(cost)} EXP{missing > 0 && `，尚差 ${formatNumber(missing)}`}
      </p>
      <button
        type="button"
        className="primary"
        disabled={missing > 0}
        onClick={() =>
          confirm({
            title: `${def.name}：${adventurer.stage} → ${next}`,
            body: (
              <>
                {before && after ? (
                  <ul>
                    {ATTRIBUTES.map((a) => (
                      <li key={a}>
                        {attributeText[a]} {before.attributes[a]} → {after.attributes[a]}
                      </li>
                    ))}
                    <li>
                      生命 {show(before.hp)} → {show(after.hp)}
                    </li>
                    <li>
                      每輪薪資 {show(before.wage)} → {show(after.wage)}
                    </li>
                  </ul>
                ) : (
                  <p>各階段能力尚未設計。</p>
                )}
                <p>
                  消耗 {formatNumber(cost)} EXP，剩餘 {formatNumber(state.expPool - cost)}。GP +{config.gpPerAdventurerStage[next]}。
                </p>
                <p>新能力：{timing}。</p>
              </>
            ),
            confirmLabel: '確認升階',
            onConfirm: () => run({ type: 'adventurer/promote', adventurerId: def.id, to: next }, `${def.name}升至 ${next}`),
          })
        }
      >
        升階
      </button>
    </div>
  );
}
