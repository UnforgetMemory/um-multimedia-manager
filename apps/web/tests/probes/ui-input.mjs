/**
 * UiInput / UiTextarea 实测：静态契约、invalid/disabled/hover/focus-within 状态、v-model 双向、
 * Textarea 的 UA 清理与焦点环、dark 令牌、clearable、type=number 步进器、Enter 转发、aria-required。
 *
 * 机制（浏览器/夹具/read）在 `helpers/input-lab.mjs`（ADR-073）。
 */
import { page, check, SHOTS, read, finish } from './helpers/input-lab.mjs';

// ── A. 静态契约 ────────────────────────────────────────────
const base = await read();
check(base.box?.tag === 'input', 'input.tag', String(base.box?.tag));
check(base.box?.shellHeight === 36, 'input.height', String(base.box?.shellHeight));
check(base.box?.shellRadius === '10px', 'input.radius-box', String(base.box?.shellRadius));
check(
  Number.parseFloat(base.pill?.shellRadius ?? '0') >= (base.pill?.shellHeight ?? 0) / 2,
  'input.radius-pill',
  String(base.pill?.shellRadius),
);
check(
  base.box?.shellBorder === base.tokens.controlLine,
  'input.border-control-line',
  `${base.box?.shellBorder} vs ${base.tokens.controlLine}`,
);
check(
  base.box?.shellBg === base.tokens.surface,
  'input.bg-surface',
  `${base.box?.shellBg} vs ${base.tokens.surface}`,
);
check(base.box?.value === '初始值', 'input.value', String(base.box?.value));
check(
  base.box?.placeholderColor === base.tokens.muted,
  'input.placeholder-muted',
  `${base.box?.placeholderColor} vs ${base.tokens.muted}`,
);
check(
  base.box?.inputFont.includes('system-ui') || base.box?.inputFont.includes('Segoe'),
  'input.font-inherit',
  String(base.box?.inputFont),
);
check(base.pill?.ariaLabel === '搜索', 'input.aria-label', String(base.pill?.ariaLabel));
check(
  base.api?.inputClass.includes('probe-inner-control'),
  'input.api.class',
  base.api?.inputClass,
);
check(base.api?.name === 'probe-search', 'input.api.name', String(base.api?.name));
check(base.api?.autocomplete === 'off', 'input.api.autocomplete', String(base.api?.autocomplete));
check(base.api?.title === 'Search title', 'input.api.title', String(base.api?.title));
check(
  base.api?.min === '1' && base.api?.max === '10',
  'input.api.range',
  `${base.api?.min}/${base.api?.max}`,
);

const apiBehavior = await page.evaluate(() => {
  const input = document.querySelector('#probe-input-api');
  const component = window.__inputApi.value;
  input.focus();
  input.setSelectionRange(1, 1);
  const selectionStart = component.getSelectionStart();
  component.setSelectionRange(2, 2);
  const movedSelectionStart = component.getSelectionStart();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  input.blur();
  component.focus();
  return {
    value: component.getValue(),
    selectionStart,
    movedSelectionStart,
    focus: document.activeElement === input,
    events: window.__inputApiEvents,
    exposed: ['focus', 'getValue', 'getSelectionStart', 'setSelectionRange'].every(
      (key) => typeof component[key] === 'function',
    ),
    innerRef: input !== null,
  };
});
check(apiBehavior.exposed, 'input.api.exposed-methods', JSON.stringify(apiBehavior));
check(apiBehavior.innerRef, 'input.api.inner-native-ref', JSON.stringify(apiBehavior));
check(apiBehavior.value === 'abc', 'input.api.get-value', JSON.stringify(apiBehavior));
check(
  apiBehavior.selectionStart === 1 && apiBehavior.movedSelectionStart === 2,
  'input.api.selection',
  JSON.stringify(apiBehavior),
);
check(apiBehavior.focus, 'input.api.focus', JSON.stringify(apiBehavior));
check(
  apiBehavior.events.keys.includes('Enter') && apiBehavior.events.enters === 1,
  'input.api.enter-events',
  JSON.stringify(apiBehavior.events),
);
check(apiBehavior.events.blurs === 1, 'input.api.blur-event', JSON.stringify(apiBehavior.events));

// ── B. invalid：aria-invalid + danger 令牌 ─────────────────
check(base.invalid?.invalid === 'true', 'input.invalid.aria', String(base.invalid?.invalid));
check(
  base.invalid?.shellBorder === base.tokens.danger,
  'input.invalid.danger-border',
  `${base.invalid?.shellBorder} vs ${base.tokens.danger}`,
);

// ── C. disabled：原生 disabled + 不残留 hover ───────────────
check(base.disabled?.disabled === true, 'input.disabled.attr', String(base.disabled?.disabled));
check(
  base.disabled?.cursor === 'not-allowed',
  'input.disabled.cursor',
  String(base.disabled?.cursor),
);
check(
  base.disabled?.shellOpacity === '0.6',
  'input.disabled.opacity',
  String(base.disabled?.shellOpacity),
);

