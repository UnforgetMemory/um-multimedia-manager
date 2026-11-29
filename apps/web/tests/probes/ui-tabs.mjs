/**
 * UiTabs 实测：tablist/tab/tabpanel 语义、roving tabindex、auto/manual 两种激活模式、
 * 滑动指示器几何、焦点环 2px 品牌、dark 反转配色、UA 默认样式（无 preflight）。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-tabs.mjs）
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
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

// 两组探针：auto（默认）与 manual，同一页面并排挂载
const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Tabs = (await import(`/@fs/${webUi}/tabs/Tabs.vue`)).default;

  const state = vue.reactive({ autoModel: 'a', manualModel: 'a' });
  window.__tabsState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:20px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const items = [
    { value: 'a', label: '甲' },
    { value: 'b', label: '乙' },
    { value: 'c', label: '丙' },
  ];
  const panels = {};
  for (const prefix of ['auto', 'manual']) {
    for (const item of items) {
      panels[`${prefix}-${item.value}`] = () =>
        vue.h(
          'div',
          { 'data-panel-of': prefix, 'data-value': item.value },
          `${prefix} ${item.label}面板`,
        );
    }
  }

  const app = vue.createApp({
    render: () =>
      vue.h('div', { style: 'display:flex;flex-direction:column;gap:20px' }, [
        vue.h(
          Tabs,
          {
            modelValue: state.autoModel,
            'onUpdate:modelValue': (v) => {
              state.autoModel = v;
            },
            items,
            label: '自动激活探针',
            activation: 'auto',
          },
          panels,
        ),
        vue.h(
          Tabs,
          {
            modelValue: state.manualModel,
            'onUpdate:modelValue': (v) => {
              state.manualModel = v;
            },
            items,
            label: '手动激活探针',
            activation: 'manual',
          },
          panels,
        ),
      ]),
  });
  app.mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { groups: root.querySelectorAll('[role="tablist"]').length };
}, WEB_UI);

check(mounted.groups === 2, 'tabs.mount', `tablist 数量 ${mounted.groups}`);

// 指示器有 width/transform 过渡（--ui-dur-base）：几何断言必须等它稳定，否则量到中间帧
await page.waitForTimeout(360); // 等指示器动画结束

const read = (label) =>
  page.evaluate((ariaLabel) => {
    const tablist = [...document.querySelectorAll('[role="tablist"]')].find(
      (el) => el.getAttribute('aria-label') === ariaLabel,
    );
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const panels = [...document.querySelectorAll('[role="tabpanel"]')].filter((panel) =>
      tabs.some((tab) => tab.getAttribute('aria-controls') === panel.id),
    );
    const indicator = tablist.querySelector('span[aria-hidden="true"]');
    const selected = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
    const style = (el) => getComputedStyle(el);
    return {
      model: window.__tabsState[ariaLabel.includes('手动') ? 'manualModel' : 'autoModel'],
      tabLabels: tabs.map((tab) => tab.textContent.trim()),
      selectedIndex: tabs.indexOf(selected),
      tabindex: tabs.map((tab) => tab.getAttribute('tabindex')),
      focusedIndex: tabs.indexOf(document.activeElement),
      controls: tabs.map((tab) => tab.getAttribute('aria-controls')),
      panels: panels.map((panel) => ({
        hidden: style(panel).display === 'none' || panel.hidden,
        labelledby: panel.getAttribute('aria-labelledby'),
        id: panel.id,
      })),
      indicator: indicator
        ? {
            width: Math.round(indicator.getBoundingClientRect().width),
            selectedWidth: selected ? Math.round(selected.getBoundingClientRect().width) : null,
            height: Math.round(indicator.getBoundingClientRect().height),
            bg: style(indicator).backgroundColor,
          }
        : null,
      selectedColor: selected ? style(selected).color : null,
      unselectedColor: tabs.find((tab) => tab.getAttribute('aria-selected') === 'false')
        ? style(tabs.find((tab) => tab.getAttribute('aria-selected') === 'false')).color
        : null,
      tabFont: selected ? style(selected).fontFamily : null,
    };
  }, label);

// ── A. 静态语义 ──────────────────────────────────────────────
for (const label of ['自动激活探针', '手动激活探针']) {
  const state = await read(label);
  const prefix = label.includes('手动') ? 'manual' : 'auto';
  check(state.tabLabels.length === 3, `tabs.${prefix}.count`, state.tabLabels.join('/'));
  check(state.selectedIndex === 0, `tabs.${prefix}.selected`, String(state.selectedIndex));
  check(
    state.tabindex.filter((value) => value === '0').length === 1,
    `tabs.${prefix}.roving`,
    state.tabindex.join(','),
  );
  check(
    state.panels.filter((panel) => !panel.hidden).length === 1,
    `tabs.${prefix}.one-panel`,
    JSON.stringify(state.panels.map((panel) => panel.hidden)),
  );
  check(
    state.panels.every((panel) => state.controls.includes(panel.id)),
    `tabs.${prefix}.panel-controls`,
    '面板 id 与 aria-controls 对应',
  );
  check(
    state.panels.some((panel) => panel.labelledby !== null),
    `tabs.${prefix}.panel-labelledby`,
    '面板带 aria-labelledby',
  );
  check(
    state.indicator !== null &&
      state.indicator.width === state.indicator.selectedWidth &&
      state.indicator.height === 2,
    `tabs.${prefix}.indicator-geometry`,
    JSON.stringify(state.indicator),
  );
  check(
    state.indicator?.bg === 'rgb(0, 98, 204)',
    `tabs.${prefix}.indicator-brand`,
    String(state.indicator?.bg),
  );
  check(
    state.selectedColor === 'rgb(28, 28, 30)',
    `tabs.${prefix}.selected-ink`,
    String(state.selectedColor),
  );
  check(
    state.selectedColor !== state.unselectedColor,
    `tabs.${prefix}.selected-distinct`,
    `${state.selectedColor} vs ${state.unselectedColor}`,
  );
  check(
    state.tabFont?.includes('system-ui') || state.tabFont?.includes('Segoe'),
    `tabs.${prefix}.font-inherit`,
    String(state.tabFont),
  );
}

// ── B. 键盘：auto 直接激活 ───────────────────────────────────
await page.locator('[role="tablist"][aria-label="自动激活探针"] [role="tab"]').first().focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(220);
const autoRight = await read('自动激活探针');
check(autoRight.model === 'b', 'tabs.auto.arrow-activates', autoRight.model);
check(autoRight.focusedIndex === 1, 'tabs.auto.arrow-focus', String(autoRight.focusedIndex));
check(
  autoRight.tabindex[1] === '0' && autoRight.tabindex[0] === '-1',
  'tabs.auto.roving-follows',
  autoRight.tabindex.join(','),
);

await page.keyboard.press('End');
await page.waitForTimeout(220);
const autoEnd = await read('自动激活探针');
check(autoEnd.model === 'c', 'tabs.auto.end', autoEnd.model);
await page.keyboard.press('Home');
await page.waitForTimeout(220);
const autoHome = await read('自动激活探针');
check(autoHome.model === 'a', 'tabs.auto.home', autoHome.model);
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(220);
const autoWrap = await read('自动激活探针');
check(autoWrap.model === 'c', 'tabs.auto.wrap', autoWrap.model);

// ── C. 键盘：manual 只移焦点，Enter/Space 才激活 ────────────
await page.locator('[role="tablist"][aria-label="手动激活探针"] [role="tab"]').first().focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(220);
const manualRight = await read('手动激活探针');
check(manualRight.model === 'a', 'tabs.manual.arrow-no-activate', manualRight.model);
check(manualRight.focusedIndex === 1, 'tabs.manual.arrow-focus', String(manualRight.focusedIndex));
check(
  manualRight.tabindex[1] === '0' && manualRight.tabindex[0] === '-1',
  'tabs.manual.roving-follows',
  manualRight.tabindex.join(','),
);
check(
  manualRight.selectedIndex === 0,
  'tabs.manual.selection-stays',
  String(manualRight.selectedIndex),
);

await page.keyboard.press('Enter');
await page.waitForTimeout(240);
const manualEnter = await read('手动激活探针');
check(manualEnter.model === 'b', 'tabs.manual.enter-activates', manualEnter.model);
check(
  manualEnter.selectedIndex === 1,
  'tabs.manual.enter-selected',
  String(manualEnter.selectedIndex),
);

await page.keyboard.press('End');
await page.waitForTimeout(220);
const manualEnd = await read('手动激活探针');
check(manualEnd.model === 'b', 'tabs.manual.end-no-activate', manualEnd.model);
check(manualEnd.focusedIndex === 2, 'tabs.manual.end-focus', String(manualEnd.focusedIndex));

await page.keyboard.press(' ');
await page.waitForTimeout(240);
const manualSpace = await read('手动激活探针');
check(manualSpace.model === 'c', 'tabs.manual.space-activates', manualSpace.model);
check(
  manualSpace.selectedIndex === 2,
  'tabs.manual.space-selected',
  String(manualSpace.selectedIndex),
);

// ── D. 点击切换 ──────────────────────────────────────────────
await page.locator('[role="tablist"][aria-label="自动激活探针"] [role="tab"]').nth(1).click();
await page.waitForTimeout(240);
const clicked = await read('自动激活探针');
check(clicked.model === 'b', 'tabs.click.activates', clicked.model);
check(clicked.panels.filter((panel) => !panel.hidden).length === 1, 'tabs.click.single-panel');

// ── E. 焦点环：2px 品牌 + offset ────────────────────────────
await page.locator('[role="tablist"][aria-label="自动激活探针"] [role="tab"]').nth(1).focus();
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(180);
const ring = await page.evaluate(() => {
  const tab = document.activeElement;
  if (!(tab instanceof HTMLElement) || tab.getAttribute('role') !== 'tab') return null;
  const style = getComputedStyle(tab);
  return {
    style: style.outlineStyle,
    width: style.outlineWidth,
    color: style.outlineColor,
    offset: style.outlineOffset,
  };
});
check(
  ring !== null &&
    ring.style === 'solid' &&
    ring.width === '2px' &&
    ring.color === 'rgb(0, 98, 204)',
  'tabs.focus-ring',
  JSON.stringify(ring),
);

// ── F. dark：选中/未选中配色仍可区分 ───────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await read('自动激活探针');
check(
  dark.selectedColor !== dark.unselectedColor,
  'tabs.dark.distinct',
  `${dark.selectedColor} vs ${dark.unselectedColor}`,
);
check(
  dark.selectedColor === 'rgb(255, 255, 255)',
  'tabs.dark.selected-ink',
  String(dark.selectedColor),
);
check(
  dark.indicator?.bg === 'rgb(74, 158, 255)',
  'tabs.dark.indicator-brand',
  String(dark.indicator?.bg),
);
await page.screenshot({
  path: `${SHOTS}/ui-tabs-dark.png`,
  clip: { x: 0, y: 0, width: 900, height: 380 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── G. 稳定性 ───────────────────────────────────────────────
check(consoleErrors.length === 0, 'tabs.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
