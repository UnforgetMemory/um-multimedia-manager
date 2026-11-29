/**
 * UiIcon 实测：唯一内联 SVG 本体 —— viewBox / 尺寸刻度 / 描边厚度 / currentColor 继承 /
 * 装饰性（aria-hidden + focusable=false）/ 各图标形状数量 / 主题与强制色下的颜色跟随。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-icon.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173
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

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(200);

const ICONS = [
  'chevron-down',
  'check',
  'minus',
  'close',
  'search',
  'search-x',
  'warning',
  'info',
  'film',
  'lock',
];
const SHAPE_COUNTS = {
  'chevron-down': 1,
  check: 1,
  minus: 1,
  close: 2,
  search: 2,
  'search-x': 3,
  warning: 3,
  info: 3,
  film: 7,
  lock: 1,
};

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Icon = (await import(`/@fs/${webUi}/icon/Icon.vue`)).default;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-wrap:wrap;gap:16px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const names = [
    'chevron-down',
    'check',
    'minus',
    'close',
    'search',
    'search-x',
    'warning',
    'info',
    'film',
    'lock',
  ];
  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:14px' }, [
          vue.h(
            'div',
            { 'data-group': 'sizes', style: 'display:flex;align-items:center;gap:12px' },
            [12, 14, 16, 20, 28].map((size) =>
              vue.h(Icon, { 'data-size': String(size), name: 'check', size }),
            ),
          ),
          vue.h(
            'div',
            { 'data-group': 'names', style: 'display:flex;align-items:center;gap:12px' },
            names.map((name) => vue.h(Icon, { 'data-name': name, name, size: 16 })),
          ),
          vue.h('div', { 'data-group': 'large', style: 'display:flex;color:var(--ui-brand)' }, [
            vue.h(Icon, { 'data-large': 'decorative', name: 'film', size: 28, strokeWidth: 1.6 }),
          ]),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { count: root.querySelectorAll('svg').length };
}, WEB_UI);
check(mounted.count === 5 + ICONS.length + 1, 'icon.mount', String(mounted.count));

const read = () =>
  page.evaluate(() => {
    const probe = document.querySelector('#ui-probe');
    const style = (el) => getComputedStyle(el);
    const readSvg = (el) => ({
      tag: el.tagName.toLowerCase(),
      viewBox: el.getAttribute('viewBox'),
      width: el.getAttribute('width'),
      height: el.getAttribute('height'),
      stroke: el.getAttribute('stroke'),
      strokeWidth: el.getAttribute('stroke-width'),
      linecap: el.getAttribute('stroke-linecap'),
      linejoin: el.getAttribute('stroke-linejoin'),
      fill: el.getAttribute('fill'),
      ariaHidden: el.getAttribute('aria-hidden'),
      focusable: el.getAttribute('focusable'),
      computedWidth: Math.round(el.getBoundingClientRect().width),
      computedStroke: style(el).stroke,
      computedShrink: style(el).flexShrink,
      shapeCount: el.children.length,
    });
    return {
      tokens: {
        ink: (() => {
          const d = document.createElement('div');
          d.style.color = 'var(--ui-ink)';
          document.body.appendChild(d);
          const c = style(d).color;
          d.remove();
          return c;
        })(),
        brand: (() => {
          const d = document.createElement('div');
          d.style.color = 'var(--ui-brand)';
          document.body.appendChild(d);
          const c = style(d).color;
          d.remove();
          return c;
        })(),
      },
      sizes: [...probe.querySelectorAll('[data-size]')].map((host) => ({
        size: host.getAttribute('data-size'),
        ...readSvg(host.tagName === 'svg' ? host : host.querySelector('svg')),
      })),
      names: [...probe.querySelectorAll('[data-name]')].map((host) => ({
        name: host.getAttribute('data-name'),
        ...readSvg(host.tagName === 'svg' ? host : host.querySelector('svg')),
      })),
      large: readSvg(probe.querySelector('[data-large="decorative"]')),
    };
  });

const data = await read();

// ── A. 结构契约（24 viewBox / 无填充 / currentColor）──────────
check(data.sizes.length === 5, 'icon.sizes.count', String(data.sizes.length));
check(
  data.sizes.every((item) => item.tag === 'svg' && item.viewBox === '0 0 24 24'),
  'icon.viewBox',
  JSON.stringify(data.sizes.map((item) => item.viewBox)),
);
check(
  data.sizes.every((item) => item.stroke === 'currentColor' && item.fill === 'none'),
  'icon.currentColor',
  JSON.stringify(data.sizes.map((item) => [item.stroke, item.fill])),
);
check(
  data.sizes.every((item) => item.linecap === 'round' && item.linejoin === 'round'),
  'icon.linecaps',
  JSON.stringify(data.sizes.map((item) => [item.linecap, item.linejoin])),
);

// ── B. 尺寸刻度 12/14/16/20/28 ───────────────────────────────
check(
  JSON.stringify(data.sizes.map((item) => item.size)) ===
    JSON.stringify(['12', '14', '16', '20', '28']),
  'icon.size-scale-attr',
  JSON.stringify(data.sizes.map((item) => item.size)),
);
check(
  JSON.stringify(data.sizes.map((item) => item.computedWidth)) ===
    JSON.stringify([12, 14, 16, 20, 28]),
  'icon.size-scale-rendered',
  JSON.stringify(data.sizes.map((item) => item.computedWidth)),
);

// ── C. 描边厚度：默认 2，大型装饰 1.6 ────────────────────────
check(
  data.sizes.every((item) => item.strokeWidth === '2'),
  'icon.stroke-default',
  JSON.stringify(data.sizes.map((item) => item.strokeWidth)),
);
check(data.large.strokeWidth === '1.6', 'icon.stroke-decorative', String(data.large.strokeWidth));

// ── D. 装饰性：aria-hidden + focusable=false + 不可聚焦 ───────
check(
  data.names.every((item) => item.ariaHidden === 'true'),
  'icon.aria-hidden',
  JSON.stringify(data.names.map((item) => item.ariaHidden)),
);
check(
  data.names.every((item) => item.focusable === 'false'),
  'icon.focusable-false',
  JSON.stringify(data.names.map((item) => item.focusable)),
);
const tabbable = await page.evaluate(
  () => [...document.querySelectorAll('#ui-probe svg')].filter((el) => el.tabIndex >= 0).length,
);
check(tabbable === 0, 'icon.not-tabbable', String(tabbable));

// ── E. 图标集合形状数量（防路径误删/合并）────────────────────
check(data.names.length === ICONS.length, 'icon.names.count', String(data.names.length));
check(
  data.names.every((item) => item.shapeCount === SHAPE_COUNTS[item.name]),
  'icon.shape-counts',
  JSON.stringify(data.names.map((item) => [item.name, item.shapeCount])),
);

// ── F. 颜色继承（currentColor 跟随文字色，深浅主题皆然）─────
check(
  data.sizes[0].computedStroke === data.tokens.ink,
  'icon.color-inherit-ink',
  `${data.sizes[0].computedStroke} vs ${data.tokens.ink}`,
);
check(
  data.large.computedStroke === data.tokens.brand,
  'icon.color-inherit-brand',
  `${data.large.computedStroke} vs ${data.tokens.brand}`,
);
check(data.sizes[0].computedShrink === '0', 'icon.shrink-0', data.sizes[0].computedShrink);

await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(260);
const dark = await read();
check(
  dark.sizes[0].computedStroke === dark.tokens.ink && dark.tokens.ink !== data.tokens.ink,
  'icon.dark-color-follows',
  `${dark.sizes[0].computedStroke} vs ${dark.tokens.ink}`,
);
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

check(consoleErrors.length === 0, 'icon.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
