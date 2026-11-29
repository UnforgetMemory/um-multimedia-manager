import { computed, onBeforeUnmount, ref, watch, type ComputedRef } from 'vue';
import { attachBeforeUnload, type BeforeUnloadTarget } from '../before-unload';

export interface UnsavedGuardOptions<T> {
  /** 受保护的表单（reactive/ref 均可；内部按 JSON 快照比较）。 */
  form: T;
  /**
   * 武装闸门：false 时永不算脏、也不挂离开守卫。
   * 详情抽屉只在编辑态武装；创建对话框只在打开时武装。
   */
  isArmed?: () => boolean;
  /**
   * 动态干净基线：脏比较改为「form vs baseline()」。
   * 缺省用 markClean() 建立的一次性快照——干净态在首帧之后才确定的场景（编辑态装载表单）
   * 走 markClean；基线本身是响应式派生的场景才需要这个逃生口。
   */
  baseline?: () => T;
}

export interface UnsavedGuard {
  /** 有未保存修改时为 true（受 isArmed 闸门约束）。 */
  isDirty: ComputedRef<boolean>;
  /** 把当前表单登记为干净基线（进入编辑/对话框打开时调用）。 */
  markClean: () => void;
}

/**
 * 「未保存修改」守卫的共享实现：详情抽屉与创建对话框此前各抄一份
 * JSON 快照 + beforeunload 挂/摘 + 卸载清理。
 *
 * 快照用 ref 存而不是普通变量：markClean() 改的是比较基线，必须让 isDirty 重新计算，
 * 否则同一 tick 内的「装载表单 → markClean」会留下一个已被缓存、永远不会过期的脏态。
 */
export function useUnsavedGuard<T>({
  form,
  isArmed,
  baseline,
}: UnsavedGuardOptions<T>): UnsavedGuard {
  const snapshot = ref(JSON.stringify(form));

  const isDirty = computed(() => {
    if (isArmed && !isArmed()) return false;
    const clean = baseline ? JSON.stringify(baseline()) : snapshot.value;
    return JSON.stringify(form) !== clean;
  });

  // 脏 → 挂浏览器级离开守卫；干净 → 摘。immediate 覆盖「首帧就脏」的挂载。
  let detachBeforeUnload: (() => void) | null = null;
  watch(
    isDirty,
    (dirty) => {
      if (dirty) {
        detachBeforeUnload ??= attachBeforeUnload(
          globalThis.window as unknown as BeforeUnloadTarget,
        );
      } else {
        detachBeforeUnload?.();
        detachBeforeUnload = null;
      }
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    detachBeforeUnload?.();
    detachBeforeUnload = null;
  });

  return {
    isDirty,
    markClean: () => {
      snapshot.value = JSON.stringify(form);
    },
  };
}
