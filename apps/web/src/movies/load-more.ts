/**
 * 「加载更多」的合并策略（offset 分页 + 并发写入的鲁棒性）。
 *
 * 背景：墙用 `limit/offset` 分页。两次请求之间如果数据变了（新增/编辑会改 updatedAt，
 * 默认排序把该行挪到顶部），第二次的 offset 窗口就会和第一次**重叠** ——
 * 直接 `[...existing, ...incoming]` 会让同一部影片在墙上出现两次（实测可复现）。
 *
 * 策略：**按 media.id 去重**，且重复项以**服务端版本为准**原地刷新。
 * - 新行保持服务端返回顺序追加；
 * - 重复行不追加、只更新内容（可能位置与最新排序不完全一致，但绝不出现两份）。
 */
import type { MediaEntryResponse } from '@umm/contracts/api-media';

export function mergeMediaEntries(
  existing: readonly MediaEntryResponse[],
  incoming: readonly MediaEntryResponse[],
): MediaEntryResponse[] {
  const incomingById = new Map(incoming.map((entry) => [entry.media.id, entry]));
  const seen = new Set<string>();
  const merged = existing.map((entry) => {
    const id = entry.media.id;
    seen.add(id);
    return incomingById.get(id) ?? entry;
  });
  for (const entry of incoming) {
    const id = entry.media.id;
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(entry);
  }
  return merged;
}
