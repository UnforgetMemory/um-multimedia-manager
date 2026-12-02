/**
 * 浮层实测（嵌套与确认框）：嵌套「默认关闭」的浮层不得偷走已有浮层的滚动锁；
 * `UiConfirmDialog` 的语义、按钮顺序、确认/取消、Escape 与 loading 闸门。
 *
 * Dialog / Drawer 主体在 `ui-overlay.mjs`；机制在 `helpers/overlay-lab.mjs`（ADR-072）。
 */
import { page, check, waitDialogs, finish } from './helpers/overlay-lab.mjs';

// ── H3. 嵌套「默认关闭」的浮层：不得偷走已有浮层的滚动锁 ─────
// 回归 bug：子浮层以 open=false 首次挂载时会调用 deactivate → 未配对地释放滚动锁，
// 导致父浮层打开期间页面仍可滚动（实测：新建对话框里嵌套确认框即触发）。
await page.evaluate(() => {
  const state = window.__overlayState;
  state.dialogOpen = true;
  state.ghostVisible = false;
});
await waitDialogs(1);
const lockBeforeGhost = await page.evaluate(() => document.body.style.overflow);
await page.evaluate(() => {
  window.__overlayState.ghostVisible = true; // 动态挂载 open=false 的浮层
});
await page.waitForTimeout(300);
const lockAfterGhost = await page.evaluate(() => ({
  overflow: document.body.style.overflow,
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  inert: document.getElementById('app')?.hasAttribute('inert') ?? null,
}));
check(lockBeforeGhost === 'hidden', 'overlay.ghost.lock-before', lockBeforeGhost);
check(
  lockAfterGhost.overflow === 'hidden',
  'overlay.ghost.lock-survives-closed-nested-overlay',
  lockAfterGhost.overflow,
);
check(lockAfterGhost.inert === true, 'overlay.ghost.inert-survives', String(lockAfterGhost.inert));
check(
  lockAfterGhost.dialogs === 1,
  'overlay.ghost.no-visible-dialog',
  String(lockAfterGhost.dialogs),
);
await page.evaluate(() => {
  const state = window.__overlayState;
  state.ghostVisible = false;
  state.dialogOpen = false;
});
await page.waitForTimeout(320);

// ── J. UiConfirmDialog：语义 / 按钮顺序 / 确认取消 / Escape / loading ──
const readConfirm = () =>
  page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    const id = dialog?.getAttribute('aria-labelledby');
    const describeId = dialog?.getAttribute('aria-describedby');
    const buttons = dialog ? [...dialog.querySelectorAll('button')] : [];
    return {
      exists: dialog !== null,
      title: id ? (document.getElementById(id)?.textContent?.trim() ?? null) : null,
      hint: describeId ? (document.getElementById(describeId)?.textContent?.trim() ?? null) : null,
      labels: buttons.map((button) => button.textContent.trim()),
      disabled: buttons.map((button) => button.disabled),
      confirmBusy: buttons[1]?.getAttribute('aria-busy') ?? null,
      appInert: document.getElementById('app')?.hasAttribute('inert') ?? null,
    };
  });

await page.locator('[data-trigger="confirm"]').click();
await waitDialogs(1);
const confirmOpenState = await readConfirm();
check(confirmOpenState.exists, 'overlay.confirm.open');
check(
  confirmOpenState.title === '删除标注？',
  'overlay.confirm.labelledby',
  String(confirmOpenState.title),
);
check(
  (confirmOpenState.hint ?? '').includes('4 部影片'),
  'overlay.confirm.describedby-hint',
  String(confirmOpenState.hint),
);
check(
  confirmOpenState.labels.join(',') === '取消,确认删除',
  'overlay.confirm.cancel-first',
  JSON.stringify(confirmOpenState.labels),
);
check(
  confirmOpenState.appInert === true,
  'overlay.confirm.background-inert',
  String(confirmOpenState.appInert),
);
// 打开即聚焦安全侧「取消」（危险键绝不自动聚焦）；再 Tab 才到确认键
const initialFocusText = await page.evaluate(
  () => document.activeElement?.textContent?.trim() ?? null,
);
check(
  initialFocusText === '取消',
  'overlay.confirm.initial-focus-cancel',
  String(initialFocusText),
);
await page.keyboard.press('Tab');
const afterTab = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? null);
check(afterTab === '确认删除', 'overlay.confirm.tab-next-confirm', String(afterTab));
await page.getByRole('button', { name: '确认删除', exact: true }).click();
await waitDialogs(0);
const afterConfirm = await page.evaluate(() => ({
  calls: window.__overlayState.confirmCalls,
}));
check(afterConfirm.calls === 1, 'overlay.confirm.confirm-emits', String(afterConfirm.calls));

await page.locator('[data-trigger="confirm"]').click();
await waitDialogs(1);
await page.getByRole('button', { name: '取消', exact: true }).click();
await waitDialogs(0);
const afterCancel = await page.evaluate(() => ({
  calls: window.__overlayState.cancelCalls,
}));
check(afterCancel.calls === 1, 'overlay.confirm.cancel-emits', String(afterCancel.calls));

await page.locator('[data-trigger="confirm"]').click();
await waitDialogs(1);
await page.keyboard.press('Escape');
await waitDialogs(0);
const afterEscape = await page.evaluate(() => ({
  cancel: window.__overlayState.cancelCalls,
  confirm: window.__overlayState.confirmCalls,
}));
check(
  afterEscape.cancel === 2 && afterEscape.confirm === 1,
  'overlay.confirm.escape-cancels',
  JSON.stringify(afterEscape),
);

await page.evaluate(() => {
  window.__overlayState.confirmLoading = true;
  window.__overlayState.confirmOpen = true;
});
await waitDialogs(1);
const loadingConfirm = await readConfirm();
check(
  loadingConfirm.disabled.length === 2 && loadingConfirm.disabled.every(Boolean),
  'overlay.confirm.loading-disables',
  JSON.stringify(loadingConfirm.disabled),
);
check(
  loadingConfirm.confirmBusy === 'true',
  'overlay.confirm.loading-aria-busy',
  String(loadingConfirm.confirmBusy),
);
// loading 期间 Escape 不得关闭（避免请求在途时用户误关、看不到失败）
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const stillOpen = await page.evaluate(
  () => document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
);
check(stillOpen === 1, 'overlay.confirm.loading-close-blocked', String(stillOpen));
// loading 期间 sr-only role=status 播报忙碌文案（spinner 替换文本后仍不丢反馈）
const liveStatus = await page.evaluate(
  () => document.querySelector('[role="dialog"] [role="status"]')?.textContent?.trim() ?? null,
);
check(liveStatus === '处理中…', 'overlay.confirm.loading-live-status', String(liveStatus));
await page.evaluate(() => {
  window.__overlayState.confirmLoading = false;
  window.__overlayState.confirmOpen = false;
});
await page.waitForTimeout(320);

await finish();
