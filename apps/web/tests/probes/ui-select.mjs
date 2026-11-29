/**
 * UiSelect 实测：combobox/listbox/option 语义、aria-expanded/controls/activedescendant、
 * 键盘（↑↓ 移动活动项、Enter 选中、Escape 关闭并还焦点、type-ahead）、浮层 teleport 到 body、
 * 点击外部关闭、disabled/invalid、pill 形状、UA 默认样式（无 preflight）。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-select.mjs）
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

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Select = (await import(`/@fs/${webUi}/select/Select.vue`)).default;

  const state = vue.reactive({ model: 'movie', pill: 'movie', disabledModel: 'movie' });
  window.__selectState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink);width:320px';
  document.body.appendChild(root);

  const options = [
    { value: 'movie', label: '电影' },
    { value: 'tv', label: '剧集' },
    { value: 'music', label: '音乐' },
    { value: 'locked', label: '不可选', disabled: true },
  ];

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:14px' }, [
          vue.h(Select, {
            modelValue: state.model,
            'onUpdate:modelValue': (v) => {
              state.model = v;
            },
            options,
            ariaLabel: '类型探针',
            inputId: 'probe-select-box',
          }),
          vue.h(Select, {
            modelValue: state.pill,
            'onUpdate:modelValue': (v) => {
              state.pill = v;
            },
            options,
            ariaLabel: '胶囊探针',
            inputId: 'probe-select-pill',
            shape: 'pill',
          }),
          vue.h(Select, {
            modelValue: state.disabledModel,
            'onUpdate:modelValue': (v) => {
              state.disabledModel = v;
            },
            options,
            ariaLabel: '禁用探针',
            inputId: 'probe-select-disabled',
            disabled: true,
          }),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { comboboxes: root.querySelectorAll('[role="combobox"]').length };
}, WEB_UI);

check(mounted.comboboxes === 3, 'select.mount', `combobox 数量 ${mounted.comboboxes}`);

const trigger = page.locator('#probe-select-box');
const readTrigger = () =>
  page.evaluate(() => {
    const el = document.querySelector('#probe-select-box');
    const style = getComputedStyle(el);
    const listboxId = el.getAttribute('aria-controls');
    const listbox = listboxId ? document.getElementById(listboxId) : null;
    const options = listbox ? [...listbox.querySelectorAll('[role="option"]')] : [];
    const active = el.getAttribute('aria-activedescendant');
    return {
      expanded: el.getAttribute('aria-expanded'),
      haspopup: el.getAttribute('aria-haspopup'),
      activedescendant: active,
      activeText: active ? document.getElementById(active)?.textContent?.trim() : null,
      listboxInBody: listbox ? listbox.closest('#ui-probe') === null : false,
      listboxId,
      optionCount: options.length,
      selected: options.map((option) => option.getAttribute('aria-selected')),
      disabledOptions: options
        .filter((option) => option.getAttribute('aria-disabled') === 'true')
        .map((option) => option.textContent.trim()),
      text: el.textContent.trim(),
      chevronSvg: el.querySelectorAll('svg').length,
      optionCheckSvgs: options.map((option) => option.querySelectorAll('svg').length),
      /** 选中行必须同时有底色 + 字重两个非颜色指示（不只靠对勾/颜色）。 */
      selectedRow: (() => {
        const picked = options.find((option) => option.getAttribute('aria-selected') === 'true');
        const plain = options.find((option) => option.getAttribute('aria-selected') === 'false');
        if (!picked || !plain) return null;
        const a = getComputedStyle(picked);
        const b = getComputedStyle(plain);
        return {
          bgChanged: a.backgroundColor !== b.backgroundColor,
          weight: Number(a.fontWeight),
          plainWeight: Number(b.fontWeight),
          rowHeight: Math.round(picked.getBoundingClientRect().height),
        };
      })(),
      font: style.fontFamily,
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      height: Math.round(el.getBoundingClientRect().height),
      radius: style.borderTopLeftRadius,
      model: window.__selectState.model,
    };
  });

// ── A. 静态：触发器语义 + 关闭态 ────────────────────────────
const closed = await readTrigger();
check(closed.haspopup === 'listbox', 'select.haspopup', String(closed.haspopup));
check(closed.expanded === 'false', 'select.closed.expanded', String(closed.expanded));
check(
  closed.activedescendant === null,
  'select.closed.no-activedescendant',
  String(closed.activedescendant),
);
check(closed.text.includes('电影'), 'select.closed.label', closed.text);
check(closed.height === 36, 'select.height', String(closed.height));
check(closed.chevronSvg === 1, 'select.chevron-icon', String(closed.chevronSvg));
check(closed.radius === '10px', 'select.radius', closed.radius);
check(
  closed.font.includes('system-ui') || closed.font.includes('Segoe'),
  'select.font-inherit',
  closed.font,
);

