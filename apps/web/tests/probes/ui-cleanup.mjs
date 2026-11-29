/**
 * 生命周期清理实测：反复开/关浮层与下拉、连推开/关 toast 之后，
 * `document` / `window` 上的监听器必须回到基线 —— 泄漏的监听器会叠加
 * 重复关闭逻辑（Escape 一次关多层、内存不释放），这类问题单看功能测试发现不了。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-cleanup.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const WEB_UI = fileURLToPath(new URL('../../../../packages/web-ui/src', import.meta.url));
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

/** 断言下拉展开态（气泡层由 Teleport 渲染，只看触发器 aria-expanded）。 */
async function expectSelectOpen(open) {
  const expanded = await page
    .locator('[data-probe="select"] [role="combobox"]')
    .getAttribute('aria-expanded', { timeout: 3000 });
  check(expanded === String(open), `cleanup.select.expanded-${open}`, String(expanded));
  await page.waitForTimeout(80);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

// 计数 window/document 上的 add/remove（区分 target+type，忽略 capture 差异）
await page.addInitScript(() => {
  const live = new Map();
  const keyOf = (target, type) => {
    const name = target === window ? 'window' : target === document ? 'document' : 'other';
    return `${name}#${type}`;
  };
  window.__listenerLive = live;
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  // 只统计 window/document：挂在普通元素上的监听器随元素回收（Vue 卸载时不会逐个 removeEventListener），
  // 把它们计入"泄漏"只会产生假阳性。真正会累积的是 window/document 级监听。
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (this === window || this === document) {
      live.set(keyOf(this, type), (live.get(keyOf(this, type)) ?? 0) + 1);
    }
    return add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    if (this === window || this === document) {
      live.set(keyOf(this, type), (live.get(keyOf(this, type)) ?? 0) - 1);
    }
    return remove.call(this, type, listener, options);
  };
});

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const mountProbe = async () => {
  const mounted = await page.evaluate(async (webUi) => {
    const vueUrl = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
    const vue = await import(vueUrl);
    const Dialog = (await import(`/@fs/${webUi}/dialog/Dialog.vue`)).default;
    const Select = (await import(`/@fs/${webUi}/select/Select.vue`)).default;
    const state = vue.reactive({
      dialogOpen: false,
      selectMounted: true,
      selectValue: 'a',
      toastCount: 0,
    });
    window.__cleanupState = state;
    const { pushToast, dismissToast, toasts } = await import(`/@fs/${webUi}/toast/use-toast.ts`);
    window.__cleanupToast = { pushToast, dismissToast, toasts };
    const overlayApi = await import(`/@fs/${webUi}/composables/use-overlay.ts`);
    window.__cleanupOverlay = overlayApi;

    const root = document.createElement('div');
    root.id = 'ui-probe';
    root.style.cssText =
      'position:relative;z-index:5;display:flex;flex-direction:column;gap:12px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
    document.body.appendChild(root);

    const app = vue.createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;gap:8px' }, [
          vue.h(
            Dialog,
            {
              open: state.dialogOpen,
              title: '清理测试',
              'onUpdate:open': () => {},
              onClose: () => {
                state.dialogOpen = false;
              },
            },
            () => '内容',
          ),
          state.selectMounted
            ? vue.h(Select, {
                modelValue: state.selectValue,
                'onUpdate:modelValue': (value) => {
                  state.selectValue = value;
                },
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                ],
                'data-probe': 'select',
              })
            : null,
        ]),
    });
    app.mount(root);
    window.__cleanupApp = app;
    return true;
  }, WEB_UI);
  return mounted;
};

await mountProbe();
await page.waitForTimeout(300);

const snapshot = () =>
  page.evaluate(() => {
    const out = {};
    for (const [key, value] of window.__listenerLive) out[key] = value;
    return out;
  });
const delta = (before, after, key) => (after[key] ?? 0) - (before[key] ?? 0);

const baseline = await snapshot();

// ── A. Dialog 开/关 ×5：只有一个 keydown 监听，必须成对增删 ─────────────
for (let i = 0; i < 5; i += 1) {
  await page.evaluate(() => {
    window.__cleanupState.dialogOpen = true;
  });
  await page.waitForTimeout(80);
  await page.evaluate(() => {
    window.__cleanupState.dialogOpen = false;
  });
  await page.waitForTimeout(80);
}
await page.waitForTimeout(150);
const afterDialogs = await snapshot();
check(
  delta(baseline, afterDialogs, 'document#keydown') === 0,
  'cleanup.dialog.keydown-balanced',
  String(delta(baseline, afterDialogs, 'document#keydown')),
);