// ── D. hover：非 disabled 的描边变化；disabled 不变 ────────
const hoverBefore = await read();
await page.locator('[data-kind="box"] input').hover();
await page.waitForTimeout(240);
const hoverAfter = await read();
check(
  hoverBefore.box?.shellBorder !== hoverAfter.box?.shellBorder,
  'input.hover.border',
  `${hoverBefore.box?.shellBorder} → ${hoverAfter.box?.shellBorder}`,
);
const disabledHover = await page.evaluate(() => {
  const input = document.querySelector('#probe-input-disabled');
  return { border: getComputedStyle(input.parentElement).borderTopColor };
});
check(
  hoverBefore.disabled?.shellBorder === disabledHover.border,
  'input.disabled.no-hover-residue',
  `${hoverBefore.disabled?.shellBorder} vs ${disabledHover.border}`,
);
await page.mouse.move(5, 5);
await page.waitForTimeout(200);

// ── E. focus-within：壳上 2px 品牌环（进度：输入本身不画环）──
await page.locator('[data-kind="box"] input').focus();
await page.waitForTimeout(240);
const focused = await read();
check(
  focused.box?.shellOutline.startsWith('solid 2px') &&
    focused.box?.shellOutline.includes(base.tokens.brand.replace('rgb', 'rgb')),
  'input.focus.ring-on-shell',
  String(focused.box?.shellOutline),
);
check(
  focused.box?.shellBorder === base.tokens.brand,
  'input.focus.border-brand',
  `${focused.box?.shellBorder} vs ${base.tokens.brand}`,
);
const focusedInputOutline = await page.evaluate(() => {
  const input = document.querySelector('#probe-input-box');
  const s = getComputedStyle(input);
  return `${s.outlineStyle} ${s.outlineWidth}`;
});
check(
  focusedInputOutline.startsWith('none') || focusedInputOutline.startsWith('0px'),
  'input.focus.no-inner-ring',
  focusedInputOutline,
);

// ── F. v-model 双向 ────────────────────────────────────────
await page.locator('[data-kind="box"] input').fill('改过的值');
await page.waitForTimeout(180);
const typed = await page.evaluate(() => window.__inputState.text);
check(typed === '改过的值', 'input.vmodel', typed);

// ── G. Textarea：UA 清理 / 行数 / resize / invalid / disabled ─
check(base.area?.rows === 3, 'textarea.rows', String(base.area?.rows));
check(base.area?.radius === '10px', 'textarea.radius', String(base.area?.radius));
check(base.area?.resize === 'vertical', 'textarea.resize', String(base.area?.resize));
check(
  base.area?.font.includes('system-ui') || base.area?.font.includes('Segoe'),
  'textarea.font',
  String(base.area?.font),
);
check(
  base.area?.border === base.tokens.controlLine,
  'textarea.border',
  `${base.area?.border} vs ${base.tokens.controlLine}`,
);
check(
  base.area?.bg === base.tokens.surface2,
  'textarea.bg',
  `${base.area?.bg} vs ${base.tokens.surface2}`,
);
check(
  base.area?.placeholderColor === base.tokens.muted,
  'textarea.placeholder',
  `${base.area?.placeholderColor} vs ${base.tokens.muted}`,
);
check(base.area?.ariaLabel === '短评', 'textarea.aria-label', String(base.area?.ariaLabel));
check(
  base.areaInvalid?.invalid === 'true',
  'textarea.invalid.aria',
  String(base.areaInvalid?.invalid),
);
check(
  base.areaInvalid?.border === base.tokens.danger,
  'textarea.invalid.danger',
  `${base.areaInvalid?.border} vs ${base.tokens.danger}`,
);
check(
  base.areaDisabled?.disabled === true,
  'textarea.disabled.attr',
  String(base.areaDisabled?.disabled),
);
check(
  base.areaDisabled?.cursor === 'not-allowed',
  'textarea.disabled.cursor',
  String(base.areaDisabled?.cursor),
);
check(
  base.areaDisabled?.opacity === '0.6',
  'textarea.disabled.opacity',
  String(base.areaDisabled?.opacity),
);

// ── H. Textarea 焦点环在本体（带 offset）───────────────────
await page.locator('[data-kind="area"]').focus();
await page.waitForTimeout(200);
const areaRing = await page.evaluate(() => {
  const area = document.querySelector('[data-kind="area"]');
  const s = getComputedStyle(area);
  return {
    style: s.outlineStyle,
    width: s.outlineWidth,
    color: s.outlineColor,
    offset: s.outlineOffset,
  };
});
check(
  areaRing.style === 'solid' && areaRing.width === '2px' && areaRing.color === 'rgb(0, 98, 204)',
  'textarea.focus-ring',
  JSON.stringify(areaRing),
);

