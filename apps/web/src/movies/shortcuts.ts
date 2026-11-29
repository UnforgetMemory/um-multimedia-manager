/**
 * 电影视图的全局快捷键（从 MoviesView 抽出：组件已接近尺寸门禁，且快捷键判定值得单测）。
 *
 * 约定：
 * - `/` 聚焦搜索框；`n` 打开「添加影片」；
 * - 输入态（input/textarea/select/contenteditable）让位给打字；
 * - 带修饰键不抢占；浮层（详情抽屉/管理标注/创建框等）打开时不触发 `n`。
 */
import { onBeforeUnmount, onMounted } from 'vue';
import { isEditableTarget } from '../keyboard';

export interface MoviesShortcutDeps {
  /** `/` 的动作：聚焦当前视图搜索框。 */
  focusSearch: () => void;
  /** `n` 的动作：打开「添加影片」。 */
  openCreate: () => void;
  /** 是否有浮层打开（有则 `n` 让位，避免在对话框上手滑再叠一层）。 */
  isOverlayOpen: () => boolean;
}

/**
 * `?`（Shift+/）打开快捷键帮助：输入态与带 Ctrl/Meta/Alt 的组合键让位。
 * `?` 在多数键盘上是 Shift+/，Shift 本身允许；只排除其余修饰键。
 */
export function isShortcutsHelpShortcut(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>,
): boolean {
  // 布局差异：多数键盘 Shift+/ 给出 key='?'，个别布局给 key='/' + shiftKey
  const isQuestionMark = event.key === '?' || (event.key === '/' && event.shiftKey === true);
  if (!isQuestionMark) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return !isEditableTarget(event.target);
}

/** 安装全局 keydown；返回卸载函数（组件 onBeforeUnmount 调用）。 */
export function installMoviesShortcuts(deps: MoviesShortcutDeps): () => void {
  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (event.key === '/') {
      event.preventDefault();
      deps.focusSearch();
      return;
    }
    if (event.key === 'n' || event.key === 'N') {
      if (deps.isOverlayOpen()) return;
      event.preventDefault();
      deps.openCreate();
    }
  }
  window.addEventListener('keydown', onKeydown);
  return () => window.removeEventListener('keydown', onKeydown);
}

/** 组件内用法：`useMoviesShortcuts(deps)` 自动挂载/卸载全局监听。 */
export function useMoviesShortcuts(deps: MoviesShortcutDeps): void {
  let uninstall: (() => void) | null = null;
  onMounted(() => {
    uninstall = installMoviesShortcuts(deps);
  });
  onBeforeUnmount(() => {
    uninstall?.();
    uninstall = null;
  });
}
