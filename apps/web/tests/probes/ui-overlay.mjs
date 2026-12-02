/**
 * 浮层实测（Dialog / Drawer）：语义与 inert、滚动锁、焦点陷阱、Escape 与遮罩关闭、焦点归还、
 * 右对齐抽屉、叠加栈（Escape 只关栈顶）、dark 可读性、beforeClose 关闭闸门。
 *
 * 嵌套滚动锁与 `UiConfirmDialog` 在 `ui-overlay-nested.mjs`；机制在 `helpers/overlay-lab.mjs`（ADR-072）。
 */
import {
  page,
  check,
  SHOTS,
  waitDialogs,
  readDialog,
  readDrawer,
  finish,
} from './helpers/overlay-lab.mjs';

// ── A. Dialog：打开前的基线 ─────────────────────────────────
const baseline = await readDialog();
check(baseline.exists === false, 'overlay.dialog.closed', String(baseline.exists));

// ── B. Dialog：打开后的语义 + 背景 inert + 滚动锁 ───────────
await page.locator('[data-trigger="dialog"]').click();
await waitDialogs(1);
const opened = await readDialog();
check(opened.exists, 'overlay.dialog.open');
check(opened.ariaModal === 'true', 'overlay.dialog.aria-modal', String(opened.ariaModal));
check(opened.titleText === '对话框标题', 'overlay.dialog.labelledby', String(opened.titleText));
check(
  opened.descriptionText === '对话框用途说明',
  'overlay.dialog.describedby',
  String(opened.descriptionText),
);
check(opened.appInert === true, 'overlay.dialog.inert', String(opened.appInert));
check(opened.bodyOverflow === 'hidden', 'overlay.dialog.scroll-lock', opened.bodyOverflow);
check(opened.focusInside === true, 'overlay.dialog.focus-inside', String(opened.focusTag));
check(opened.buttons === 2, 'overlay.dialog.buttons', String(opened.buttons));
// 契约：max-h = 100dvh - 1.5rem（24px），随视口推导而不是写死
check(
  opened.maxHeight === `${opened.viewportHeight - 24}px`,
  'overlay.dialog.max-height',
  `${opened.maxHeight}（视口 ${opened.viewportHeight}）`,
);
check(opened.overflowY === 'auto', 'overlay.dialog.overflow', String(opened.overflowY));
check(
  opened.panelHeight <= opened.viewportHeight - 20,
  'overlay.dialog.fits-viewport',
  `${opened.panelHeight}/${opened.viewportHeight}`,
);
check(opened.radius === '16px', 'overlay.dialog.radius', String(opened.radius));
// 计数泄漏自检：打开时深度必须为 1（toast 暂停依赖它；曾因插错函数导致模态永远 0）
const depthOpen = await page.evaluate(() => window.__overlayApi.overlayDepth.value);
check(depthOpen === 1, 'overlay.depth.open', String(depthOpen));

// ── C. Dialog：焦点陷阱（Tab / Shift+Tab 环绕在面板内）─────
const trapForward = [];
for (let index = 0; index < 4; index += 1) {
  await page.keyboard.press('Tab');
  trapForward.push(
    await page.evaluate(
      () =>
        document.activeElement?.getAttribute('data-inner') ??
        document.activeElement?.tagName?.toLowerCase() ??
        null,
    ),
  );
}
check(
  trapForward.every((value) => value !== 'body' && value !== null),
  'overlay.dialog.trap-forward-stays-inside',
  JSON.stringify(trapForward),
);
await page.keyboard.press('Shift+Tab');
const trapBack = await page.evaluate(() => ({
  inside:
    document
      .querySelector('[role="dialog"][aria-modal="true"]')
      ?.contains(document.activeElement) ?? null,
}));
check(trapBack.inside === true, 'overlay.dialog.trap-back-inside', String(trapBack.inside));

