/**
 * UiDialog / UiDrawer 实测：role/aria-modal、标题与 description 的 id 接线、遮罩点击关闭、
 * Escape 关闭、**焦点陷阱**（Tab/Shift+Tab 在面板内环绕）、打开时背景 `#app` inert + body 滚动锁、
 * 关闭后焦点归还触发元素、面板限高（100dvh）与内部滚动、dark 配色。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-overlay.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB_UI = fileURLToPath(new URL('../../../../packages/web-ui/src', import.meta.url));
/** 截图输出目录（test-results 已 gitignore）。 */
const SHOTS = fileURLToPath(new URL('../../test-results/probes/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const APP_URL = process.env.UMM_WEB_URL ?? 'http://127.0.0.1:5173/';

const failures = [];
const passes = [];
function check(ok, id, detail = '') {
  if (ok) passes.push(id);
  else {
    failures.push({ id, detail });
    console.log(`  FAIL  ${id}${detail ? ' — ' + detail : ''}`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

// 探针需要一个「应用根」来验证 inert（真实应用是 #app；测试环境自建一个）
const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Dialog = (await import(`/@fs/${webUi}/dialog/Dialog.vue`)).default;
  const Drawer = (await import(`/@fs/${webUi}/drawer/Drawer.vue`)).default;
  const Button = (await import(`/@fs/${webUi}/button/Button.vue`)).default;
  const ConfirmDialog = (await import(`/@fs/${webUi}/confirm-dialog/ConfirmDialog.vue`)).default;
  const overlayApi = await import(`/@fs/${webUi}/composables/use-overlay.ts`);
  window.__overlayApi = overlayApi;

  const appRoot = document.createElement('div');
  appRoot.id = 'app';
  appRoot.style.cssText = 'position:relative;z-index:1;padding:16px';
  document.body.appendChild(appRoot);

  const state = vue.reactive({
    dialogOpen: false,
    drawerOpen: false,
    closes: 0,
    /** beforeClose 闸门：false 时应阻止 Escape/遮罩关闭。 */
    allowClose: true,
    beforeCalls: 0,
    /** 动态挂载一个 open=false 的浮层：不得影响已有浮层的滚动锁（回归用）。 */
    ghostVisible: false,
    /** UiConfirmDialog：确认/取消计数、loading 禁用态。 */
    confirmOpen: false,
    confirmCalls: 0,
    cancelCalls: 0,
    confirmLoading: false,
  });
  window.__overlayState = state;

  const app = vue.createApp({
    render: () =>
      vue.h('div', { style: 'display:flex;gap:12px' }, [
        vue.h(
          Button,
          {
            'data-trigger': 'dialog',
            onClick: () => {
              state.dialogOpen = true;
            },
          },
          () => '打开对话框',
        ),
        vue.h(
          Button,
          {
            'data-trigger': 'drawer',
            onClick: () => {
              state.drawerOpen = true;
            },
          },
          () => '打开抽屉',
        ),
        vue.h(
          Dialog,
          {
            open: state.dialogOpen,
            title: '对话框标题',
            description: '对话框用途说明',
            onClose: () => {
              state.closes += 1;
              state.dialogOpen = false;
            },
            beforeClose: () => {
              state.beforeCalls += 1;
              return state.allowClose;
            },
          },
          () => [
            vue.h('button', { 'data-inner': 'first' }, '面板内按钮一'),
            vue.h('button', { 'data-inner': 'second' }, '面板内按钮二'),
          ],
        ),
        state.ghostVisible
          ? vue.h(Dialog, {
              'data-probe': 'ghost',
              open: false,
              title: '幽灵浮层',
              onClose: () => {},
            })
          : null,
        vue.h(
          Drawer,
          {
            open: state.drawerOpen,
            label: '抽屉标签',
            onClose: () => {
              state.closes += 1;
              state.drawerOpen = false;
            },
            beforeClose: () => {
              state.beforeCalls += 1;
              return state.allowClose;
            },
          },
          () => [vue.h('button', { 'data-inner': 'drawer-first' }, '抽屉内按钮')],
        ),
        vue.h(
          Button,
          {
            'data-trigger': 'confirm',
            onClick: () => {
              state.confirmOpen = true;
            },
          },
          () => '打开二次确认',
        ),
        vue.h(ConfirmDialog, {
          open: state.confirmOpen,
          title: '删除标注？',
          hint: '该标注会从 4 部影片上移除，且不可撤销。',
          confirmLabel: '确认删除',
          cancelLabel: '取消',
          loading: state.confirmLoading,
          busyLabel: '处理中…',
          onConfirm: () => {
            state.confirmCalls += 1;
            state.confirmOpen = false;
          },
          onCancel: () => {
            state.cancelCalls += 1;
            state.confirmOpen = false;
          },
        }),
      ]),
  });
  app.mount(appRoot);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { mounted: true };
}, WEB_UI);

check(mounted.mounted, 'overlay.mount');

/** 等对话框数量到达期望值（替代固定 timeout：重负载下入场/退场动画会超时）。 */
const waitDialogs = async (expected) => {
  await page.waitForFunction(
    (count) => document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === count,
    expected,
    { timeout: 5000 },
  );
  await page.waitForTimeout(120);
};

const readDialog = () =>
  page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    const id = dialog?.getAttribute('aria-labelledby');
    const describeId = dialog?.getAttribute('aria-describedby');
    const appEl = document.getElementById('app');
    const buttons = dialog ? [...dialog.querySelectorAll('button')] : [];
    const style = dialog ? getComputedStyle(dialog) : null;
    return {
      exists: dialog !== null,
      tag: dialog?.tagName.toLowerCase() ?? null,
      ariaModal: dialog?.getAttribute('aria-modal') ?? null,
      ariaLabel: dialog?.getAttribute('aria-label') ?? null,
      titleText: id ? (document.getElementById(id)?.textContent?.trim() ?? null) : null,
      descriptionText: describeId
        ? (document.getElementById(describeId)?.textContent?.trim() ?? null)
        : null,
      appInert: appEl?.hasAttribute('inert') ?? null,
      bodyOverflow: document.body.style.overflow,
      focusInside: dialog ? dialog.contains(document.activeElement) : null,
      focusTag: document.activeElement?.tagName?.toLowerCase() ?? null,
      buttons: buttons.length,
      maxHeight: style?.maxHeight ?? null,
      overflowY: style?.overflowY ?? null,
      panelHeight: dialog ? Math.round(dialog.getBoundingClientRect().height) : null,
      viewportHeight: window.innerHeight,
      bg: style?.backgroundColor ?? null,
      radius: style?.borderTopLeftRadius ?? null,
    };
  });

const readDrawer = () =>
  page.evaluate(() => {
    const drawer = document.querySelector('aside[role="dialog"]');
    const style = drawer ? getComputedStyle(drawer) : null;
    const rect = drawer?.getBoundingClientRect();
    return {
      exists: drawer !== null,
      ariaModal: drawer?.getAttribute('aria-modal') ?? null,
      ariaLabel: drawer?.getAttribute('aria-label') ?? null,
      rightAligned: rect ? Math.abs(rect.right - window.innerWidth) <= 1 : null,
      width: rect ? Math.round(rect.width) : null,
      focusInside: drawer ? drawer.contains(document.activeElement) : null,
      overflowY: style?.overflowY ?? null,
      appInert: document.getElementById('app')?.hasAttribute('inert') ?? null,
      bodyOverflow: document.body.style.overflow,
    };
  });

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
await page.locator('[data-trigger="drawer"]').click();
await waitDialogs(1);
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

// ── I. 稳定性 ─────────────────────────────────────────────
check(consoleErrors.length === 0, 'overlay.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
