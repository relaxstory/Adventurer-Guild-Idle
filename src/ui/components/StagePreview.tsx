import { ATTRIBUTES, STAGES } from '../../domain/types';
import type { AdventurerDef, Stage } from '../../domain/types';
import { attributeText } from '../text';

/** N 階段加入後即可預覽三個階段；未升階者明確標示尚未生效（§7.3）。 */
export function StagePreview({ def, current }: { def: AdventurerDef; current: Stage }) {
  const { stages } = def;
  if (!stages) return <p className="muted">各階段能力尚未設計。</p>;
  const reached = STAGES.indexOf(current);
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
              <td>{i === reached ? '目前' : i < reached ? '已達成' : '未升階'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