// ── D. Dialog：Escape 关闭 + 焦点归还 + 背景解锁 ───────────
await page.keyboard.press('Escape');
await waitDialogs(0);
const closed = await readDialog();
const focusAfterClose = await page.evaluate(
  () => document.activeElement?.getAttribute('data-trigger') ?? null,
);
check(closed.exists === false, 'overlay.dialog.escape-closes', String(closed.exists));
check(closed.appInert === false, 'overlay.dialog.inert-cleared', String(closed.appInert));
check(closed.bodyOverflow !== 'hidden', 'overlay.dialog.scroll-unlocked', closed.bodyOverflow);
check(focusAfterClose === 'dialog', 'overlay.dialog.focus-restored', String(focusAfterClose));
const closeCount = await page.evaluate(() => window.__overlayState.closes);
check(closeCount === 1, 'overlay.dialog.close-once', String(closeCount));
const depthClosed = await page.evaluate(() => window.__overlayApi.overlayDepth.value);
check(depthClosed === 0, 'overlay.depth.closed', String(depthClosed));
// 非模态层（下拉/菜单）也必须成对计数：push → depth+1，release → depth-1
const layerDepth = await page.evaluate(() => {
  const release = window.__overlayApi.pushOverlayLayer(() => {});
  const afterPush = window.__overlayApi.overlayDepth.value;
  release();
  return { afterPush, afterRelease: window.__overlayApi.overlayDepth.value };
});
check(layerDepth.afterPush === 1, 'overlay.depth.non-modal-push', String(layerDepth.afterPush));
check(
  layerDepth.afterRelease === 0,
  'overlay.depth.non-modal-release',
  String(layerDepth.afterRelease),
);

// ── E. Dialog：遮罩点击关闭 ────────────────────────────────
await page.locator('[data-trigger="dialog"]').click();
await waitDialogs(1);
await page.mouse.click(40, 700); // 面板之外（遮罩区）
await waitDialogs(0);
const afterScrim = await readDialog();
check(afterScrim.exists === false, 'overlay.dialog.scrim-closes', String(afterScrim.exists));

