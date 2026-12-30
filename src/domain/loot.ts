import { fail, ok } from './types';
import type { ItemStack, Result, Tx } from './types';
import { canStore, depositItem } from './warehouse';

/** 戰鬥產出：先倉庫、再暫存、最後捨棄；不會中止戰鬥（§9.3）。 */
export function storeLoot(tx: Tx, stacks: readonly ItemStack[]): { stored: ItemStack[]; discarded: ItemStack[] } {
  const { draft, content } = tx;
  const stored: ItemStack[] = [];
  const discarded: ItemStack[] = [];
  for (const { itemId, count } of stacks) {
    if (depositItem(tx, itemId, count).ok) {
      stored.push({ itemId, count });
      continue;
    }
    const held = draft.lootBuffer.find((s) => s.itemId === itemId);
    if (held && Number.isSafeInteger(held.count + count)) held.count += count;
    else if (!held && content.items.has(itemId) && draft.lootBuffer.length < content.config.lootBufferSlots) {
      draft.lootBuffer.push({ itemId, count });
    } else {
      discarded.push({ itemId, count });
      continue;
    }
    stored.push({ itemId, count });
  }
  return { stored, discarded };
}

/** 單項入庫；此時才登錄圖鑑與 GP（§9.4）。 */
export function takeLoot(tx: Tx, itemId: string): Result {
  const stack = tx.draft.lootBuffer.find((s) => s.itemId === itemId);
  if (!stack) return fail('unknown_id');
  const stored = depositItem(tx, stack.itemId, stack.count);
  if (stored.ok) tx.draft.lootBuffer = tx.draft.lootBuffer.filter((s) => s !== stack);
  return stored;
}

/** 全部入庫：依暫存格順序逐格嘗試，放不下的跳過並保留（F-11）。 */
export function takeAllLoot(tx: Tx): Result {
  const { draft, content } = tx;
  const before = draft.lootBuffer.length;
  if (before === 0) return fail('unknown_id');
  for (const { itemId } of [...draft.lootBuffer]) {
    if (canStore(draft, content.config, itemId)) takeLoot(tx, itemId);
  }
  return draft.lootBuffer.length < before ? ok(undefined) : fail('warehouse_full');
}

/** 捨棄整格；count 為玩家確認時看到的數量，期間若又增加則要求重新確認。 */
export function discardLoot(tx: Tx, itemId: string, count: number): Result {
  const stack = tx.draft.lootBuffer.find((s) => s.itemId === itemId);
  if (!stack) return fail('unknown_id');
  if (stack.count !== count) return fail('stale_request');
  tx.draft.lootBuffer = tx.draft.lootBuffer.filter((s) => s !== stack);
  return ok(undefined);
}
