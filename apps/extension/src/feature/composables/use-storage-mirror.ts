import { nextTick, onMounted, onUnmounted } from 'vue';

/** `chrome.storage.onChanged` 的监听形状（只覆盖本仓库用到的 storage 区）。 */
export type StorageChangeListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  area: string,
) => void;

export interface StorageMirrorOptions {
  /** 需要镜像的存储键；未命中任何键的变更（无关写入/删除）直接忽略。 */
  keys: readonly string[];
  /** 逐字段应用逻辑（字段级校验/回退由调用方保留）。 */
  apply: (changes: Record<string, chrome.storage.StorageChange>) => void;
  /** 首读装载：在挂监听前跑一次，避免装载结果被跨 tab 变更覆盖。 */
  start?: () => void | Promise<void>;
}

export interface StorageMirror {
  /** 当前是否处于「应用跨 tab 变更」窗口（调用方 watcher 用它抑制回写）。 */
  syncing: () => boolean;
}

/**
 * 设置镜像的共享实现：监听 chrome.storage 的跨 tab 变更，把「本地字段」维持成
 * 存储的最新值，同时把自身 watcher 的回写压回原地（设置页三处曾各抄一份）。
 *
 * 状态窗口（syncDepth）必须在这里集中：它同时承担两件事——
 * 1. 调用方 watcher 读到 `syncing()` 为真就不回写：跨 tab 应用期间 v-model 被改，
 *    若照常保存会把这边的旧值反推回存储，形成两 tab 互相覆盖；
 * 2. 应用后 `await nextTick()`：watcher 是 pre-flush 队列，等它们在本窗口内跑完
 *    再关窗，回声（存储变更回灌）才不会在窗内被当成外部变更再应用一次。
 */
export function useStorageMirror({ keys, apply, start }: StorageMirrorOptions): StorageMirror {
  let syncDepth = 0;
  let disposed = false;

  const onChange: StorageChangeListener = async (changes, area) => {
    // WHY: 只认 local 区——session/sync 区的同名键不是设置镜像，应用会覆盖输入。
    if (area !== 'local' || disposed || syncDepth > 0) return;
    if (!keys.some((key) => key in changes)) return;
    syncDepth++;
    try {
      apply(changes);
      // WHY: 等一个 nextTick 让 apply 触发的 watcher 先在本窗口内跑完（见上方注释 2）。
      await nextTick();
    } finally {
      syncDepth--;
    }
  };

  onMounted(async () => {
    await start?.();
    // 异步装载期间已卸载：不能再挂一个永远没人摘的监听。
    if (disposed) return;
    chrome.storage.onChanged.addListener(onChange);
  });

  onUnmounted(() => {
    disposed = true;
    // 必须是挂上去的同一个函数引用，否则 removeListener 静默失败、监听泄漏。
    chrome.storage.onChanged.removeListener(onChange);
  });

  return { syncing: () => syncDepth > 0 };
}