// ── F. Drawer：语义 / 右对齐 / 焦点 / 关闭 ─────────────────
// 抽屉入场是滑入（translateX(24px)）：动画中途量「右缘贴齐视口」必然差 24px。
// 先等入场动画结束再断言几何（断言的是稳定态，不是动画中间帧）。
const settleDrawer = () =>
  page.evaluate(async () => {
    const drawer = document.querySelector('aside[role="dialog"]');
    if (!drawer) return;
    await Promise.all(
      drawer
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
await page.locator('[data-trigger="drawer"]').click();
await waitDialogs(1);
await settleDrawer();
const drawerOpen = await readDrawer();
check(drawerOpen.exists, 'overlay.drawer.open');
check(drawerOpen.ariaModal === 'true', 'overlay.drawer.aria-modal', String(drawerOpen.ariaModal));
check(drawerOpen.ariaLabel === '抽屉标签', 'overlay.drawer.label', String(drawerOpen.ariaLabel));
check(
  drawerOpen.rightAligned === true,
  'overlay.drawer.right-aligned',
  String(drawerOpen.rightAligned),
);
check(drawerOpen.width === 560, 'overlay.drawer.max-width', String(drawerOpen.width));
check(
  drawerOpen.focusInside === true,
  'overlay.drawer.focus-inside',
  String(drawerOpen.focusInside),
);
check(drawerOpen.appInert === true, 'overlay.drawer.inert', String(drawerOpen.appInert));
check(drawerOpen.overflowY === 'auto', 'overlay.drawer.overflow', String(drawerOpen.overflowY));
await page.keyboard.press('Escape');
await waitDialogs(0);
const drawerClosed = await readDrawer();
check(drawerClosed.exists === false, 'overlay.drawer.escape-closes', String(drawerClosed.exists));
check(
  drawerClosed.appInert === false,
  'overlay.drawer.inert-cleared',
  String(drawerClosed.appInert),
);

// ── G. 叠加：先 Dialog 后 Drawer，Escape 只关栈顶 ───────────
await page.locator('[data-trigger="dialog"]').click();
await waitDialogs(1);
await page.evaluate(() => {
  window.__overlayState.drawerOpen = true;
});
await waitDialogs(2);
const stacked = await page.evaluate(() => ({
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  bodyOverflow: document.body.style.overflow,
}));
check(stacked.dialogs === 2, 'overlay.stack.both-open', String(stacked.dialogs));
check(stacked.bodyOverflow === 'hidden', 'overlay.stack.locked', stacked.bodyOverflow);
await page.keyboard.press('Escape');
await waitDialogs(1);
const afterFirstEscape = await page.evaluate(() => ({
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  bodyOverflow: document.body.style.overflow,
  inert: document.getElementById('app')?.hasAttribute('inert') ?? null,
}));
check(
  afterFirstEscape.dialogs === 1,
  'overlay.stack.escape-top-only',
  String(afterFirstEscape.dialogs),
);
check(
  afterFirstEscape.bodyOverflow === 'hidden',
  'overlay.stack.still-locked',
  afterFirstEscape.bodyOverflow,
);
check(afterFirstEscape.inert === true, 'overlay.stack.still-inert', String(afterFirstEscape.inert));
await page.keyboard.press('Escape');
await waitDialogs(0);
const afterSecondEscape = await page.evaluate(() => ({
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  bodyOverflow: document.body.style.overflow,
  inert: document.getElementById('app')?.hasAttribute('inert') ?? null,
}));
check(
  afterSecondEscape.dialogs === 0,
  'overlay.stack.all-closed',
  String(afterSecondEscape.dialogs),
);
check(
  afterSecondEscape.bodyOverflow !== 'hidden',
  'overlay.stack.unlocked',
  afterSecondEscape.bodyOverflow,
);
check(
  afterSecondEscape.inert === false,
  'overlay.stack.inert-cleared',
  String(afterSecondEscape.inert),
);

// ── H. dark：面板底色与文字可读 ────────────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
  window.__overlayState.dialogOpen = true;
});
await waitDialogs(1);
const darkDialog = await page.evaluate(() => {
  const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
  const style = dialog ? getComputedStyle(dialog) : null;
  return { bg: style?.backgroundColor ?? null, color: style?.color ?? null };
});
check(darkDialog.bg === 'rgb(28, 28, 30)', 'overlay.dark.surface', String(darkDialog.bg));
check(darkDialog.color === 'rgb(255, 255, 255)', 'overlay.dark.text', String(darkDialog.color));
await page.screenshot({
  path: `${SHOTS}/ui-overlay-dark.png`,
  clip: { x: 200, y: 100, width: 800, height: 560 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
  window.__overlayState.dialogOpen = false;
});
await page.waitForTimeout(380);

// ── H2. beforeClose 关闭闸门（Escape 与遮罩同源）──────────
await page.evaluate(() => {
  const state = window.__overlayState;
  state.allowClose = false;
  state.beforeCalls = 0;
  state.dialogOpen = true;
});
await waitDialogs(1);
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const gatedEscape = await page.evaluate(() => ({
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  calls: window.__overlayState.beforeCalls,
  closes: window.__overlayState.closes,
}));
check(gatedEscape.dialogs === 1, 'overlay.beforeClose.escape-denied', String(gatedEscape.dialogs));
check(gatedEscape.calls >= 1, 'overlay.beforeClose.called', String(gatedEscape.calls));

// 遮罩点击走同一闸门
await page.evaluate(() => document.querySelector('.ui-dialog-scrim')?.click());
await page.waitForTimeout(250);
const gatedScrim = await page.evaluate(
  () => document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
);
check(gatedScrim === 1, 'overlay.beforeClose.scrim-denied', String(gatedScrim));

// 放行后 Escape 正常关闭
await page.evaluate(() => {
  window.__overlayState.allowClose = true;
  window.__overlayState.beforeCalls = 0;
});
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const allowed = await page.evaluate(() => ({
  dialogs: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  calls: window.__overlayState.beforeCalls,
}));
check(allowed.dialogs === 0, 'overlay.beforeClose.allowed-closes', String(allowed.dialogs));
check(allowed.calls >= 1, 'overlay.beforeClose.called-once-before-close', String(allowed.calls));

// 抽屉同款（闸门拒绝时保持打开）
await page.evaluate(() => {
  window.__overlayState.allowClose = false;
  window.__overlayState.drawerOpen = true;
});
await waitDialogs(1);
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const drawerDenied = await page.evaluate(
  () => document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
);
check(drawerDenied === 1, 'overlay.beforeClose.drawer-denied', String(drawerDenied));
await page.evaluate(() => {
  window.__overlayState.allowClose = true;
  window.__overlayState.drawerOpen = false;
});
await page.waitForTimeout(320);

await finish();
