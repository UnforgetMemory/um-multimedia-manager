/**
 * 键盘快捷键的纯判定（应用壳共享；`/` 聚焦当前视图的搜索框）。
 *
 * 为什么不直接 `if (e.key === '/')`：在输入框/下拉/可编辑区里输入 `/` 是**正常打字**
 * （片名、URL、评论都可能含斜杠），快捷键必须让位；组合键（Ctrl/Meta/Alt+/）也不抢占。
 */

/** 目标是否是可编辑元素（输入框 / 文本域 / 下拉 / contenteditable）。 */
export function isEditableTarget(target: EventTarget | null): boolean {
  const element = target as { tagName?: unknown; isContentEditable?: unknown } | null;
  const tag = typeof element?.tagName === 'string' ? element.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return element?.isContentEditable === true;
}

/** `/` 聚焦搜索：排除输入态与任何修饰键。 */
export function isSearchShortcut(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>,
): boolean {
  if (event.key !== '/') return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return !isEditableTarget(event.target);
}
