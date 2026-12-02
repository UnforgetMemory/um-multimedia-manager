/**
 * UiRating 实测：点击第 7 颗→7、再点同颗→0（clearable）、clearable=false 保持、
 * 键盘六键（←/→/Home/End/PageUp/PageDown）与 aria-valuenow 同步、hover 预览不改 model、
 * Tab 单焦点（根）、焦点环 2px 品牌、disabled、dark star 色、showValue=false。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-rating.mjs）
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
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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
  const Rating = (await import(`/@fs/${webUi}/rating/Rating.vue`)).default;

  const state = vue.reactive({
    clearable: 5,
    noclear: 5,
    hover: 3,
    keyboard: 0,
    disabled: 5,
    novalue: 4,
    valueText: 0,
    basic: 3,
  });
  window.__ratingState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:grid;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const rating = (id, props) =>
    vue.h(Rating, {
      modelValue: state[id],
      'onUpdate:modelValue': (value) => {
        state[id] = value;
      },
      ...props,
    });

  const app = vue.createApp({
    render() {
      return vue.h('div', { style: 'display:contents' }, [
        vue.h('div', { 'data-probe': 'rating-basic' }, [
          rating('basic', { label: '我的评分', max: 10 }),
        ]),
        vue.h('div', { 'data-probe': 'rating-clearable' }, [
          rating('clearable', { label: '可清除', max: 10 }),
        ]),
        vue.h('div', { 'data-probe': 'rating-noclear' }, [
          rating('noclear', { label: '不可清除', max: 10, clearable: false }),
        ]),
        vue.h('div', { 'data-probe': 'rating-hover' }, [
          rating('hover', { label: '悬停预览', max: 10 }),
        ]),
        vue.h('div', { 'data-probe': 'rating-keyboard' }, [
          rating('keyboard', { label: '键盘评分', max: 10 }),
        ]),
        vue.h('div', { 'data-probe': 'rating-disabled' }, [
          rating('disabled', { label: '禁用评分', max: 10, disabled: true }),
        ]),
        vue.h('div', { 'data-probe': 'rating-novalue' }, [
          rating('novalue', { label: '不显示数值', max: 10, showValue: false }),
        ]),
        vue.h('div', { 'data-probe': 'rating-valuetext' }, [
          rating('valueText', { label: '自定义文案', max: 10, valueText: '未评分' }),
        ]),
        vue.h('div', { 'data-probe': 'rating-step' }, [
          vue.h(Rating, { modelValue: 6, max: 10, step: 2, label: '步进评分' }),
        ]),
        vue.h('div', { 'data-probe': 'rating-sm' }, [
          rating('basic', { label: '小号评分', max: 10, size: 'sm' }),
        ]),
      ]);
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { vueUrl, sliders: root.querySelectorAll('[role="slider"]').length };
}, WEB_UI);
check(mounted.sliders === 10, 'probe.mount', JSON.stringify(mounted));

/** 相对亮度对比度（WCAG 2.x）。 */
function contrastRatio(foreground, background) {
  const parse = (value) => {
    const match = String(value).match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
    return { r: parts[0], g: parts[1], b: parts[2] };
  };
  const luminance = ({ r, g, b }) => {
    const channel = (value) => {
      const scaled = value / 255;
      return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const fg = parse(foreground);
  const bg = parse(background);
  if (!fg || !bg) return null;
  const first = luminance(fg);
  const second = luminance(bg);
  return (
    Math.round(((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)) * 100) / 100
  );
}

const token = (name) =>
  page.evaluate((n) => {
    const d = document.createElement('div');
    d.style.color = `var(${n})`;
    document.body.appendChild(d);
    const c = getComputedStyle(d).color;
    d.remove();
    return c;
  }, name);

const read = (probe) =>
  page.evaluate((id) => {
    const root = document.querySelector(`[data-probe="${id}"] [role="slider"]`);
    const stars = [...root.querySelectorAll('[data-star]')];
    const s = (el) => getComputedStyle(el);
    return {
      role: root.getAttribute('role'),
      tabindex: root.getAttribute('tabindex'),
      min: root.getAttribute('aria-valuemin'),
      max: root.getAttribute('aria-valuemax'),
      now: root.getAttribute('aria-valuenow'),
      text: root.getAttribute('aria-valuetext'),
      label: root.getAttribute('aria-label'),
      ariaDisabled: root.getAttribute('aria-disabled'),
      opacity: s(root).opacity,
      pointerEvents: s(root).pointerEvents,
      outline: `${s(root).outlineStyle} ${s(root).outlineWidth} ${s(root).outlineColor} ${s(root).outlineOffset}`,
      starCount: stars.length,
      starTabIndex: stars.map((b) => b.tabIndex),
      // 星现在是非交互 span，装饰性由父容器 aria-hidden 承担
      starAriaHidden: stars.map((b) =>
        b.closest('[aria-hidden="true"]') ? 'true' : (b.getAttribute('aria-hidden') ?? 'false'),
      ),
      // 回归（axe nested-interactive）：slider 内不得再有可交互子节点
      nestedInteractive: root.querySelectorAll(
        'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ).length,
      starColors: stars.map((b) => s(b).color),
      starFontSizes: stars.map((b) => s(b).fontSize),
      // 字号必须等于角色令牌的解析值（ADR-048）：钉死 px 会在密度档/刻度调整时假红
      roleTitle: (() => {
        const el = document.createElement('span');
        el.style.fontSize = 'var(--ui-font-size-title)';
        document.body.append(el);
        const value = getComputedStyle(el).fontSize;
        el.remove();
        return value;
      })(),
      roleBody: (() => {
        const el = document.createElement('span');
        el.style.fontSize = 'var(--ui-font-size-body)';
        document.body.append(el);
        const value = getComputedStyle(el).fontSize;
        el.remove();
        return value;
      })(),
      valueText: root.querySelector('span.tabular-nums')?.textContent?.trim() ?? '',
      valueColor: root.querySelector('span.tabular-nums')
        ? s(root.querySelector('span.tabular-nums')).color
        : '',
      model: window.__ratingState[id === 'rating-sm' ? 'basic' : id.replace('rating-', '')],
    };
  }, probe);

/* 1. 语义结构 */
let b = await read('rating-basic');
check(
  b.role === 'slider' && b.tabindex === '0',
  'rating.semantics',
  JSON.stringify({ role: b.role, tabindex: b.tabindex }),
);
check(
  b.min === '0' && b.max === '10' && b.now === '3' && b.text === '3 / 10',
  'rating.aria-values',
  JSON.stringify({ min: b.min, max: b.max, now: b.now, text: b.text }),
);
check(b.label === '我的评分', 'rating.aria-label', String(b.label));
check(b.starCount === 10, 'rating.star-count', String(b.starCount));
check(
  b.starTabIndex.every((v) => v === -1),
  'rating.star-tabindex',
  JSON.stringify(b.starTabIndex),
);
check(b.nestedInteractive === 0, 'rating.no-nested-interactive', String(b.nestedInteractive));
check(
  b.starAriaHidden.every((v) => v === 'true'),
  'rating.star-aria-hidden',
  JSON.stringify(b.starAriaHidden),
);
check(
  b.starFontSizes.every((v) => v === b.roleTitle),
  'rating.size.md.role',
  JSON.stringify({ sizes: b.starFontSizes, role: b.roleTitle }),
);
// 基准 = title 角色（16px）；角色断言在上一行，这里钉住基准防止刻度悄悄变
check(
  b.starFontSizes.every((v) => v === '16px'),
  'rating.size.md',
  JSON.stringify(b.starFontSizes),
);
check(b.valueText === '3 / 10', 'rating.value-text', b.valueText);
check(b.valueColor === 'rgb(99, 99, 102)', 'rating.value-color', b.valueColor);

const sm = await read('rating-sm');
check(
  sm.starFontSizes.every((v) => v === sm.roleBody),
  'rating.size.sm.role',
  JSON.stringify({ sizes: sm.starFontSizes, role: sm.roleBody }),
);
// 基准 = body 角色（14px）；与 md/title 保持原来的 2px 差（旧值 17−15 也是 2）
check(
  sm.starFontSizes.every((v) => v === '14px'),
  'rating.size.sm',
  JSON.stringify(sm.starFontSizes),
);

/* 2. 点击第 7 颗 → 7；再点同颗 → 0（clearable） */
await page.locator('[data-probe="rating-clearable"] [data-star]').nth(6).click();
await page.waitForTimeout(150);
let c = await read('rating-clearable');
check(
  c.model === 7 && c.now === '7',
  'rating.click.seven',
  JSON.stringify({ model: c.model, now: c.now }),
);
const starToken = await token('--ui-star');
const lineToken = await token('--ui-control-line');
check(
  c.starColors.slice(0, 7).every((color) => color === starToken) && c.starColors[7] === lineToken,
  'rating.click.star-colors',
  JSON.stringify(c.starColors),
);
const surfaceToken = await token('--ui-surface');
const emptyStarRatio = contrastRatio(c.starColors[7], surfaceToken);
check(
  (emptyStarRatio ?? 0) >= 3,
  'rating.empty-star-contrast',
  String(c.starColors[7]) + ' on ' + surfaceToken + ' = ' + emptyStarRatio + ':1（空星刻度需可辨）',
);
await page.locator('[data-probe="rating-clearable"] [data-star]').nth(6).click();
// 清零后指针仍悬停在星上会触发 hover 预览，先把鼠标移开再断言颜色
await page.mouse.move(5, 5);
await page.waitForTimeout(250);
c = await read('rating-clearable');
check(
  c.model === 0 && c.now === '0' && c.starColors.every((color) => color === lineToken),
  'rating.clearable',
  JSON.stringify({ model: c.model, colors: c.starColors }),
);

/* 3. clearable=false 点当前值保持 */
await page.locator('[data-probe="rating-noclear"] [data-star]').nth(4).click();
await page.waitForTimeout(150);
let nc = await read('rating-noclear');
check(
  nc.model === 5 && nc.now === '5',
  'rating.noclear',
  JSON.stringify({ model: nc.model, now: nc.now }),
);

/* 4. hover 第 4 颗 → 预览 4 颗，不改 model */
await page.locator('[data-probe="rating-hover"] [data-star]').nth(3).hover();
await page.waitForTimeout(180);
const hv = await read('rating-hover');
check(
  hv.starColors.slice(0, 4).every((color) => color === starToken) && hv.starColors[4] === lineToken,
  'rating.hover.preview',
  JSON.stringify(hv.starColors),
);
check(
  hv.model === 3 && hv.now === '3',
  'rating.hover.no-model-change',
  JSON.stringify({ model: hv.model, now: hv.now }),
);
await page.mouse.move(5, 5);
await page.waitForTimeout(200);
check((await read('rating-hover')).starColors[3] === lineToken, 'rating.hover.restore');

/* 5. 键盘六键 + aria-valuenow 同步（含 preventDefault） */
const press = async (key) => {
  const prevented = await page.evaluate((k) => {
    const root = document.querySelector('[data-probe="rating-keyboard"] [role="slider"]');
    root.focus();
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    root.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, key);
  await page.waitForTimeout(80);
  const row = await read('rating-keyboard');
  return { ...row, prevented };
};
const keys = [];
for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'PageUp', 'PageDown']) {
  keys.push({ key, ...(await press(key)) });
}
check(
  keys[0].now === '1' && keys[0].model === 1,
  'rating.key.right',
  JSON.stringify({ now: keys[0].now, model: keys[0].model }),
);
check(keys[1].now === '0', 'rating.key.left', keys[1].now);
check(keys[2].now === '0', 'rating.key.home', keys[2].now);
check(
  keys[3].now === '10' && keys[3].model === 10,
  'rating.key.end',
  JSON.stringify({ now: keys[3].now, model: keys[3].model }),
);
check(keys[4].now === '10', 'rating.key.pageup.clamp', keys[4].now);
check(keys[5].now === '8', 'rating.key.pagedown', keys[5].now);
check(
  keys.every((k) => k.prevented === true),
  'rating.key.prevent-default',
  JSON.stringify(keys.map((k) => k.prevented)),
);

/* 6. Tab 只有根一个焦点位 */
await page.keyboard.press('Tab');
await page.evaluate(() =>
  document.querySelector('[data-probe="rating-basic"] [role="slider"]').focus(),
);
await page.waitForTimeout(150);
const tabRow = await page.evaluate(() => {
  const before = document.activeElement;
  const insideBefore = !!before?.closest('[data-probe="rating-basic"]');
  return { insideBefore, focusable: before?.getAttribute('role') };
});
check(
  tabRow.insideBefore && tabRow.focusable === 'slider',
  'rating.tab.root',
  JSON.stringify(tabRow),
);
await page.keyboard.press('Tab');
const afterTab = await page.evaluate(() => ({
  tag: document.activeElement?.tagName?.toLowerCase(),
  inBasic: !!document.activeElement?.closest('[data-probe="rating-basic"]'),
  role: document.activeElement?.getAttribute('role'),
}));
check(
  !afterTab.inBasic && afterTab.tag === 'div' && afterTab.role === 'slider',
  'rating.tab.single-stop',
  JSON.stringify(afterTab),
);

/* 7. 焦点环 2px 品牌（根），星按钮无环 */
await page.evaluate(() =>
  document.querySelector('[data-probe="rating-basic"] [role="slider"]').focus(),
);
await page.waitForTimeout(220);
b = await read('rating-basic');
check(b.outline === 'solid 2px rgb(0, 98, 204) 2px', 'rating.focus-ring', b.outline);
const starOutline = await page.evaluate(() => {
  const star = document.querySelector('[data-probe="rating-basic"] [data-star]');
  star.focus();
  const s = getComputedStyle(star);
  return `${s.outlineStyle} ${s.outlineWidth}`;
});
check(starOutline.startsWith('none'), 'rating.star.no-ring', starOutline);

/* 8. disabled 不可交互 */
const disabledBefore = await read('rating-disabled');
check(
  disabledBefore.ariaDisabled === 'true' && Number(disabledBefore.opacity) === 0.5,
  'rating.disabled.style',
  JSON.stringify({ ariaDisabled: disabledBefore.ariaDisabled, opacity: disabledBefore.opacity }),
);
check(
  disabledBefore.pointerEvents === 'none',
  'rating.disabled.pointer',
  disabledBefore.pointerEvents,
);
await page
  .locator('[data-probe="rating-disabled"] [data-star]')
  .nth(6)
  .click({ force: true })
  .catch(() => {});
await page.waitForTimeout(120);
const disabledAfter = await read('rating-disabled');
check(
  disabledAfter.model === disabledBefore.model && disabledAfter.now === disabledBefore.now,
  'rating.disabled.click',
  JSON.stringify({ before: disabledBefore.now, after: disabledAfter.now }),
);
const disabledKey2 = await page.evaluate(() => {
  const root = document.querySelector('[data-probe="rating-disabled"] [role="slider"]');
  const ev = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
  root.dispatchEvent(ev);
  return { prevented: ev.defaultPrevented, now: root.getAttribute('aria-valuenow') };
});
check(
  disabledKey2.now === '5' && disabledKey2.prevented === false,
  'rating.disabled.keyboard',
  JSON.stringify(disabledKey2),
);

/* 9. showValue=false / valueText */
const nv = await read('rating-novalue');
check(nv.valueText === '', 'rating.showValue.false', JSON.stringify(nv.valueText));
const vt = await read('rating-valuetext');
check(vt.valueText === '未评分', 'rating.valueText', vt.valueText);

/* 10. dark star 色 */
// 等过渡真正结束（Web Animations 判据）
await setTheme(page, 'dark', () => null);
const darkStar = await token('--ui-star');
const darkLine = await token('--ui-control-line');
const db = await read('rating-basic');
check(
  db.starColors[2] === darkStar && db.starColors[3] === darkLine,
  'rating.dark.star',
  JSON.stringify({
    lit: db.starColors[2],
    unlit: db.starColors[3],
    expected: [darkStar, darkLine],
  }),
);
await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

console.log(
  JSON.stringify(
    {
      semantics: { role: b.role, min: b.min, max: b.max, now: b.now, text: b.text },
      click: { seven: 7, cleared: 0 },
      keyboard: keys.map((k) => ({ key: k.key, now: k.now, prevented: k.prevented })),
      hover: { preview: '4 lit', model: 3 },
      focusRing: b.outline,
      disabled: { ariaDisabled: disabledBefore.ariaDisabled, opacity: disabledBefore.opacity },
      dark: { star: db.starColors[2], line: db.starColors[3] },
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