// ── B. Select 开/关 ×5：pointerdown/resize/scroll 必须成对增删 ──────────
for (let i = 0; i < 5; i += 1) {
  await page.locator('[data-probe="select"] [role="combobox"]').click();
  await expectSelectOpen(true);
  await page.keyboard.press('Escape');
  await expectSelectOpen(false);
}
const afterSelects = await snapshot();
for (const key of ['document#pointerdown', 'window#resize', 'window#scroll']) {
  check(
    delta(baseline, afterSelects, key) === 0,
    `cleanup.select.${key.replace('#', '-')}-balanced`,
    String(delta(baseline, afterSelects, key)),
  );
}

// ── C. Select 展开时卸载：监听器也必须摘掉（onBeforeUnmount 路径） ─────
await page.locator('[data-probe="select"] [role="combobox"]').click();
await expectSelectOpen(true);
await page.evaluate(() => {
  window.__cleanupState.selectMounted = false;
});
await page.waitForTimeout(200);
const afterUnmount = await snapshot();
for (const key of ['document#pointerdown', 'window#resize', 'window#scroll']) {
  check(
    delta(baseline, afterUnmount, key) === 0,
    `cleanup.select.${key.replace('#', '-')}-after-unmount`,
    String(delta(baseline, afterUnmount, key)),
  );
}

// ── D. Toast 连推 3 条再全关：不留 pending timer / 空容器 ──────────────
await page.evaluate(() => {
  const { pushToast, dismissToast } = window.__cleanupToast;
  for (let i = 0; i < 3; i += 1) pushToast(`清理 toast ${i}`, { tone: 'info', duration: 6000 });
  window.__cleanupDismiss = dismissToast;
});
await page.waitForTimeout(120);
const toastCount = await page.evaluate(() => document.querySelectorAll('[data-toast-item]').length);
check(toastCount === 3, 'cleanup.toast.rendered', String(toastCount));
// 逐条点关闭：每次重新查询（批量句柄会在列表重渲染后失效 / 仅首个生效）
for (let guard = 0; guard < 6; guard += 1) {
  const remaining = await page.evaluate(
    () => document.querySelectorAll('[data-toast-item]').length,
  );
  if (remaining === 0) break;
  await page.evaluate(() => document.querySelector('[data-toast-item] button')?.click());
  await page.waitForTimeout(150);
}
await page.waitForTimeout(200);
const toastAfter = await page.evaluate(() => document.querySelectorAll('[data-toast-item]').length);
check(toastAfter === 0, 'cleanup.toast.dismissed', String(toastAfter));

// ── F. 全量归零棘轮：浮层计数 / 滚动锁 / toast 队列不得残留 ──
const residue = await page.evaluate(() => ({
  depth: window.__cleanupOverlay.overlayDepth.value,
  overflow: document.body.style.overflow,
  queue: window.__cleanupToast.toasts.value.length,
}));
check(residue.depth === 0, 'cleanup.overlay.depth-zero', String(residue.depth));
check(residue.overflow !== 'hidden', 'cleanup.overlay.scroll-unlocked', residue.overflow);
check(residue.queue === 0, 'cleanup.toast.queue-empty', String(residue.queue));

// ── E. 全部清理后监听器总账回到基线（允许 app 自身 ±0 波动） ────────────
const final = await snapshot();
const changed = Object.keys(final).filter((key) => delta(baseline, final, key) !== 0);
check(changed.length === 0, 'cleanup.listeners.net-zero', JSON.stringify(changed));

// ── G. 打开中卸载：overlay 必须随 onBeforeUnmount 释放（depth/滚动锁/浮层节点） ──
await page.evaluate(() => {
  window.__cleanupState.dialogOpen = true;
});
await page.waitForTimeout(140);
await page.evaluate(() => window.__cleanupApp.unmount());
await page.waitForTimeout(220);
const unmountResidue = await page.evaluate(() => ({
  depth: window.__cleanupOverlay.overlayDepth.value,
  overflow: document.body.style.overflow,
  dialogs: document.querySelectorAll('[role="dialog"]').length,
}));
check(
  unmountResidue.depth === 0,
  'cleanup.unmount-while-open.depth-zero',
  String(unmountResidue.depth),
);
check(
  unmountResidue.overflow !== 'hidden',
  'cleanup.unmount-while-open.scroll-unlocked',
  unmountResidue.overflow,
);
check(
  unmountResidue.dialogs === 0,
  'cleanup.unmount-while-open.dialog-gone',
  String(unmountResidue.dialogs),
);

check(consoleErrors.length === 0, 'cleanup.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
