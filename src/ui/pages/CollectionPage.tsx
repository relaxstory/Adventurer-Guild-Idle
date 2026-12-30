import { useState } from 'react';
import type { ReactNode } from 'react';
import { adventurersCollected, adventurerNode, artifactNode, collectionProgress, dungeonNode, isCollected, itemNode } from '../../domain/collection';
import type { CollectionCategory } from '../../domain/collection';
import { STAGES } from '../../domain/types';
import type { NodeId } from '../../domain/types';
import { StagePreview } from '../components/StagePreview';
import { artifactText } from '../combatText';
import { Glyph, Meter, Panel } from '../components/ui';
import { useGame } from '../context';
import { formatTime, tagText } from '../text';

const categories: [CollectionCategory, string][] = [
  ['item', '物品'],
  ['adventurer', '冒險者'],
  ['artifact', '神器'],
  ['dungeon', '特殊地牢'],
];

interface Row {
  id: string;
  name: string;
  clue: string;
  node: NodeId;
  badge?: string;
  detail: ReactNode;
}

export function CollectionPage() {
  const { state, content } = useGame();
  const [category, setCategory] = useState<CollectionCategory>('item');
  const { collected, total } = collectionProgress(state, content, category);

  const rows: Record<CollectionCategory, () => Row[]> = {
    item: () =>
      [...content.items.values()].map((d) => ({
        id: d.id,
        name: d.name,
        clue: d.clue,
        node: itemNode(d.id),
        detail: (
          <p>
            {d.description}（{d.tags.map((t) => tagText[t]).join('・')}）
          </p>
        ),
      })),
    adventurer: () =>
      [...content.adventurers.values()].map((d) => ({
        id: d.id,
        name: d.name,
        clue: d.clue,
        node: adventurerNode(d.id, 'N'),
        badge: `${STAGES.filter((s) => isCollected(state, adventurerNode(d.id, s))).length}/${STAGES.length}`,
        detail: (
          <>
            <p>{d.description ?? '介紹尚未設計。'}</p>
            <StagePreview def={d} current={state.adventurers[d.id]?.stage ?? 'N'} />
          </>
        ),
      })),
    artifact: () =>
      [...content.artifacts.values()].map((d) => ({
        id: d.id,
        name: d.name,
        clue: d.clue,
        node: artifactNode(d.id),
        detail: (
          <>
            <p>{d.description}</p>
            <p className="small">
              {d.kind === 'combat' ? '戰鬥型' : '商業型'}・{artifactText(content, d.id)}
            </p>
          </>
        ),
      })),
    dungeon: () =>
      [...content.dungeons.values()]
        .filter((d) => d.kind === 'special' && d.collectionGp !== null)
        .map((d) => ({ id: d.id, name: d.name, clue: d.clue, node: dungeonNode(d.id), detail: <p>{d.description}</p> })),
  };
  const people = adventurersCollected(state, content);
  const list = rows[category]();

  return (
    <Panel title="圖鑑">
      <div className="chips" role="group" aria-label="圖鑑分類">
        {categories.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={id === category} onClick={() => setCategory(id)}>
            {label}
          </button>
        ))}
      </div>
      {category === 'adventurer' && <Meter label="角色收集" value={people.collected} max={people.total} />}
      {total > 0 && <Meter label={`${category === 'adventurer' ? '階段完成度' : '完成度'} ${Math.floor((collected / total) * 100)}%`} value={collected} max={total} />}
      {list.length === 0 && <p className="muted">此分類尚無正式資料。</p>}
      <ul className="cards" data-testid="collection-list">
        {list.map((row) => {
          const entry = state.collection[row.node];
          return entry ? (
            <li key={row.id}>
              <details>
                <summary>
                  <Glyph category={category} />
                  <span className="grow">{row.name}</span>
                  {row.badge && <span className="num">{row.badge}</span>}
                  <span className="num gold">+{entry.gp} GP</span>
                </summary>
                {row.detail}
                <p className="muted small">登錄於 {formatTime(entry.at)}</p>
              </details>
            </li>
          ) : (
            <li key={row.id} className="uncollected">
              <Glyph category={category} silhouette />
              <span className="grow">
                {row.name}
                <span className="muted small block">線索：{row.clue}</span>
              </span>
              <span className="muted">未收集</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
