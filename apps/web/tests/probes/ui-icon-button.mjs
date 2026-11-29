/**
 * UiIconButton 实测：方形几何（30/36 与控件同高）、aria-label/title、ghost 与 secondary 两套配色、
 * hover/active 反馈、焦点环 2px 品牌、disabled 三件套、字体继承、dark 配色、点击事件。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-icon-button.mjs）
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
  if (ok) passes.push({ id });
  else {
    failures.push({ id, detail });
    console.log(`  FAIL  ${id}${detail ? ' — ' + detail : ''}`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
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
  const IconButton = (await import(`/@fs/${webUi}/icon-button/IconButton.vue`)).default;

  const state = vue.reactive({ clicks: 0 });
  window.__iconState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;align-items:center;gap:12px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;gap:12px;align-items:center' }, [
          vue.h(
            IconButton,
            {
              'data-kind': 'ghost-md',
              label: '关闭',
              onClick: () => {
                state.clicks += 1;
              },
            },
            () => vue.h('span', { 'aria-hidden': 'true' }, '×'),
          ),
          vue.h(IconButton, { 'data-kind': 'ghost-sm', label: '小号关闭', size: 'sm' }, () =>
            vue.h('span', { 'aria-hidden': 'true' }, '×'),
          ),
          vue.h(
            IconButton,
            { 'data-kind': 'secondary', label: '次级图标按钮', variant: 'secondary' },
            () => vue.h('span', { 'aria-hidden': 'true' }, '＋'),
          ),
          vue.h(
            IconButton,
            { 'data-kind': 'disabled', label: '禁用图标按钮', disabled: true },
            () => vue.h('span', { 'aria-hidden': 'true' }, '×'),
          ),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { buttons: root.querySelectorAll('button').length };
}, WEB_UI);

check(mounted.buttons === 4, 'iconbutton.mount', String(mounted.buttons));

const read = () =>
  page.evaluate(() => {
    const probe = document.querySelector('#ui-probe');
    const style = (el) => getComputedStyle(el);
    const token = (name) => {
      const div = document.createElement('div');
      div.style.color = `var(${name})`;
      document.body.appendChild(div);
      const color = style(div).color;
      div.remove();
      return color;
    };
    return {
      tokens: {
        muted: token('--ui-muted'),
        inkSoft: token('--ui-ink-soft'),
        ink: token('--ui-ink'),
        surface2: token('--ui-surface-2'),
        brand: token('--ui-brand'),
      },
      buttons: [...probe.querySelectorAll('[data-kind]')].map((host) => {
        const button = host.tagName === 'BUTTON' ? host : host.querySelector('button');
        const rect = button.getBoundingClientRect();
        const s = style(button);
        return {
          kind: host.getAttribute('data-kind'),
          tag: button.tagName.toLowerCase(),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          radius: s.borderTopLeftRadius,
          bg: s.backgroundColor,
          color: s.color,
          border: s.borderTopColor,
          font: s.fontFamily,
          ariaLabel: button.getAttribute('aria-label'),
          title: button.getAttribute('title'),
          disabled: button.disabled,
          cursor: s.cursor,
          pointerEvents: s.pointerEvents,
          opacity: s.opacity,
          outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
          glyphHidden: button.querySelector('span')?.getAttribute('aria-hidden') ?? null,
        };
      }),
      clicks: window.__iconState.clicks,
    };
  });

// ── A. 几何与语义 ──────────────────────────────────────────
const base = await read();
const byKind = (kind) => base.buttons.find((button) => button.kind === kind);
check(byKind('ghost-md')?.tag === 'button', 'iconbutton.tag', String(byKind('ghost-md')?.tag));
check(
  byKind('ghost-md')?.w === 36 && byKind('ghost-md')?.h === 36,
  'iconbutton.md-square',
  `${byKind('ghost-md')?.w}x${byKind('ghost-md')?.h}`,
);
check(
  byKind('ghost-sm')?.w === 30 && byKind('ghost-sm')?.h === 30,
  'iconbutton.sm-square',
  `${byKind('ghost-sm')?.w}x${byKind('ghost-sm')?.h}`,
);
check(
  byKind('ghost-md')?.radius === '10px',
  'iconbutton.radius',
  String(byKind('ghost-md')?.radius),
);
check(
  byKind('ghost-md')?.ariaLabel === '关闭',
  'iconbutton.aria-label',
  String(byKind('ghost-md')?.ariaLabel),
);
check(
  byKind('ghost-md')?.title === '关闭',
  'iconbutton.title-fallback',
  String(byKind('ghost-md')?.title),
);
check(
  byKind('ghost-md')?.glyphHidden === 'true',
  'iconbutton.glyph-decorative',
  String(byKind('ghost-md')?.glyphHidden),
);
check(
  byKind('ghost-md')?.font.includes('system-ui') || byKind('ghost-md')?.font.includes('Segoe'),
  'iconbutton.font-inherit',
  String(byKind('ghost-md')?.font),
);

// ── B. 两套配色 ───────────────────────────────────────────
check(
  byKind('ghost-md')?.bg === 'rgba(0, 0, 0, 0)',
  'iconbutton.ghost.transparent',
  String(byKind('ghost-md')?.bg),
);
check(
  byKind('ghost-md')?.color === base.tokens.inkSoft,
  'iconbutton.ghost.ink-soft',
  `${byKind('ghost-md')?.color} vs ${base.tokens.inkSoft}`,
);
check(
  byKind('secondary')?.bg === 'rgb(255, 255, 255)',
  'iconbutton.secondary.surface',
  String(byKind('secondary')?.bg),
);
check(
  byKind('secondary')?.color === base.tokens.ink,
  'iconbutton.secondary.ink',
  String(byKind('secondary')?.color),
);
check(
  byKind('secondary')?.border !== byKind('ghost-md')?.border,
  'iconbutton.secondary.border',
  `${byKind('secondary')?.border} vs ${byKind('ghost-md')?.border}`,
);
check(
  byKind('secondary')?.bg !== byKind('ghost-md')?.bg,
  'iconbutton.variants-distinct',
  `${byKind('secondary')?.bg}/${byKind('ghost-md')?.bg}`,
);

// ── C. hover / active 反馈 ────────────────────────────────
await page.mouse.move(5, 5);
await page.waitForTimeout(180);
const beforeHover = await read();
await page.locator('button[data-kind="ghost-md"]').hover();
await page.waitForTimeout(240);
const afterHover = await read();
check(
  beforeHover.buttons.find((b) => b.kind === 'ghost-md')?.bg !==
    afterHover.buttons.find((b) => b.kind === 'ghost-md')?.bg,
  'iconbutton.hover.bg',
  `${beforeHover.buttons.find((b) => b.kind === 'ghost-md')?.bg} → ${afterHover.buttons.find((b) => b.kind === 'ghost-md')?.bg}`,
);
check(
  afterHover.buttons.find((b) => b.kind === 'ghost-md')?.color === base.tokens.ink,
  'iconbutton.hover.ink',
  `${afterHover.buttons.find((b) => b.kind === 'ghost-md')?.color} vs ${base.tokens.ink}`,
);
const hoverBox = await page.locator('button[data-kind="ghost-md"]').boundingBox();
await page.mouse.down();
await page.waitForTimeout(200);
const pressed = await read();
await page.mouse.up();
check(
  pressed.buttons.find((b) => b.kind === 'ghost-md')?.bg !==
    afterHover.buttons.find((b) => b.kind === 'ghost-md')?.bg,
  'iconbutton.active.bg',
  `${afterHover.buttons.find((b) => b.kind === 'ghost-md')?.bg} → ${pressed.buttons.find((b) => b.kind === 'ghost-md')?.bg}`,
);
void hoverBox;
await page.mouse.move(5, 5);
await page.waitForTimeout(180);

// ── D. 焦点环（键盘）─────────────────────────────────────
await page.locator('button[data-kind="secondary"]').focus();
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(180);
const ring = await page.evaluate(() => {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return null;
  const s = getComputedStyle(el);
  return {
    isIconButton: el.hasAttribute('aria-label') && el.textContent.trim() === '＋',
    style: s.outlineStyle,
    width: s.outlineWidth,
    color: s.outlineColor,
  };
});
check(
  ring !== null &&
    ring.style === 'solid' &&
    ring.width === '2px' &&
    ring.color === 'rgb(0, 98, 204)',
  'iconbutton.focus-ring',
  JSON.stringify(ring),
);

// ── E. disabled：原生禁用 + 不可点 ───────────────────────
check(
  byKind('disabled')?.disabled === true,
  'iconbutton.disabled.attr',
  String(byKind('disabled')?.disabled),
);
// 禁用用 pointer-events:none（点击完全不响应），光标交给父级；断言「不可命中」而非 cursor 值
check(
  byKind('disabled')?.pointerEvents === 'none',
  'iconbutton.disabled.pointer-events',
  String(byKind('disabled')?.pointerEvents),
);
check(
  byKind('disabled')?.opacity === '0.5',
  'iconbutton.disabled.opacity',
  String(byKind('disabled')?.opacity),
);
const clicksBefore = await page.evaluate(() => window.__iconState.clicks);
await page.locator('button[data-kind="disabled"]').click({ force: true });
await page.waitForTimeout(150);
const clicksAfter = await page.evaluate(() => window.__iconState.clicks);
check(
  clicksBefore === clicksAfter,
  'iconbutton.disabled.no-click',
  `${clicksBefore} → ${clicksAfter}`,
);

// ── F. 点击事件 ──────────────────────────────────────────
const beforeClick = await page.evaluate(() => window.__iconState.clicks);
await page.locator('button[data-kind="ghost-md"]').click();
await page.waitForTimeout(150);
const afterClick = await page.evaluate(() => window.__iconState.clicks);
check(afterClick === beforeClick + 1, 'iconbutton.click-event', `${beforeClick} → ${afterClick}`);

// ── G. dark 配色 ─────────────────────────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await read();
const darkGhost = dark.buttons.find((button) => button.kind === 'ghost-sm');
check(
  darkGhost?.color === dark.tokens.inkSoft,
  'iconbutton.dark.ghost',
  `${darkGhost?.color} vs ${dark.tokens.muted}`,
);
const darkSecondary = dark.buttons.find((button) => button.kind === 'secondary');
check(
  darkSecondary?.bg === 'rgb(28, 28, 30)',
  'iconbutton.dark.secondary-bg',
  String(darkSecondary?.bg),
);
await page.screenshot({
  path: `${SHOTS}/ui-icon-button-dark.png`,
  clip: { x: 0, y: 0, width: 520, height: 160 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── H. 稳定性 ────────────────────────────────────────────
check(consoleErrors.length === 0, 'iconbutton.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
