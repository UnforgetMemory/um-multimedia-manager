/**
 * UiSwitch 实测：`role="switch"` + `aria-checked` 语义、鼠标/键盘切换、禁用不响应、
 * 两档几何（md 44×24 / sm 36×20）、选中态品牌底与滑块位移、surface 滑块、胶囊圆角、
 * dark 主题翻转、无 console/page 错误。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-switch.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { setTheme } from './helpers/theme.mjs';
import { fileURLToPath } from 'node:url';

const WEB_UI = fileURLToPath(new URL('../../../../packages/web-ui/src', import.meta.url));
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
const pageErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => pageErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Switch = (await import(`/@fs/${webUi}/switch/Switch.vue`)).default;

  const state = vue.reactive({ value: false, disabled: true });
  window.__switchState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;gap:16px;align-items:center;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const options = { 'onUpdate:modelValue': (value) => (state.value = value) };
  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;gap:16px;align-items:center' }, [
          vue.h(Switch, { modelValue: state.value, ...options, 'aria-label': '开关' }),
          vue.h(Switch, { modelValue: true, 'aria-label': '已开启' }),
          vue.h(Switch, {
            modelValue: state.disabled,
            'aria-label': '禁用开',
            disabled: true,
            ...options,
          }),
          vue.h(Switch, { modelValue: true, size: 'sm', 'aria-label': '小尺寸' }),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { switches: root.querySelectorAll('[role="switch"]').length };
}, WEB_UI);

check(mounted.switches === 4, 'switch.mount', String(mounted.switches));

const read = () =>
  page.evaluate(() => {
    const root = document.querySelector('#ui-probe');
    const nodes = [...root.querySelectorAll('[role="switch"]')];
    const thumbOf = (node) => node.querySelector('span[aria-hidden="true"]');
    const style = (el) => (el ? getComputedStyle(el) : null);
    const box = (node) => {
      const rect = node.getBoundingClientRect();
      return { w: Math.round(rect.width), h: Math.round(rect.height) };
    };
    // token 归一：把 var(--ui-*) 临时挂到元素上取 computed 值
    const token = (name) => {
      const el = document.createElement('span');
      el.style.backgroundColor = `var(${name})`;
      document.body.appendChild(el);
      const value = getComputedStyle(el).backgroundColor;
      el.remove();
      return value;
    };
    return {
      roles: nodes.map((node) => node.getAttribute('role')),
      checked: nodes.map((node) => node.getAttribute('aria-checked')),
      disabled: nodes.map((node) => node.hasAttribute('disabled')),
      md: box(nodes[0]),
      sm: box(nodes[3]),
      offBg: style(nodes[0]).backgroundColor,
      onBg: style(nodes[1]).backgroundColor,
      thumbBg: style(thumbOf(nodes[1])).backgroundColor,
      radius: Number.parseFloat(style(nodes[1]).borderTopLeftRadius),
      // Tailwind v4 的 translate-x-* 写入 `translate` 属性（不是 transform matrix）。
      thumbTranslate: [...nodes].map((node) => {
        const thumb = thumbOf(node);
        const computed = style(thumb);
        const translate = computed.translate;
        if (translate && translate !== 'none') return Math.round(Number.parseFloat(translate));
        const matrix = computed.transform;
        if (matrix === 'none') return 0;
        const parts = matrix.match(/matrix\(([^)]+)\)/);
        return parts ? Math.round(Number(parts[1].split(',')[4])) : 0;
      }),
      brand: token('--ui-brand'),
      surface: token('--ui-surface'),
      model: window.__switchState.value,
    };
  });

const base = await read();
check(
  base.roles.every((role) => role === 'switch'),
  'switch.role',
  JSON.stringify(base.roles),
);
check(base.checked[0] === 'false', 'switch.off.checked', String(base.checked[0]));
check(base.checked[1] === 'true', 'switch.on.checked', String(base.checked[1]));
check(base.disabled[2] === true, 'switch.disabled.attr', String(base.disabled[2]));

// 鼠标切换：off → on（受控 model 与 aria 同步）
await page.locator('#ui-probe [role="switch"]').nth(0).click();
await page.waitForTimeout(120);
const clicked = await read();
check(clicked.model === true, 'switch.click.model', JSON.stringify(clicked.model));
check(clicked.checked[0] === 'true', 'switch.click.aria', String(clicked.checked[0]));

// 键盘 Space 再切回
await page.locator('#ui-probe [role="switch"]').nth(0).focus();
await page.keyboard.press('Space');
await page.waitForTimeout(120);
const keyed = await read();
check(keyed.model === false, 'switch.keyboard.space', JSON.stringify(keyed.model));

// 禁用点击不改 aria
await page.locator('#ui-probe [role="switch"]').nth(2).click({ force: true });
await page.waitForTimeout(120);
const disabledClick = await read();
check(
  disabledClick.checked[2] === 'true',
  'switch.disabled.noop',
  String(disabledClick.checked[2]),
);

// 几何与选中风格
check(base.md.w === 44 && base.md.h === 24, 'switch.md.size', JSON.stringify(base.md));
check(base.sm.w === 36 && base.sm.h === 20, 'switch.sm.size', JSON.stringify(base.sm));
check(base.onBg !== base.offBg, 'switch.on.off.distinct', `${base.onBg} vs ${base.offBg}`);
check(base.onBg === base.brand, 'switch.on.brand', `${base.onBg} vs ${base.brand}`);
check(base.thumbBg === base.surface, 'switch.thumb.surface', `${base.thumbBg} vs ${base.surface}`);
check(base.radius > 100, 'switch.pill.radius', String(base.radius));
check(
  base.thumbTranslate[1] > base.thumbTranslate[0],
  'switch.thumb.travel',
  JSON.stringify(base.thumbTranslate),
);

// dark 翻转
const light = { on: base.onBg, off: base.offBg };
// 等令牌**真的**切到暗色（固定 160ms 在慢机器上会读到过渡前的值，造成同值比较的假红）
const dark = await setTheme(page, 'dark', read);
check(dark.onBg !== light.on, 'switch.dark.on', `${dark.onBg} vs ${light.on}`);
check(dark.offBg !== light.off, 'switch.dark.off', `${dark.offBg} vs ${light.off}`);
await setTheme(page, 'light', read);

await page.screenshot({ path: SHOTS + 'ui-switch.png' });
check(consoleErrors.length === 0, 'switch.console', JSON.stringify(consoleErrors));
check(pageErrors.length === 0, 'switch.pageerror', JSON.stringify(pageErrors));

console.log(
  JSON.stringify(
    {
      probe: 'ui-switch',
      summary: { passes: passes.length, failures: failures.length },
      failures,
    },
    null,
    2,
  ),
);
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
