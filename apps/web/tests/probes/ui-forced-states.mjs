/**
 * 强制色（`forced-colors: active`）下的「状态可辨性」实测。
 *
 * 强制色会把 `color` 强制成 CanvasText、`background-color` 强制成 Canvas，
 * 于是**只靠颜色区分状态**的控件会退化：
 *  - 评分实心/空心星 → 两态同色不可辨（已改为 ★/☆ 形状区分）；
 *  - 自绘复选框选中 → 白底白勾不可辨（已改为系统 Highlight/HighlightText）；
 *  - Alert / Toast 四 tone → 背景/文字/边框同色不可辨（已加 ✕ ⚠ ℹ ✓ 形状标记）。
 * 本探针把这两条钉死：不仅"能跑"，而且要证明状态在强制色下**真的看得出**。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-forced-states.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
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
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.emulateMedia({ forcedColors: 'active' });
await page.waitForTimeout(250);
const forced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches);
check(forced, 'forced.media-active', String(forced));

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Checkbox = (await import(`/@fs/${webUi}/checkbox/Checkbox.vue`)).default;
  const Rating = (await import(`/@fs/${webUi}/rating/Rating.vue`)).default;
  const Alert = (await import(`/@fs/${webUi}/alert/Alert.vue`)).default;
  const Toaster = (await import(`/@fs/${webUi}/toast/Toaster.vue`)).default;
  const toastApi = await import(`/@fs/${webUi}/toast/use-toast.ts`);
  const Chip = (await import(`/@fs/${webUi}/chip/Chip.vue`)).default;
  const SegmentedControl = (await import(`/@fs/${webUi}/segmented/SegmentedControl.vue`)).default;
  const Nav = (await import(`/@fs/${webUi}/nav/Nav.vue`)).default;
  const Tabs = (await import(`/@fs/${webUi}/tabs/Tabs.vue`)).default;

  const state = vue.reactive({ checked: true, mixed: true, zero: 0, partial: 6 });
  window.__forcedState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:14px' }, [
          vue.h(
            'div',
            { 'data-kind': 'cb-checked' },
            vue.h(Checkbox, {
              modelValue: state.checked,
              'onUpdate:modelValue': (v) => {
                state.checked = v;
              },
              label: '已选',
              inputId: 'probe-cb-checked',
            }),
          ),
          vue.h(
            'div',
            { 'data-kind': 'cb-mixed' },
            vue.h(Checkbox, {
              modelValue: false,
              'onUpdate:modelValue': () => {},
              indeterminate: true,
              label: '半选',
              inputId: 'probe-cb-mixed',
            }),
          ),
          vue.h(
            'div',
            { 'data-kind': 'cb-unchecked' },
            vue.h(Checkbox, {
              modelValue: false,
              'onUpdate:modelValue': () => {},
              label: '未选',
              inputId: 'probe-cb-unchecked',
            }),
          ),
          vue.h(
            'div',
            { 'data-kind': 'rating-zero' },
            vue.h(Rating, { modelValue: state.zero, max: 5 }),
          ),
          vue.h(
            'div',
            { 'data-kind': 'rating-partial' },
            vue.h(Rating, { modelValue: state.partial, max: 10 }),
          ),
          vue.h(Toaster, { closeLabel: '关闭提示' }),
          vue.h(
            'div',
            { 'data-kind': 'alerts', style: 'display:flex;flex-direction:column;gap:8px' },
            ['error', 'warn', 'info', 'success'].map((tone) =>
              vue.h(Alert, { tone, 'data-alert': tone }, () => `${tone} 提示`),
            ),
          ),
          vue.h('div', { 'data-kind': 'chip-pressed' }, [
            vue.h(Chip, { pressed: true, interactive: true, color: '#6d28d9' }, () => '标注'),
          ]),
          vue.h('div', { 'data-kind': 'segmented' }, [
            vue.h(SegmentedControl, {
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
              modelValue: 'b',
              'onUpdate:modelValue': () => {},
            }),
          ]),
          vue.h('div', { 'data-kind': 'nav' }, [
            vue.h(Nav, {
              items: [
                { value: 'n1', label: '一' },
                { value: 'n2', label: '二' },
              ],
              modelValue: 'n2',
              'onUpdate:modelValue': () => {},
            }),
          ]),
          vue.h('div', { 'data-kind': 'tabs' }, [
            vue.h(Tabs, {
              items: [
                { value: 't1', label: '选一' },
                { value: 't2', label: '选二' },
              ],
              modelValue: 't2',
              'onUpdate:modelValue': () => {},
            }),
          ]),
        ]),
    })
    .mount(root);
  for (const [tone, text] of [
    ['info', '信息提示'],
    ['success', '成功提示'],
    ['warn', '警告提示'],
    ['error', '失败提示'],
  ]) {
    toastApi.pushToast(text, { tone, duration: 0 });
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { roots: root.querySelectorAll('[data-kind]').length };
}, WEB_UI);
check(mounted.roots === 10, 'forced.mount', String(mounted.roots));

const read = () =>
  page.evaluate(() => {
    const probe = document.querySelector('#ui-probe');
    const style = (el) => getComputedStyle(el);
    const sysColor = (value) => {
      const div = document.createElement('div');
      div.style.background = value;
      document.body.appendChild(div);
      const color = style(div).backgroundColor;
      div.remove();
      return color;
    };
    const systems = {
      highlight: sysColor('Highlight'),
      highlightText: sysColor('HighlightText'),
      canvas: sysColor('Canvas'),
    };
    const box = (kind) => {
      const host = probe.querySelector(`[data-kind="${kind}"]`);
      if (!host) return null;
      const label = host.querySelector('label');
      const boxEl = host.querySelector('.ui-checkbox-box, .ui-checkbox-mixed');
      const mark = host.querySelector('.ui-checkbox-check, .ui-checkbox-mixed-mark');
      return {
        dataChecked: label?.getAttribute('data-checked') ?? null,
        dataIndeterminate: label?.getAttribute('data-indeterminate') ?? null,
        bg: boxEl ? style(boxEl).backgroundColor : null,
        border: boxEl ? style(boxEl).borderTopColor : null,
        markColor: mark ? style(mark).color : null,
      };
    };
    const rating = (kind) => {
      const host = probe.querySelector(`[data-kind="${kind}"]`);
      const slider = host?.querySelector('[role="slider"]');
      if (!slider) return null;
      const stars = [...slider.querySelectorAll('[data-star]')];
      return {
        value: slider.getAttribute('aria-valuenow'),
        filledGlyphs: stars.filter((b) => b.textContent.trim() === '★').length,
        emptyGlyphs: stars.filter((b) => b.textContent.trim() === '☆').length,
        dataFilled: stars.map((b) => b.getAttribute('data-filled')),
      };
    };
    const iconSigOf = (el) => {
      const svg = el.querySelector('svg');
      if (!svg) return null;
      return [...svg.children]
        .map((c) => c.getAttribute('d') ?? c.getAttribute('cx') ?? '')
        .join('|');
    };
    const alerts = [...probe.querySelectorAll('[data-alert]')].map((el) => ({
      tone: el.getAttribute('data-alert'),
      role: el.getAttribute('role'),
      iconSig: iconSigOf(el),
      color: style(el).color,
      bg: style(el).backgroundColor,
    }));
    const toasts = [...probe.querySelectorAll('[data-toast-item]')].map((el) => ({
      tone: el.getAttribute('data-tone'),
      iconSig: iconSigOf(el),
      closeLabel: el.querySelector('button')?.getAttribute('aria-label') ?? null,
      role: el.getAttribute('role'),
    }));
    const outlineOf = (selector) => {
      const el = probe.querySelector(selector);
      if (!el) return null;
      const computed = style(el);
      return {
        style: computed.outlineStyle,
        width: computed.outlineWidth,
        color: computed.outlineColor,
        offset: computed.outlineOffset,
      };
    };
    const selectedOutlines = {
      chip: outlineOf('[data-kind="chip-pressed"] [aria-pressed="true"]'),
      segmented: outlineOf('[data-kind="segmented"] [aria-pressed="true"]'),
      nav: outlineOf('[data-kind="nav"] [aria-current]'),
      tabs: outlineOf('[data-kind="tabs"] [role="tab"][aria-selected="true"]'),
    };
    return {
      selectedOutlines,
      systems,
      alerts,
      toasts,
      canvasText: sysColor('CanvasText'),
      cbChecked: box('cb-checked'),
      cbMixed: box('cb-mixed'),
      cbUnchecked: box('cb-unchecked'),
      ratingZero: rating('rating-zero'),
      ratingPartial: rating('rating-partial'),
    };
  });

// ── A. 复选框：选中/半选用系统高亮色，与未选可辨 ──────────────
const data = await read();
check(
  data.cbChecked?.dataChecked === 'true',
  'forced.checkbox.checked-attr',
  String(data.cbChecked?.dataChecked),
);
check(
  data.cbChecked?.bg === data.systems.highlight,
  'forced.checkbox.checked-highlight-bg',
  `${data.cbChecked?.bg} vs ${data.systems.highlight}`,
);
check(
  data.cbChecked?.markColor === data.systems.highlightText,
  'forced.checkbox.checked-highlighttext-glyph',
  `${data.cbChecked?.markColor} vs ${data.systems.highlightText}`,
);
check(
  data.cbUnchecked?.bg === data.systems.canvas,
  'forced.checkbox.unchecked-canvas-bg',
  `${data.cbUnchecked?.bg} vs ${data.systems.canvas}`,
);
check(
  data.cbUnchecked?.bg !== data.cbChecked?.bg,
  'forced.checkbox.states-differ',
  `${data.cbUnchecked?.bg} vs ${data.cbChecked?.bg}`,
);
check(
  data.cbMixed?.dataIndeterminate === 'true' &&
    data.cbMixed?.bg === data.systems.highlight &&
    data.cbMixed?.markColor === data.systems.highlightText,
  'forced.checkbox.mixed-highlight',
  JSON.stringify(data.cbMixed),
);

// ── B. 评分：靠形状区分（★ 实心 / ☆ 空心），不依赖颜色 ─────────
check(
  data.ratingZero?.value === '0' &&
    data.ratingZero?.filledGlyphs === 0 &&
    data.ratingZero?.emptyGlyphs === 5,
  'forced.rating.zero-hollow',
  JSON.stringify(data.ratingZero),
);
check(
  data.ratingPartial?.value === '6' &&
    data.ratingPartial?.filledGlyphs === 6 &&
    data.ratingPartial?.emptyGlyphs === 4,
  'forced.rating.partial-shapes',
  JSON.stringify(data.ratingPartial),
);
check(
  data.ratingPartial?.dataFilled?.map((v) => v === 'true').join(',') ===
    'true,true,true,true,true,true,false,false,false,false',
  'forced.rating.data-filled',
  JSON.stringify(data.ratingPartial?.dataFilled),
);

// ── C. Alert 四态：颜色被强制统一后，靠图标形状区分 ───────────
const TONE_SHAPES = { error: 2, warn: 3, info: 3, success: 1 };
check(data.alerts.length === 4, 'forced.alert.count', String(data.alerts.length));
check(
  data.alerts.every((item) => (item.iconSig ?? '').split('|').length === TONE_SHAPES[item.tone]),
  'forced.alert.icons',
  JSON.stringify(data.alerts.map((item) => [item.tone, item.iconSig?.split('|').length])),
);
check(
  new Set(data.alerts.map((item) => item.iconSig)).size === 4,
  'forced.alert.icon-shapes-distinct',
  JSON.stringify(data.alerts.map((item) => item.iconSig)),
);
check(
  data.alerts.every((item) => item.color === data.canvasText),
  'forced.alert.text-forced-same-color',
  JSON.stringify(data.alerts.map((item) => item.color)),
);
check(
  ['error', 'warn'].every((tone) => data.alerts.find((a) => a.tone === tone)?.role === 'alert'),
  'forced.alert.roles-preserved',
  JSON.stringify(data.alerts.map((item) => [item.tone, item.role])),
);

// ── D. Toast 四态：与 Alert 同一套形状词汇 ───────────────────
check(data.toasts.length === 4, 'forced.toast.count', String(data.toasts.length));
check(
  data.toasts.every((item) => (item.iconSig ?? '').split('|').length === TONE_SHAPES[item.tone]),
  'forced.toast.icons',
  JSON.stringify(data.toasts.map((item) => [item.tone, item.iconSig?.split('|').length])),
);
check(
  new Set(data.toasts.map((item) => item.iconSig)).size === 4,
  'forced.toast.icon-shapes-distinct',
  JSON.stringify(data.toasts.map((item) => item.iconSig)),
);
check(
  data.toasts.every((item) => item.closeLabel === '关闭提示'),
  'forced.toast.close-label',
  JSON.stringify(data.toasts.map((item) => item.closeLabel)),
);

// ── D2. 选中态（chip/segmented/nav/tabs）：背景色被强制成 Canvas 后，必须用系统色 outline 保底 ──
for (const [name, outline] of Object.entries(data.selectedOutlines)) {
  check(
    (outline?.style ?? 'none') !== 'none' && Number.parseFloat(outline?.width ?? '0') >= 2,
    'forced.selected.' + name + '.outline',
    JSON.stringify(outline),
  );
  check(
    Boolean(outline?.color) &&
      outline?.color !== 'rgba(0, 0, 0, 0)' &&
      outline?.color !== 'transparent',
    'forced.selected.' + name + '.visible-color',
    JSON.stringify(outline?.color),
  );
}

// ── E. 强制色下键盘可操作（选中态可切换） ─────────────────────
await page.locator('#probe-cb-checked').focus();
await page.keyboard.press('Space');
await page.waitForTimeout(150);
const toggled = await page.evaluate(() => window.__forcedState.checked);
check(toggled === false, 'forced.checkbox.space-toggles', String(toggled));

await page.screenshot({
  path: `${SHOTS}/ui-forced-states.png`,
  clip: { x: 0, y: 0, width: 420, height: 260 },
});
check(consoleErrors.length === 0, 'forced.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
