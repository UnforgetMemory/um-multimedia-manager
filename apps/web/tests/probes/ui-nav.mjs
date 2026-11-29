/**
 * UiNav 实测：选中/未选中 hover/焦点三态、data-view、aria-current、roving tabindex 键盘语义、
 * 焦点环 2px 品牌、dark 反转配色、UA 默认样式（无 preflight）。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-nav.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173
 */
import { chromium } from 'playwright';
import { setTheme } from './helpers/theme.mjs';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Nav = (await import(`/@fs/${webUi}/nav/Nav.vue`)).default;

  const state = vue.reactive({ model: 'wall', updates: [] });
  window.__navState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-wrap:wrap;gap:18px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const items = [
    { value: 'wall', label: '记录墙' },
    { value: 'records', label: '记录镜像' },
    { value: 'options', label: '设置' },
  ];
  const app = vue.createApp({
    setup() {
      return () =>
        vue.h('div', { style: 'display:contents' }, [
          vue.h(
            'div',
            { 'data-probe': 'nav', style: 'width:360px' },
            vue.h(Nav, {
              modelValue: state.model,
              'onUpdate:modelValue': (value) => {
                state.model = value;
                state.updates.push(value);
              },
              items,
              label: '视图切换',
              itemDataKey: 'view',
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'nav-sm', style: 'width:300px' },
            vue.h(Nav, {
              modelValue: 'wall',
              'onUpdate:modelValue': () => {},
              items,
              size: 'sm',
            }),
          ),
        ]);
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { vueUrl, buttons: root.querySelectorAll('button').length };
}, WEB_UI);
check(mounted.buttons === 6, 'probe.mount', JSON.stringify(mounted));

const read = () =>
  page.evaluate(() => {
    const nav = document.querySelector('[data-probe="nav"] nav');
    const buttons = [...nav.querySelectorAll('button')];
    const snap = (el) => {
      const s = getComputedStyle(el);
      return {
        text: el.textContent.trim(),
        bg: s.backgroundColor,
        color: s.color,
        font: s.fontFamily,
        borderWidth: s.borderTopWidth,
        borderStyle: s.borderTopStyle,
        radius: s.borderTopLeftRadius,
        tabIndex: el.tabIndex,
        ariaCurrent: el.getAttribute('aria-current'),
        dataView: el.getAttribute('data-view'),
        outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
        transition: s.transitionProperty,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
      };
    };
    return {
      tag: nav.tagName.toLowerCase(),
      label: nav.getAttribute('aria-label'),
      buttons: buttons.map(snap),
      activeText: document.activeElement?.textContent?.trim() ?? '',
      activeTag: document.activeElement?.tagName?.toLowerCase() ?? '',
      updates: [...window.__navState.updates],
      model: window.__navState.model,
      bodyFont: getComputedStyle(document.body).fontFamily,
    };
  });

/* ---------------- 1. 语义/结构 ---------------- */
let row = await read();
check(row.tag === 'nav', 'nav.semantics.nav', row.tag);
check(row.label === '视图切换', 'nav.aria-label', String(row.label));
check(row.buttons.length === 3, 'nav.items', String(row.buttons.length));
check(
  row.buttons.map((b) => b.dataView).join(',') === 'wall,records,options',
  'nav.data-view',
  JSON.stringify(row.buttons.map((b) => b.dataView)),
);

/* ---------------- 2. 选中/未选中配色 ---------------- */
const [wall, records, options] = row.buttons;
check(wall.ariaCurrent === 'page', 'nav.selected.aria-current', String(wall.ariaCurrent));
check(
  records.ariaCurrent === null && options.ariaCurrent === null,
  'nav.unselected.aria-current',
  JSON.stringify([records.ariaCurrent, options.ariaCurrent]),
);
check(wall.bg === 'rgb(28, 28, 30)', 'nav.selected.bg', wall.bg);
check(wall.color === 'rgb(242, 242, 247)', 'nav.selected.color', wall.color);
check(wall.fontWeight === '600', 'nav.selected.weight', wall.fontWeight);
check(records.bg === 'rgba(0, 0, 0, 0)', 'nav.unselected.bg', records.bg);
check(records.color === 'rgb(72, 72, 74)', 'nav.unselected.color', records.color);

/* ---------------- 3. hover 未选中 ---------------- */
await page.locator('[data-probe="nav"] nav button', { hasText: '记录镜像' }).hover();
await page.waitForTimeout(260);
row = await read();
check(
  row.buttons[1].color === 'rgb(28, 28, 30)',
  'nav.hover.color',
  `${records.color}→${row.buttons[1].color}`,
);
await page.mouse.move(5, 5);
await page.waitForTimeout(160);

/* ---------------- 4. roving tabindex + 焦点环 ---------------- */
await page.keyboard.press('Tab');
await page.evaluate(() => document.querySelector('[data-probe="nav"] nav button').focus());
row = await read();
check(row.activeText === '记录墙', 'nav.focus.initial', row.activeText);
check(
  row.buttons.map((b) => b.tabIndex).join(',') === '0,-1,-1',
  'nav.tabindex.initial',
  JSON.stringify(row.buttons.map((b) => b.tabIndex)),
);
const focusRing = row.buttons[0].outline;
check(focusRing === 'solid 2px rgb(0, 98, 204) 2px', 'nav.focus.ring', focusRing);
check(
  !/(outline|all)/.test(row.buttons[0].transition),
  'nav.focus.transition',
  row.buttons[0].transition,
);

/* ---------------- 5. 方向键只移焦点，不激活 ---------------- */
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(120);
row = await read();
check(row.activeText === '记录镜像', 'nav.arrow.focus', row.activeText);
check(
  row.buttons.map((b) => b.tabIndex).join(',') === '-1,0,-1',
  'nav.arrow.tabindex',
  JSON.stringify(row.buttons.map((b) => b.tabIndex)),
);
check(
  row.model === 'wall' && row.updates.length === 0,
  'nav.arrow.no-activate',
  JSON.stringify({ model: row.model, updates: row.updates }),
);
check(
  row.buttons[0].ariaCurrent === 'page',
  'nav.arrow.aria-current-stays',
  row.buttons[0].ariaCurrent,
);
check(row.buttons[1].outline.startsWith('solid 2px'), 'nav.arrow.ring', row.buttons[1].outline);

/* ---------------- 6. Enter 激活 ---------------- */
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
row = await read();
check(
  row.model === 'records' && row.updates.join(',') === 'records',
  'nav.enter.activate',
  JSON.stringify({ model: row.model, updates: row.updates }),
);
check(
  row.buttons[1].ariaCurrent === 'page' && row.buttons[0].ariaCurrent === null,
  'nav.enter.aria-current',
  JSON.stringify(row.buttons.map((b) => b.ariaCurrent)),
);

/* ---------------- 7. 方向键 + Space 激活 ---------------- */
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(100);
check((await read()).activeText === '设置', 'nav.arrow.second', (await read()).activeText);
await page.keyboard.press('Space');
await page.waitForTimeout(150);
row = await read();
check(
  row.model === 'options' && row.updates.join(',') === 'records,options',
  'nav.space.activate',
  JSON.stringify({ model: row.model, updates: row.updates }),
);

/* ---------------- 8. Home / End ---------------- */
await page.keyboard.press('Home');
await page.waitForTimeout(100);
row = await read();
check(row.activeText === '记录墙', 'nav.home', row.activeText);
await page.keyboard.press('End');
await page.waitForTimeout(100);
row = await read();
check(row.activeText === '设置', 'nav.end', row.activeText);
check(
  row.updates.join(',') === 'records,options',
  'nav.home-end.no-activate',
  row.updates.join(','),
);

/* ---------------- 9. UA / 尺寸 ---------------- */
check(
  row.buttons.every((b) => b.font === row.bodyFont && !/Arial/i.test(b.font)),
  'nav.font.inherit',
  row.buttons[0].font,
);
check(
  row.buttons.every(
    (b) => b.borderWidth === '0px' && b.borderStyle !== 'outset' && b.borderStyle !== 'inset',
  ),
  'nav.border.explicit',
  JSON.stringify(row.buttons.map((b) => `${b.borderWidth}/${b.borderStyle}`)),
);
const sizes = await page.evaluate(() => {
  const md = getComputedStyle(document.querySelector('[data-probe="nav"] nav button'));
  const sm = getComputedStyle(document.querySelector('[data-probe="nav-sm"] nav button'));
  return { md: md.fontSize, sm: sm.fontSize };
});
check(sizes.md === '13px' && sizes.sm === '12px', 'nav.size', JSON.stringify(sizes));

/* ---------------- 10. dark 配色反转 ---------------- */
// 等过渡真正结束（Web Animations 判据）
await setTheme(page, 'dark', () => null);
row = await read();
check(row.buttons[2].bg === 'rgb(255, 255, 255)', 'nav.dark.selected.bg', row.buttons[2].bg);
check(row.buttons[2].color === 'rgb(0, 0, 0)', 'nav.dark.selected.color', row.buttons[2].color);
check(
  row.buttons[0].color === 'rgb(199, 199, 204)',
  'nav.dark.unselected.color',
  row.buttons[0].color,
);
await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

console.log(
  JSON.stringify(
    {
      light: {
        selected: { bg: wall.bg, color: wall.color },
        unselected: { bg: records.bg, color: records.color },
      },
      dark: {
        selected: { bg: row.buttons[2].bg, color: row.buttons[2].color },
        unselected: { color: row.buttons[0].color },
      },
      focusRing,
      transition: row.buttons[0].transition,
      sizes,
      updates: row.updates,
      passes: passes.length,
      failures: failures.length,
    },
    null,
    2,
  ),
);
if (consoleErrors.length) console.log('console errors:', JSON.stringify(consoleErrors.slice(0, 5)));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
