/**
 * 浮层探针实验台（ADR-072）：浏览器 / Dialog·Drawer·ConfirmDialog 夹具挂载 / 三个读取器。
 *
 * 原 `ui-overlay.mjs` 679 行（超 600 行尺寸门禁）。拆分沿用 ADR-067/071 的 checklist：
 * 机制下沉、断言留在探针、**拆完必须核对断言总数**。
 *
 * 注意：本文件在 `probes/helpers/`，相对 URL 比探针目录多退一级。
 */

import { createReporter } from './report.mjs';
import { startProbe, finishProbe, PROBE_PATHS } from './start-probe.mjs';

const WEB_UI = PROBE_PATHS.webUi;
const SHOTS = PROBE_PATHS.shots;

export const reporter = createReporter({ label: 'overlay-lab' });
export const { check } = reporter;

const { browser, page, consoleErrors } = await startProbe({
  width: 1200,
  height: 760,
  openGallery: false,
  settleMs: 300,
});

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

export { page, browser, consoleErrors, SHOTS, waitDialogs, readDialog, readDrawer };

/** 收口：断言控制台零错误 + 打印汇总 + 关浏览器并给出退出码。 */
export async function finish(id = 'overlay.console') {
  await finishProbe({ browser, consoleErrors, check, reporter, id });
}
