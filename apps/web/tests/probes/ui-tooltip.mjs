/**
 * UiTooltip 实测：hover/focus 显示；Escape 关闭且不移动焦点；指针可移入气泡（WCAG 1.4.13）；
 * 上/下翻转与水平夹取；top-layer popover 不被容器裁切；token 化外观（bg=ink / text=page /
 * radius-popover / text-ui-small）；`describedby` 两态（默认不挂、补充信息挂 aria-describedby）；
 * dark 主题翻转；0 console/page 错误。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-tooltip.mjs）
 * 前置：dev server（UMM_WEB_URL 可覆盖，默认 127.0.0.1:5173）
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

await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Tooltip = (await import(`/@fs/${webUi}/tooltip/Tooltip.vue`)).default;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:fixed;inset:0;z-index:2147483000;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const btn = (id, text, extra = {}) =>
    vue.h('button', { id, type: 'button', class: 'ui-probe-btn', ...extra }, text);
  const slot = (child) => () => child;

  vue
    .createApp({
      render: () =>
        vue.h('div', {}, [
          vue.h('div', { style: 'position:absolute;left:45%;top:52%' }, [
            vue.h(
              Tooltip,
              { label: '关闭详情', delay: 40, placement: 'top' },
              { default: slot(btn('t1', '×', { 'aria-label': '关闭详情' })) },
            ),
          ]),
          vue.h('div', { style: 'position:absolute;left:45%;top:2px' }, [
            vue.h(
              Tooltip,
              { label: '靠近顶部应翻转到下方', delay: 40, placement: 'top' },
              { default: slot(btn('t2', '顶部', { 'aria-label': '顶部触发器' })) },
            ),
          ]),
          vue.h('div', { style: 'position:absolute;right:2px;top:50%' }, [
            vue.h(
              Tooltip,
              { label: '快捷键：n', delay: 40, describedby: true },
              { default: slot(btn('t3', '＋ 新建影片')) },
            ),
          ]),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}, WEB_UI);

const read = () =>
  page.evaluate(() => {
    const root = document.querySelector('#ui-probe');
    const tooltips = [...root.querySelectorAll('[role="tooltip"]')];
    const byId = (id) => document.getElementById(id);
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        left: Math.round(r.left),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    const token = (name) => {
      const el = document.createElement('span');
      el.style.backgroundColor = `var(${name})`;
      document.body.appendChild(el);
      const value = getComputedStyle(el).backgroundColor;
      el.remove();
      return value;
    };
    const t1Tooltip = tooltips.find((el) => el.textContent.includes('关闭详情'));
    const t2Tooltip = tooltips.find((el) => el.textContent.includes('靠近顶部'));
    const t3Tooltip = tooltips.find((el) => el.textContent.includes('快捷键'));
    const button = (id) => byId(id);
    const styleOf = (el) => (el ? getComputedStyle(el) : null);
    return {
      count: tooltips.length,
      roles: tooltips.map((el) => el.getAttribute('role')),
      openFlags: tooltips.map((el) => el.matches(':popover-open')),
      slotChildCount: root.querySelectorAll('.ui-probe-btn').length,
      t1: {
        open: t1Tooltip?.matches(':popover-open') ?? false,
        rect: t1Tooltip ? rect(t1Tooltip) : null,
        text: t1Tooltip?.textContent.trim() ?? '',
        describedby: button('t1')?.getAttribute('aria-describedby') ?? null,
        triggerRect: button('t1') ? rect(button('t1')) : null,
        bg: styleOf(t1Tooltip)?.backgroundColor ?? '',
        color: styleOf(t1Tooltip)?.color ?? '',
        radius: Number.parseFloat(styleOf(t1Tooltip)?.borderTopLeftRadius ?? '0'),
        fontSize: Number.parseFloat(styleOf(t1Tooltip)?.fontSize ?? '0'),
      },
      t2: {
        rect: t2Tooltip ? rect(t2Tooltip) : null,
        triggerRect: button('t2') ? rect(button('t2')) : null,
      },
      t3: {
        describedby: button('t3')?.getAttribute('aria-describedby') ?? null,
        tooltipId: t3Tooltip?.id ?? null,
        rect: t3Tooltip ? rect(t3Tooltip) : null,
        open: t3Tooltip?.matches(':popover-open') ?? false,
        display: t3Tooltip ? getComputedStyle(t3Tooltip).display : '',
      },
      ink: token('--ui-ink'),
      page: token('--ui-page'),
      active: document.activeElement?.id ?? '',
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });

/** 按气泡文案定位（三个触发器各自的气泡必须分别等待，不能只看「第一个 tooltip」）。 */
const waitVisible = (text) =>
  page.waitForFunction(
    (needle) => {
      const el = [...document.querySelectorAll('#ui-probe [role="tooltip"]')].find((node) =>
        node.textContent.includes(needle),
      );
      return !!el && el.matches(':popover-open') === true;
    },
    text,
    { timeout: 3000 },
  );
const waitHidden = (text) =>
  page.waitForFunction(
    (needle) => {
      const el = [...document.querySelectorAll('#ui-probe [role="tooltip"]')].find((node) =>
        node.textContent.includes(needle),
      );
      return !el || el.matches(':popover-open') !== true;
    },
    text,
    { timeout: 3000 },
  );

const base = await read();
check(base.count === 3, 'tooltip.mount', String(base.count));
check(base.slotChildCount === 3, 'tooltip.slot.passthrough', String(base.slotChildCount));
check(
  base.roles.every((role) => role === 'tooltip'),
  'tooltip.role',
  JSON.stringify(base.roles),
);
check(
  base.openFlags.every((flag) => flag === false),
  'tooltip.closed.bydefault',
  JSON.stringify(base.openFlags),
);