// ── I. dark：surface/line/brand 令牌仍生效 ─────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await read();
check(
  dark.box?.shellBg === dark.tokens.surface,
  'input.dark.surface',
  `${dark.box?.shellBg} vs ${dark.tokens.surface}`,
);
check(
  dark.area?.bg === dark.tokens.surface2,
  'textarea.dark.surface',
  `${dark.area?.bg} vs ${dark.tokens.surface2}`,
);
check(
  dark.box?.shellBorder === dark.tokens.controlLine,
  'input.dark.border',
  `${dark.box?.shellBorder} vs ${dark.tokens.controlLine}`,
);
await page.screenshot({
  path: `${SHOTS}/ui-input-dark.png`,
  clip: { x: 0, y: 0, width: 520, height: 760 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── I2. clearable 清空按钮 ───────────────────────────────
const clearBase = await read();
check(
  clearBase.clearable?.value === '可清空的搜索',
  'input.clear.value',
  String(clearBase.clearable?.value),
);
check(clearBase.clearable?.button !== null, 'input.clear.visible-when-non-empty');
check(
  clearBase.clearable?.button?.ariaLabel === '清除搜索',
  'input.clear.aria-label',
  String(clearBase.clearable?.button?.ariaLabel),
);
check(
  clearBase.clearable?.button?.glyphHidden === 'true',
  'input.clear.glyph-decorative',
  String(clearBase.clearable?.button?.glyphHidden),
);
check(
  clearBase.clearable?.button?.width === 24 && clearBase.clearable?.button?.height === 24,
  'input.clear.size',
  `${clearBase.clearable?.button?.width}x${clearBase.clearable?.button?.height}`,
);
// rounded-full 的计算值在 Chromium 里是钳制后的天文数字（3.35544e+07px），按"足够大"判圆
check(
  Number.parseFloat(clearBase.clearable?.button?.radius ?? '0') >= 1e7,
  'input.clear.round',
  String(clearBase.clearable?.button?.radius),
);
check(
  clearBase.clearable?.button?.type === 'button',
  'input.clear.type',
  String(clearBase.clearable?.button?.type),
);
check(
  clearBase.clearable?.button?.bg === 'rgba(0, 0, 0, 0)',
  'input.clear.transparent',
  String(clearBase.clearable?.button?.bg),
);
check(
  clearBase.clearableEmpty?.button === null,
  'input.clear.hidden-when-empty',
  String(clearBase.clearableEmpty?.button),
);

// 点击清空：model 变空 → 按钮消失 → 焦点回到输入框
await page.locator('[data-kind="clearable"] button').click();
await page.waitForTimeout(200);
const cleared = await page.evaluate(() => ({
  model: window.__inputState.clear,
  hasButton: !!document.querySelector('[data-kind="clearable"] button'),
  focusedId: document.activeElement?.id ?? null,
}));
check(cleared.model === '', 'input.clear.clears-model', String(cleared.model));
check(cleared.hasButton === false, 'input.clear.button-disappears', String(cleared.hasButton));
check(
  cleared.focusedId === 'probe-input-clearable',
  'input.clear.focus-returns',
  String(cleared.focusedId),
);

// ── I3. type=number：压掉原生步进器，但键盘步进保留 ──────
const numberBase = await read();
check(numberBase.number?.tag === 'input', 'input.number.tag', String(numberBase.number?.tag));
check(
  numberBase.number?.appearance === 'textfield',
  'input.number.spinner-suppressed',
  String(numberBase.number?.appearance),
);
await page.locator('[data-kind="number"] input').focus();
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(150);
const up = await page.evaluate(() => window.__inputState.number);
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(150);
const down = await page.evaluate(() => window.__inputState.number);
// 原生 number 输入经 v-model 可能回来 number/string（Vue 对 type=number 会转数字），统一按字符串比
check(String(up) === '6', 'input.number.arrow-up-steps', String(up));
check(String(down) === '5', 'input.number.arrow-down-steps', String(down));

// ── I4. 键盘事件转发：keydown 全量、enter 只在 Enter ─────
await page.locator('[data-kind="enter"] input').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(120);
await page.keyboard.press('a');
await page.waitForTimeout(120);
const forwarded = await page.evaluate(() => window.__inputEnter);
check(
  forwarded?.down?.includes('Enter') && forwarded?.down?.includes('a'),
  'input.enter.keydown-forwarded',
  JSON.stringify(forwarded?.down),
);
check(
  JSON.stringify(forwarded?.enter) === JSON.stringify(['Enter']),
  'input.enter.only-enter',
  JSON.stringify(forwarded?.enter),
);

// ── I5. required → 原生 input 的 aria-required ─────────────
const requiredAttr = await page.evaluate(
  () =>
    document.querySelector('[data-kind="required"] input')?.getAttribute('aria-required') ?? null,
);
check(requiredAttr === 'true', 'input.required.aria-required', String(requiredAttr));

await finish();
