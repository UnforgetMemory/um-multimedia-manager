import { test, expect } from '@playwright/test';
import {
  clearToasts,
  dismissToast,
  pauseToasts,
  pushToast,
  resumeToasts,
  toasts,
} from '@umm/web-ui/toast/use-toast';

/**
 * @umm/web-ui 轻提示队列：入队/去重 id/手动关闭/自动关闭/清空。
 * 模块级单例——每个用例前 clearToasts()，避免跨用例污染。
 */
test.describe('@umm/web-ui use-toast', () => {
  test('pushToast：默认 tone=info、入队顺序稳定', () => {
    clearToasts();
    pushToast('a', { duration: 0 });
    pushToast('b', { tone: 'error', duration: 0 });
    expect(toasts.value.map((t) => t.message)).toEqual(['a', 'b']);
    expect(toasts.value[0]?.tone).toBe('info');
    expect(toasts.value[1]?.tone).toBe('error');
    clearToasts();
  });

  test('dismissToast：按 id 移除且不影响其他条目', () => {
    clearToasts();
    const first = pushToast('a', { duration: 0 });
    const second = pushToast('b', { duration: 0 });
    dismissToast(first);
    expect(toasts.value.map((t) => t.id)).toEqual([second]);
    clearToasts();
  });

  test('自动关闭：duration 到期后条目消失', async () => {
    clearToasts();
    pushToast('temporary', { duration: 20 });
    expect(toasts.value).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(toasts.value).toHaveLength(0);
  });

  test('clearToasts：清空全部并取消定时器', async () => {
    clearToasts();
    pushToast('a', { duration: 20 });
    pushToast('b', { duration: 20 });
    clearToasts();
    expect(toasts.value).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(toasts.value).toHaveLength(0);
  });

  test('暂停：悬停期间不倒计时，恢复后按剩余时间关闭（WCAG 2.2.1）', async () => {
    clearToasts();
    pushToast('need time to read', { duration: 160 });
    await new Promise((resolve) => setTimeout(resolve, 60));
    pauseToasts();
    // 暂停后即使超过原 duration 也不应消失
    await new Promise((resolve) => setTimeout(resolve, 220));
    expect(toasts.value, '暂停期间必须仍在').toHaveLength(1);
    resumeToasts();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(toasts.value, '恢复后按剩余时间关闭').toHaveLength(0);
  });

  test('暂停引用计数：hover 与 focus 同时成立时，先结束的那个不得恢复倒计时', async () => {
    clearToasts();
    pushToast('two pauses', { duration: 160 });
    pauseToasts();
    pauseToasts();
    resumeToasts();
    await new Promise((resolve) => setTimeout(resolve, 240));
    expect(toasts.value, '还有一个引用未释放 ⇒ 仍暂停').toHaveLength(1);
    resumeToasts();
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(toasts.value).toHaveLength(0);
  });

  test('暂停期间被手动关闭：恢复不会复活条目', async () => {
    clearToasts();
    const id = pushToast('dismissed while paused', { duration: 100 });
    pauseToasts();
    dismissToast(id);
    resumeToasts();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(toasts.value).toHaveLength(0);
  });

  test('resumeToasts 无对应 pause 时是空操作（不抛错）', () => {
    clearToasts();
    pushToast('noop', { duration: 0 });
    resumeToasts();
    expect(toasts.value).toHaveLength(1);
    clearToasts();
  });
});
