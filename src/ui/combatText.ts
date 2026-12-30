import type {
  BattleLogEntry,
  BattleOutcome,
  CombatEffect,
  CombatSkill,
  CombatStatKey,
  CombatStopReason,
  CommercialEffect,
  ConsumableDef,
  ConsumableTrigger,
  ContentPack,
  ItemFilter,
  SkillEffect,
  SkillTrigger,
} from '../domain/types';
import { attributeText, formatDuration, formatNumber, stacksText, tagText } from './text';

export const combatStatText: Record<CombatStatKey, string> = {
  physicalDamage: '物理傷害',
  magicDamage: '魔法傷害',
  physicalDefense: '物理防禦',
  magicDefense: '魔法防禦',
  critRate: '爆擊率',
  critDamage: '爆擊傷害',
  regeneration: '生命回復',
  attackSpeed: '攻速',
  maxHp: '生命上限',
};

const triggerText: Record<SkillTrigger, string> = {
  passive: '常駐',
  dungeonStart: '進入地牢時',
  monsterStart: '每隻魔物開始時',
  attack: '攻擊時',
  crit: '爆擊時',
  kill: '擊敗魔物時',
};

export const outcomeText: Record<BattleOutcome, string> = {
  cleared: '通關',
  defeated: '戰敗',
  timeout: '超時失敗',
  retreated: '撤退',
  unavailable: '資料無法使用',
};

export const stopReasonText: Record<CombatStopReason, string> = {
  completed: '已完成指定輪數',
  requested: '依設定停止',
  defeated: '隊伍戰敗，已停止重複挑戰',
  timeout: '超過時間上限，已停止重複挑戰',
  retreated: '已撤退',
  gold: '金幣不足以支付薪資',
  supplies: '消耗品不足',
  unavailable: '地牢或角色資料無法使用',
};

const signed = (n: number): string => `${n < 0 ? '−' : '+'}${formatNumber(Math.abs(n))}%`;

function filterText(content: ContentPack, filter: ItemFilter): string {
  if (filter === null) return '';
  return `（${[...filter.itemIds.map((id) => content.items.get(id)?.name ?? id), ...filter.tags.map((t) => tagText[t])].join('、')}）`;
}

export function effectText(content: ContentPack, effect: CombatEffect): string {
  const whose = 'target' in effect && effect.target === 'opponent' ? '敵方' : '';
  switch (effect.kind) {
    case 'stat':
      return `${whose}${combatStatText[effect.stat]} ${signed(effect.value)}`;
    case 'fixedCritRate':
      return `${whose}爆擊率固定為 ${effect.value}%`;
    case 'immunity':
      return `${whose}免疫${effect.damage === 'physical' ? '物理' : '魔法'}傷害`;
    case 'heal':
      return `回復 ${formatNumber(effect.value)} 生命`;
    case 'healPercent':
      return `回復 ${effect.value}% 最大生命`;
    case 'dropChance':
      return `掉落機率 ${signed(effect.value)}${filterText(content, effect.filter)}`;
    case 'dropQuantity':
      return `隨機掉落數量 ${signed(effect.value)}${filterText(content, effect.filter)}`;
    case 'goldGain':
      return `地牢金幣 ${signed(effect.value)}`;
    case 'expGain':
      return `地牢 EXP ${signed(effect.value)}`;
    case 'wage':
      return `全隊薪資 ${signed(effect.value)}`;
  }
}

const timing = (durationMs: number | null, cooldownMs: number): string[] => [
  ...(durationMs === null ? [] : [`持續 ${formatDuration(durationMs)}`]),
  ...(cooldownMs > 0 ? [`冷卻 ${formatDuration(cooldownMs)}`] : []),
];

export function skillText(content: ContentPack, skill: CombatSkill): string {
  const one = ({ effect, scale }: SkillEffect): string => {
    if (!scale || !('value' in effect)) return effectText(content, effect);
    const perPoint = `每點${attributeText[scale.attribute]}：${effectText(content, { ...effect, value: scale.perPoint })}`;
    return effect.value === 0 ? perPoint : `${effectText(content, effect)}，另${perPoint}`;
  };
  return `${skill.name}：${[triggerText[skill.trigger], ...skill.effects.map(one), ...timing(skill.durationMs, skill.cooldownMs)].join('・')}`;
}

export const consumableTriggerText = (trigger: ConsumableTrigger): string => {
  switch (trigger.type) {
    case 'dungeonStart':
      return '進入地牢時';
    case 'monsterStart':
      return '每隻魔物開始時';
    case 'hpBelow':
      return '隊伍生命低於門檻時';
    case 'ready':
      return '可用時立即使用';
  }
};

export const consumableText = (content: ContentPack, { trigger, effects, durationMs, cooldownMs }: ConsumableDef): string =>
  [consumableTriggerText(trigger), ...effects.map((e) => effectText(content, e)), ...timing(durationMs, cooldownMs)].join('・');

export function commercialEffectText(content: ContentPack, effect: CommercialEffect): string {
  if (effect.kind === 'output') return `產量 ${signed(effect.value)}${filterText(content, effect.filter)}`;
  return `${effect.kind === 'speed' ? '速度' : 'EXP'} ${signed(effect.value)}`;
}

export function artifactText(content: ContentPack, artifactId: string): string {
  const def = content.artifacts.get(artifactId);
  if (!def) return '';
  return def.kind === 'combat'
    ? def.skills.map((s) => skillText(content, s)).join('；')
    : def.effects.map((e) => commercialEffectText(content, e)).join('・');
}

const lootText = (content: ContentPack, entry: Extract<BattleLogEntry, { kind: 'loot' }>): string =>
  [
    ...entry.artifactIds.map((id) => `取得神器 ${content.artifacts.get(id)?.name ?? id}`),
    ...(entry.items.length > 0 ? [`獲得 ${stacksText(content, entry.items)}`] : []),
    ...(entry.discarded.length > 0 ? [`空間不足，捨棄 ${stacksText(content, entry.discarded)}`] : []),
  ].join('；');

export function logText(content: ContentPack, entry: BattleLogEntry): string {
  const monster = (id: string): string => content.monsters.get(id)?.name ?? id;
  switch (entry.kind) {
    case 'monster':
      return `${monster(entry.monsterId)}出現`;
    case 'attack':
      return `${entry.by === 'party' ? '隊伍' : '魔物'}攻擊${entry.crit ? '（爆擊）' : ''} ${formatNumber(entry.damage)} 傷害，對方剩餘 ${formatNumber(entry.hp)}`;
    case 'heal':
      return `${entry.by === 'party' ? '隊伍' : '魔物'}回復 ${formatNumber(entry.amount)}${entry.source ? `（${entry.source}）` : ''}`;
    case 'skill':
      return `${entry.by === 'party' ? '' : '魔物技能：'}${entry.name}發動`;
    case 'item':
      return `使用${content.items.get(entry.itemId)?.name ?? entry.itemId}`;
    case 'kill':
      return `擊敗${monster(entry.monsterId)}，EXP +${formatNumber(entry.exp)}`;
    case 'loot':
      return lootText(content, entry);
    case 'end':
      return outcomeText[entry.outcome];
  }
}
