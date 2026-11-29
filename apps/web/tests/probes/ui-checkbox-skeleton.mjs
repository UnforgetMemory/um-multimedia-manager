/**
 * 新原语实测：UiCheckbox（三态/键盘 Space/focus 环/aria-describedby/UA 字体）
 * 与 UiSkeleton（lines=3 高度、animate-pulse、reduced-motion 关停、尺寸/圆角/aria-hidden）。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-checkbox-skeleton.mjs）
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
const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

/* ---------------- 挂载探针 ---------------- */
const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Checkbox = (await import(`/@fs/${webUi}/checkbox/Checkbox.vue`)).default;
  const Skeleton = (await import(`/@fs/${webUi}/skeleton/Skeleton.vue`)).default;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-wrap:wrap;align-items:flex-start;gap:20px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const state = { checked: false, disabledChecked: true };
  const app = vue.createApp({
    setup() {
      return () =>
        vue.h('div', { style: 'display:contents' }, [
          vue.h(
            'div',
            { 'data-probe': 'cb-unchecked', style: 'width:220px' },
            vue.h(Checkbox, {
              label: '锁定数据',
              hint: '锁定后不可编辑',
              inputId: 'probe-cb-unchecked',
              modelValue: false,
              'onUpdate:modelValue': (v) => (state.checked = v),
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'cb-checked', style: 'width:220px' },
            vue.h(Checkbox, {
              label: '已选中',
              inputId: 'probe-cb-checked',
              modelValue: true,
              'onUpdate:modelValue': () => {},
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'cb-disabled', style: 'width:220px' },
            vue.h(Checkbox, {
              label: '禁用项',
              hint: '不可操作',
              disabled: true,
              inputId: 'probe-cb-disabled',
              modelValue: true,
              'onUpdate:modelValue': () => {},
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'sk-single', style: 'width:200px' },
            vue.h(Skeleton, { width: '200px', height: '16px' }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'sk-three', style: 'width:200px' },
            vue.h(Skeleton, { lines: 3, width: '200px', height: '16px' }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'sk-full', style: 'width:200px' },
            vue.h(Skeleton, { width: '120px', height: '20px', rounded: 'full' }),
          ),
        ]);
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return {
    vueUrl,
    checkbox: root.querySelectorAll('input[type="checkbox"]').length,
    skeleton: root.querySelectorAll('[data-probe^="sk-"]').length,
  };
}, WEB_UI);
check(mounted.checkbox === 3 && mounted.skeleton === 3, 'probe.mount', JSON.stringify(mounted));

/* ---------------- 工具 ---------------- */
const readCb = (id) =>
  page.evaluate((probeId) => {
    /** 从 :root 令牌解析实际颜色（断言对比令牌而不是写死 rgb）。 */
    const item = document.querySelector(`[data-probe="${probeId}"]`);
    const input = item.querySelector('input[type="checkbox"]');
    const box = input.parentElement.querySelector('span');
    const svg = input.parentElement.querySelector('svg');
    const label = item.querySelector('label');
    const hint = item.querySelector('span[id]');
    const s = (el) => getComputedStyle(el);
    return {
      checked: input.checked,
      disabled: input.disabled,
      inputFont: s(input).fontFamily,
      labelFont: s(label).fontFamily,
      bodyFont: s(document.body).fontFamily,
      box: {
        width: s(box).width,
        height: s(box).height,
        bg: s(box).backgroundColor,
        borderColor: s(box).borderTopColor,
        borderWidth: s(box).borderTopWidth,
        radius: s(box).borderTopLeftRadius,
        opacity: s(box).opacity,
        outlineStyle: s(box).outlineStyle,
        outlineWidth: s(box).outlineWidth,
        outlineColor: s(box).outlineColor,
        outlineOffset: s(box).outlineOffset,
        transition: s(box).transitionProperty,
      },
      check: { opacity: s(svg).opacity, color: s(svg).color, width: s(svg).width },
      hintId: hint ? hint.id : '',
      describedBy: input.getAttribute('aria-describedby'),
      labelCursor: s(label).cursor,
    };
  }, id);

const readSkeleton = (id) =>
  page.evaluate((probeId) => {
    const tokenColor = (name) => {
      const probe = document.createElement('div');
      probe.style.color = `var(${name})`;
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const item = document.querySelector(`[data-probe="${probeId}"]`);
    const root = item.firstElementChild;
    const bars = [...root.querySelectorAll(':scope > span')];
    const s = (el) => getComputedStyle(el);
    return {
      tokens: { surface2: tokenColor('--ui-surface-2') },
      role: root.getAttribute('role'),
      ariaHidden: root.getAttribute('aria-hidden'),
      font: s(root).fontFamily,
      bodyFont: s(document.body).fontFamily,
      containerWidth: s(root).width,
      containerHeight: s(root).height,
      gap: s(root).rowGap,
      count: bars.length,
      bars: bars.map((b) => ({
        width: s(b).width,
        height: s(b).height,
        radius: s(b).borderTopLeftRadius,
        bg: s(b).backgroundColor,
        border: `${s(b).borderTopWidth} ${s(b).borderTopColor}`,
        animationName: s(b).animationName,
        animationDuration: s(b).animationDuration,
      })),
    };
  }, id);

/* ---------------- 1. 三态 ---------------- */
const unchecked = await readCb('cb-unchecked');
check(unchecked.checked === false, 'checkbox.unchecked.checked', JSON.stringify(unchecked.checked));
check(
  unchecked.box.width === '16px' && unchecked.box.height === '16px',
  'checkbox.box.size',
  `${unchecked.box.width}x${unchecked.box.height}`,
);
check(unchecked.box.radius === '4px', 'checkbox.box.radius', unchecked.box.radius);
check(
  // 控件边界走 --ui-control-line（默认模式即 ≥3:1；#948877 对白卡 3.47）
  unchecked.box.borderColor === 'rgb(138, 138, 142)',
  'checkbox.unchecked.border',
  unchecked.box.borderColor,
);
check(unchecked.check.opacity === '0', 'checkbox.unchecked.check-hidden', unchecked.check.opacity);
check(
  unchecked.box.outlineStyle === 'none',
  'checkbox.unchecked.no-ring',
  unchecked.box.outlineStyle,
);

const checked = await readCb('cb-checked');
check(checked.checked === true, 'checkbox.checked.checked');
check(checked.box.bg === 'rgb(0, 102, 204)', 'checkbox.checked.bg', checked.box.bg);
check(
  checked.box.borderColor === 'rgb(0, 102, 204)',
  'checkbox.checked.border',
  checked.box.borderColor,
);
check(checked.check.opacity === '1', 'checkbox.checked.check-visible', checked.check.opacity);
check(
  checked.check.color === 'rgb(255, 255, 255)',
  'checkbox.checked.check-color',
  checked.check.color,
);

const disabled = await readCb('cb-disabled');
check(disabled.disabled === true, 'checkbox.disabled.attr');
check(Number(disabled.box.opacity) === 0.5, 'checkbox.disabled.opacity', disabled.box.opacity);
check(disabled.labelCursor === 'not-allowed', 'checkbox.disabled.cursor', disabled.labelCursor);

/* ---------------- 2. 字体（无 preflight） ---------------- */
for (const [id, row] of [
  ['unchecked', unchecked],
  ['checked', checked],
  ['disabled', disabled],
]) {
  check(
    row.inputFont === row.bodyFont && !/Arial/i.test(row.inputFont),
    `checkbox.${id}.font`,
    row.inputFont,
  );
  check(row.labelFont === row.bodyFont, `checkbox.${id}.label-font`, row.labelFont);
}

/* ---------------- 3. aria-describedby ---------------- */
check(
  !!unchecked.hintId && unchecked.describedBy === unchecked.hintId,
  'checkbox.describedby',
  JSON.stringify({ hintId: unchecked.hintId, describedBy: unchecked.describedBy }),
);
check(
  disabled.describedBy === disabled.hintId && !!disabled.hintId,
  'checkbox.describedby.disabled',
  JSON.stringify({ hintId: disabled.hintId, describedBy: disabled.describedBy }),
);
check(checked.describedBy === null, 'checkbox.describedby.absent', String(checked.describedBy));

/* ---------------- 4. 键盘 Tab + Space + focus 环 ---------------- */
await page.evaluate(() => document.querySelector('#ui-probe').scrollIntoView());
await page.locator('#probe-cb-unchecked').focus();
// 用键盘模态：先 Tab 离开再 Shift+Tab 回来，确保 :focus-visible
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
const focused = await readCb('cb-unchecked');
check(focused.box.outlineStyle === 'solid', 'checkbox.focus.style', focused.box.outlineStyle);
check(focused.box.outlineWidth === '2px', 'checkbox.focus.width', focused.box.outlineWidth);
check(
  focused.box.outlineColor === 'rgb(0, 98, 204)',
  'checkbox.focus.color',
  focused.box.outlineColor,
);
check(focused.box.outlineOffset === '2px', 'checkbox.focus.offset', focused.box.outlineOffset);
check(
  !/(outline|all)/.test(focused.box.transition),
  'checkbox.focus.transition',
  focused.box.transition,
);

const beforeSpace = await readCb('cb-unchecked');
await page.keyboard.press('Space');
await page.waitForTimeout(320);
const afterSpace = await readCb('cb-unchecked');
check(
  afterSpace.checked === true,
  'checkbox.space.toggle',
  `${beforeSpace.checked}→${afterSpace.checked}`,
);
check(
  afterSpace.box.bg === 'rgb(0, 102, 204)' && afterSpace.check.opacity === '1',
  'checkbox.space.visual',
  JSON.stringify({ bg: afterSpace.box.bg, check: afterSpace.check.opacity }),
);
await page.keyboard.press('Space');
await page.waitForTimeout(320);
check((await readCb('cb-unchecked')).checked === false, 'checkbox.space.toggle-back');

/* ---------------- 5. 禁用不可切换 ---------------- */
const beforeDisabled = await readCb('cb-disabled');
await page
  .locator('#probe-cb-disabled')
  .click({ force: true })
  .catch(() => {});
await page.waitForTimeout(80);
const afterDisabled = await readCb('cb-disabled');
check(
  beforeDisabled.checked === afterDisabled.checked,
  'checkbox.disabled.no-toggle',
  `${beforeDisabled.checked}→${afterDisabled.checked}`,
);

/* ---------------- 6. hover 边框变化（未选中） ---------------- */
const hoverBefore = await readCb('cb-unchecked');
const cbBox = page.locator('[data-probe="cb-unchecked"] label');
await cbBox.hover();
await page.waitForTimeout(260);
const hoverAfter = await readCb('cb-unchecked');
check(
  hoverBefore.box.borderColor !== hoverAfter.box.borderColor,
  'checkbox.hover.border',
  `${hoverBefore.box.borderColor}→${hoverAfter.box.borderColor}`,
);
await page.mouse.move(5, 5);
await page.waitForTimeout(150);

/* ---------------- 7. Skeleton 单行/多行 ---------------- */
const single = await readSkeleton('sk-single');
check(single.count === 1, 'skeleton.single.count', String(single.count));
check(
  single.ariaHidden === 'true' && single.role === 'presentation',
  'skeleton.a11y',
  JSON.stringify({ ariaHidden: single.ariaHidden, role: single.role }),
);
check(
  single.containerWidth === '200px' && single.bars[0].width === '200px',
  'skeleton.single.width',
  `${single.containerWidth}/${single.bars[0].width}`,
);
check(single.bars[0].height === '16px', 'skeleton.single.height', single.bars[0].height);
check(single.bars[0].radius === '6px', 'skeleton.rounded.md', single.bars[0].radius);
check(
  single.bars[0].bg === (single.tokens?.surface2 ?? ''),
  'skeleton.bg',
  `${single.bars[0].bg} vs ${single.tokens?.surface2}`,
);
check(single.bars[0].animationName === 'pulse', 'skeleton.pulse', single.bars[0].animationName);
check(single.font === single.bodyFont, 'skeleton.font', single.font);

const three = await readSkeleton('sk-three');
check(three.count === 3, 'skeleton.three.count', String(three.count));
check(
  three.bars.every((b) => b.height === '16px'),
  'skeleton.three.bar-height',
  JSON.stringify(three.bars.map((b) => b.height)),
);
check(three.containerHeight === '64px', 'skeleton.three.container-height', three.containerHeight);
check(
  three.bars[0].width === '200px' && three.bars[1].width === '200px',
  'skeleton.three.full-width',
  JSON.stringify(three.bars.map((b) => b.width)),
);
check(three.bars[2].width === '120px', 'skeleton.three.last-60%', three.bars[2].width);
check(three.gap === '8px', 'skeleton.three.gap', three.gap);

const full = await readSkeleton('sk-full');
check(parseFloat(full.bars[0].radius) >= 9999, 'skeleton.rounded.full', full.bars[0].radius);
check(
  full.bars[0].height === '20px' && full.containerWidth === '120px',
  'skeleton.custom-size',
  JSON.stringify({ h: full.bars[0].height, w: full.containerWidth }),
);

/* ---------------- 8. prefers-reduced-motion ---------------- */
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.waitForTimeout(150);
const reduced = await readSkeleton('sk-three');
check(
  reduced.bars.every((b) => b.animationName === 'none'),
  'skeleton.reduced-motion',
  JSON.stringify(reduced.bars.map((b) => b.animationName)),
);
await page.emulateMedia({ reducedMotion: 'no-preference' });

/* ---------------- 9. 深色主题 ---------------- */
// 等过渡真正结束（Web Animations 判据），不要用固定 sleep 猜毫秒
await setTheme(page, 'dark', () => null);
const darkCheckedCb = await readCb('cb-checked');
check(
  darkCheckedCb.box.bg === 'rgb(10, 111, 219)',
  'checkbox.dark.checked.bg',
  darkCheckedCb.box.bg,
);
check(
  darkCheckedCb.check.color === 'rgb(255, 255, 255)',
  'checkbox.dark.check-color',
  darkCheckedCb.check.color,
);
const darkSkeleton = await readSkeleton('sk-single');
check(
  darkSkeleton.bars[0].bg === (darkSkeleton.tokens?.surface2 ?? ''),
  'skeleton.dark.bg',
  `${darkSkeleton.bars[0].bg} vs ${darkSkeleton.tokens?.surface2}`,
);
await setTheme(page, null, () => null);

console.log(
  JSON.stringify(
    {
      checkbox: { unchecked, checked, disabled, focused: focused.box, afterSpace: afterSpace.box },
      skeleton: { single, three, full, reduced: reduced.bars[0].animationName },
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