// ── B. 键盘打开：aria-controls / 活动项 ─────────────────────
await trigger.focus();
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(260);
const opened = await readTrigger();
// 选中项的对勾同样来自 UiIcon（曾经漏 import → 图标静默消失、无任何测试发现）
check(
  opened.optionCheckSvgs.filter((count) => count === 1).length >= 1,
  'select.option-check-icon',
  JSON.stringify(opened.optionCheckSvgs),
);
check(opened.expanded === 'true', 'select.open.expanded', String(opened.expanded));
check(
  opened.selectedRow?.bgChanged === true &&
    (opened.selectedRow?.weight ?? 0) > (opened.selectedRow?.plainWeight ?? 0) &&
    (opened.selectedRow?.rowHeight ?? 0) >= 36,
  'select.open.selected-row',
  JSON.stringify(opened.selectedRow),
);
check(opened.listboxId !== null, 'select.open.controls', String(opened.listboxId));
check(opened.listboxInBody, 'select.open.teleported', '弹层在 #ui-probe 之外（body）');
check(opened.optionCount === 4, 'select.open.options', String(opened.optionCount));
check(
  opened.activedescendant !== null,
  'select.open.activedescendant',
  String(opened.activedescendant),
);
check(opened.activeText !== null, 'select.open.active-label', String(opened.activeText));
check(opened.selected[0] === 'true', 'select.open.selected', opened.selected.join(','));
check(
  opened.disabledOptions.join() === '不可选',
  'select.open.disabled-option',
  opened.disabledOptions.join(','),
);

const beforeArrow = opened.activeText;
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(180);
const moved = await readTrigger();
check(
  moved.activeText !== beforeArrow,
  'select.arrow.active-moves',
  `${beforeArrow}→${moved.activeText}`,
);
check(moved.model === 'movie', 'select.arrow.no-activate', moved.model);

// ── C. Enter 选中并关闭，焦点回触发器 ───────────────────────
const activeBeforeEnter = (await readTrigger()).activeText;
await page.keyboard.press('Enter');
await page.waitForTimeout(260);
const chosen = await readTrigger();
check(chosen.model !== 'movie', 'select.enter.selects', `${chosen.model}（期望非初始值）`);
check(
  activeBeforeEnter !== null && chosen.text.includes(activeBeforeEnter),
  'select.enter.selects-active',
  `active=${activeBeforeEnter} label=${chosen.text}`,
);
check(chosen.expanded === 'false', 'select.enter.closes', String(chosen.expanded));

const focusAfterChoose = await page.evaluate(() => document.activeElement?.id ?? null);
check(
  focusAfterChoose === 'probe-select-box',
  'select.enter.focus-return',
  String(focusAfterChoose),
);

// ── D. Escape 关闭并保留原值 ────────────────────────────────
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(240);
await page.keyboard.press('Escape');
await page.waitForTimeout(240);
const escaped = await readTrigger();
check(escaped.expanded === 'false', 'select.escape.closes', String(escaped.expanded));
check(
  escaped.model === chosen.model,
  'select.escape.keeps-value',
  `${escaped.model} vs ${chosen.model}`,
);
const focusAfterEscape = await page.evaluate(() => document.activeElement?.id ?? null);
check(
  focusAfterEscape === 'probe-select-box',
  'select.escape.focus-return',
  String(focusAfterEscape),
);

// ── E. 点击外部关闭 ────────────────────────────────────────
await trigger.click();
await page.waitForTimeout(240);
await page.mouse.click(1100, 820);
await page.waitForTimeout(260);
const outside = await readTrigger();
check(outside.expanded === 'false', 'select.outside.closes', String(outside.expanded));

// ── F. 打开后输入字母：不应崩溃也不应产生非法状态 ─────────
await trigger.focus();
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(220);
await page.keyboard.press('z');
await page.waitForTimeout(160);
const afterLetter = await readTrigger();
check(
  afterLetter.expanded === 'true' || afterLetter.expanded === 'false',
  'select.typeahead.no-crash',
  String(afterLetter.expanded),
);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// ── G. 形状/禁用 ───────────────────────────────────────────
const pill = await page.evaluate(() => {
  const el = document.querySelector('#probe-select-pill');
  const style = getComputedStyle(el);
  return {
    radius: style.borderTopLeftRadius,
    height: Math.round(el.getBoundingClientRect().height),
  };
});
const pillRadius = Number.parseFloat(pill.radius);
check(
  Number.isFinite(pillRadius) && pillRadius >= pill.height / 2,
  'select.pill.radius',
  `${pill.radius}（height ${pill.height}）`,
);
const disabled = await page.evaluate(() => {
  const el = document.querySelector('#probe-select-disabled');
  el.click();
  return { expanded: el.getAttribute('aria-expanded'), disabled: el.disabled };
});
check(disabled.disabled === true, 'select.disabled.attr', String(disabled.disabled));
check(disabled.expanded === 'false', 'select.disabled.no-open', String(disabled.expanded));

// ── H. 焦点环 ──────────────────────────────────────────────
await trigger.focus();
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(180);
const ring = await page.evaluate(() => {
  const el = document.querySelector('#probe-select-box');
  const style = getComputedStyle(el);
  return {
    active: document.activeElement === el,
    style: style.outlineStyle,
    width: style.outlineWidth,
    color: style.outlineColor,
  };
});
check(ring.active, 'select.focus.active', String(ring.active));
check(
  ring.style === 'solid' && ring.width === '2px' && ring.color === 'rgb(0, 98, 204)',
  'select.focus-ring',
  JSON.stringify(ring),
);

// ── I. dark 主题下仍可读 ───────────────────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await page.evaluate(() => {
  const el = document.querySelector('#probe-select-box');
  const style = getComputedStyle(el);
  return { color: style.color, bg: style.backgroundColor, border: style.borderTopColor };
});
check(dark.color === 'rgb(255, 255, 255)', 'select.dark.text', dark.color);
check(dark.bg === 'rgb(28, 28, 30)', 'select.dark.surface', dark.bg);
await page.screenshot({
  path: `${SHOTS}/ui-select-dark.png`,
  clip: { x: 0, y: 0, width: 500, height: 260 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── J. 稳定性 ─────────────────────────────────────────────
check(consoleErrors.length === 0, 'select.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