// hover → 延迟后显示；内容/位置/token 外观
await page.hover('#t1');
await waitVisible('关闭详情');
const hovered = await read();
check(hovered.t1.open === true, 'tooltip.hover.open', String(hovered.t1.open));
check(hovered.t1.text === '关闭详情', 'tooltip.hover.text', hovered.t1.text);
check(
  hovered.t1.describedby === null,
  'tooltip.aria.notdescribedby.default',
  String(hovered.t1.describedby),
);
check(
  hovered.t1.rect !== null &&
    hovered.t1.triggerRect !== null &&
    hovered.t1.rect.bottom <= hovered.t1.triggerRect.top,
  'tooltip.placement.top',
  JSON.stringify({ tip: hovered.t1.rect, trigger: hovered.t1.triggerRect }),
);
check(hovered.t1.bg === hovered.ink, 'tooltip.color.bg.ink', `${hovered.t1.bg} vs ${hovered.ink}`);
check(
  hovered.t1.color === hovered.page,
  'tooltip.color.text.page',
  `${hovered.t1.color} vs ${hovered.page}`,
);
check(Math.round(hovered.t1.radius) === 12, 'tooltip.radius.popover', String(hovered.t1.radius));
check(hovered.t1.fontSize === 12, 'tooltip.font.small', String(hovered.t1.fontSize));

// 可悬停（WCAG 1.4.13 hoverable）：指针移到气泡上，超过离开宽限仍保持
await page.mouse.move(
  hovered.t1.rect.left + hovered.t1.rect.width / 2,
  hovered.t1.rect.top + hovered.t1.rect.height / 2,
);
await page.waitForTimeout(220);
const hoveredOnTip = await read();
check(hoveredOnTip.t1.open === true, 'tooltip.hoverable', String(hoveredOnTip.t1.open));

// 离开 → 隐藏
await page.mouse.move(4, 4);
await waitHidden('关闭详情');
const left = await read();
check(left.t1.open === false, 'tooltip.leave.hide', String(left.t1.open));

// 键盘 focus 立即显示；Escape 关闭且焦点不移动
await page.focus('#t1');
await waitVisible('关闭详情');
const focused = await read();
check(focused.t1.open === true, 'tooltip.focus.open', String(focused.t1.open));
await page.keyboard.press('Escape');
await waitHidden('关闭详情');
const escaped = await read();
check(escaped.active === 't1', 'tooltip.escape.keeps.focus', escaped.active);

// blur → 隐藏（先把焦点移到别处，再回到 t1；对已聚焦元素重复 focus 不触发 focusin）
await page.focus('#t2');
await page.focus('#t1');
await waitVisible('关闭详情');
await page.focus('#t2');
await waitHidden('关闭详情');
const blurred = await read();
check(blurred.t1.open === false, 'tooltip.blur.hide', String(blurred.t1.open));

// 顶部触发器：放不下 → 翻转到下方
await page.hover('#t2');
await waitVisible('靠近顶部');
const flipped = await read();
check(
  flipped.t2.rect !== null &&
    flipped.t2.triggerRect !== null &&
    flipped.t2.rect.top >= flipped.t2.triggerRect.bottom,
  'tooltip.placement.flip.bottom',
  JSON.stringify({ tip: flipped.t2.rect, trigger: flipped.t2.triggerRect }),
);
await page.mouse.move(4, 4);
await waitHidden('关闭详情');

// 右缘触发器：水平夹取在视口内 + describedby 接线
await page.hover('#t3');
await waitVisible('快捷键');
const clamped = await read();
check(
  clamped.t3.open === true &&
    clamped.t3.rect !== null &&
    clamped.t3.rect.left >= 8 &&
    clamped.t3.rect.right <= clamped.viewport.width - 8,
  'tooltip.clamp.horizontal',
  JSON.stringify(clamped.t3),
);
check(
  clamped.t3.describedby !== null &&
    clamped.t3.tooltipId !== null &&
    clamped.t3.describedby.includes(clamped.t3.tooltipId),
  'tooltip.aria.describedby',
  String(clamped.t3.describedby) + ' vs ' + String(clamped.t3.tooltipId),
);
await page.mouse.move(4, 4);
await waitHidden('快捷键');

// dark 主题：颜色令牌翻转
const lightInk = hovered.t1.bg;
await setTheme(page, 'dark', () => read().then((state) => state.ink));
await page.hover('#t1');
await waitVisible('关闭详情');
const dark = await read();
check(dark.t1.open === true, 'tooltip.dark.open', String(dark.t1.open));
check(dark.t1.bg === dark.ink, 'tooltip.dark.bg.ink', `${dark.t1.bg} vs ${dark.ink}`);
check(dark.t1.bg !== lightInk, 'tooltip.dark.changed', `${dark.t1.bg} vs ${lightInk}`);
await page.mouse.move(4, 4);
await setTheme(page, 'light', () => read().then((state) => state.ink));

await page.screenshot({ path: SHOTS + 'ui-tooltip.png' });
check(consoleErrors.length === 0, 'tooltip.console', JSON.stringify(consoleErrors));
check(pageErrors.length === 0, 'tooltip.pageerror', JSON.stringify(pageErrors));

console.log(
  JSON.stringify(
    {
      probe: 'ui-tooltip',
      summary: { passes: passes.length, failures: failures.length },
      failures,
    },
    null,
    2,
  ),
);
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
