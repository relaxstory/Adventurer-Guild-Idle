import { ATTRIBUTES, STAGES } from '../../domain/types';
import type { AdventurerDef, Stage } from '../../domain/types';
import { useGame } from '../context';
import { skillText } from '../combatText';
import { attributeText, formatNumber, shopSkillText } from '../text';

/** N 階段加入後即可預覽三個階段；未升階者明確標示尚未生效（§7.3）。 */
/** current 為 null 代表尚未加入。 */
export function StagePreview({ def, current }: { def: AdventurerDef; current: Stage | null }) {
  const { content } = useGame();
  const { stages } = def;
  if (!stages) return <p className="muted">各階段能力尚未設計。</p>;
  const reached = current === null ? -1 : STAGES.indexOf(current);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">階段</th>
            {ATTRIBUTES.map((a) => (
              <th key={a} scope="col">
                {attributeText[a]}
              </th>
            ))}
            <th scope="col">生命</th>
            <th scope="col">薪資</th>
            <th scope="col">狀態</th>
          </tr>
        </thead>
        <tbody>
          {STAGES.map((stage, i) => (
            <tr key={stage} className={i > reached ? 'locked' : undefined}>
              <th scope="row">{stage}</th>
              {ATTRIBUTES.map((a) => (
                <td key={a} className="num">
                  {stages[stage].attributes[a]}
                </td>
              ))}
              <td className="num">{stages[stage].hp === null ? '—' : formatNumber(stages[stage].hp)}</td>
              <td className="num">{stages[stage].wage === null ? '—' : formatNumber(stages[stage].wage)}</td>
              <td>{i === reached ? '目前' : i < reached ? '已達成' : current === null ? '—' : '未升階'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {STAGES.map((s) => (
        <p key={s} className="small muted">
          {s} 職業：{stages[s].professionIds.map((id) => content.professions.get(id)?.name ?? id).join('、') || '尚未設計'}
          {stages[s].combatSkills.map((skill) => `；${skillText(content, skill)}`).join('')}
        </p>
      ))}
      {STAGES.filter((s) => stages[s].shopSkills.length > 0).map((s) => (
        <p key={s} className="small muted">
          {s} 商店技能：{stages[s].shopSkills.map((skill) => shopSkillText(content, skill)).join('；')}
        </p>
      ))}
    </div>
  );
}
