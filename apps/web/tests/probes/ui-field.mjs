/**
 * UiField 实测：label-for 接线、hint/error → aria-describedby / aria-invalid 自动注入、
 * error 覆盖 hint、切换不残留悬空 id、卸载时摘掉注入、无 forId 时回退到插槽内首个控件、
 * 间距 6px、错误文案走 danger-ink（对比度）、UA 边距已清。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-field.mjs）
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
  const Field = (await import(`/@fs/${webUi}/field/Field.vue`)).default;
  const Input = (await import(`/@fs/${webUi}/input/Input.vue`)).default;

  const state = vue.reactive({ hint: '手机号仅本机保存', error: '' });
  window.__fieldState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink);width:340px';
  document.body.appendChild(root);

  const app = vue.createApp({
    render: () =>
      vue.h('div', { style: 'display:flex;flex-direction:column' }, [
        vue.h(
          Field,
          {
            label: '手机号',
            forId: 'probe-field-input',
            hint: state.hint,
            error: state.error,
          },
          () => vue.h(Input, { inputId: 'probe-field-input', modelValue: '', placeholder: '138…' }),
        ),
        // 无 forId：回退到插槽内首个控件
        vue.h(Field, { label: '备注', hint: '回退接线' }, () =>
          vue.h(Input, { modelValue: '', placeholder: 'fallback' }),
        ),
      ]),
  });
  window.__fieldApp = app;
  app.mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { inputs: root.querySelectorAll('input').length };
}, WEB_UI);

check(mounted.inputs === 2, 'field.mount', String(mounted.inputs));

const readControl = (id) =>
  page.evaluate((inputId) => {
    const control = inputId ? document.getElementById(inputId) : null;
    const probe = document.querySelector('#ui-probe');
    const inputs = [...probe.querySelectorAll('input')];
    const target = control ?? inputs[1] ?? null;
    if (!target) return null;
    /** Field 根是 flex-col gap-1.5：契约用 computed row-gap 表达（6px），比量相邻盒更稳。 */
    const fieldRootGap = (root) => (root ? getComputedStyle(root).rowGap : null);
    const descriptionIds = (target.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((value) => value.length > 0);
    const descriptions = descriptionIds.map((descId) => {
      const el = document.getElementById(descId);
      const style = el ? getComputedStyle(el) : null;
      const token = (name) => {
        const div = document.createElement('div');
        div.style.color = `var(${name})`;
        document.body.appendChild(div);
        const color = getComputedStyle(div).color;
        div.remove();
        return color;
      };
      return {
        id: descId,
        text: el?.textContent?.trim() ?? null,
        role: el?.getAttribute('role') ?? null,
        margin: style?.margin ?? null,
        fontSize: style?.fontSize ?? null,
        color: style?.color ?? null,
        mutedToken: token('--ui-muted'),
        dangerToken: token('--ui-danger-ink'),
      };
    });
    const label = probe.querySelector(`label[for="${target.id}"]`);
    const anyLabel = target.closest('div')?.querySelector('label') ?? null;
    const fieldRoot = target.closest('div');
    const style = getComputedStyle(target);
    return {
      id: target.id,
      labelled: label !== null,
      anyLabel: anyLabel?.textContent?.trim() ?? null,
      rowGap: fieldRootGap(target.closest('div')),
      labelText: label?.textContent?.trim() ?? null,
      describedBy: target.getAttribute('aria-describedby'),
      invalid: target.getAttribute('aria-invalid'),
      descriptions,
      gapToHint:
        fieldRoot && descriptions.length > 0
          ? Math.round(
              document.getElementById(descriptions[0].id).getBoundingClientRect().top -
                target.getBoundingClientRect().bottom,
            )
          : null,
      font: style.fontFamily,
      fontSize: style.fontSize,
    };
  }, id);

// ── A. 基础接线：hint → aria-describedby ────────────────────
const withHint = await readControl('probe-field-input');
check(withHint !== null, 'field.exists');
check(
  withHint.labelled && withHint.labelText === '手机号',
  'field.label-for',
  JSON.stringify(withHint.labelText),
);
check(withHint.descriptions.length === 1, 'field.hint.describedby', String(withHint.describedBy));
check(
  withHint.descriptions[0]?.text === '手机号仅本机保存',
  'field.hint.text',
  withHint.descriptions[0]?.text,
);
check(
  withHint.descriptions[0]?.margin === '0px',
  'field.hint.margin',
  withHint.descriptions[0]?.margin,
);
check(
  withHint.descriptions[0]?.fontSize === '12px',
  'field.hint.font-size',
  withHint.descriptions[0]?.fontSize,
);
check(
  withHint.descriptions[0]?.color === withHint.descriptions[0]?.mutedToken,
  'field.hint.muted-token',
  `${withHint.descriptions[0]?.color} vs ${withHint.descriptions[0]?.mutedToken}`,
);
check(withHint.invalid === null, 'field.hint.no-invalid', String(withHint.invalid));
check(withHint.rowGap === '6px', 'field.hint.row-gap', String(withHint.rowGap));
check(
  withHint.gapToHint !== null && withHint.gapToHint >= 5 && withHint.gapToHint <= 8,
  'field.hint.gap',
  `${withHint.gapToHint}px`,
);

// ── B. error：替换描述、置 aria-invalid、role=alert、danger-ink ──
await page.evaluate(() => {
  window.__fieldState.error = '手机号格式不正确';
});
await page.waitForTimeout(220);
const withError = await readControl('probe-field-input');
check(
  withError.descriptions.length === 1,
  'field.error.describedby-single',
  String(withError.describedBy),
);
check(
  withError.descriptions[0]?.text === '手机号格式不正确',
  'field.error.text',
  withError.descriptions[0]?.text,
);
check(withError.invalid === 'true', 'field.error.aria-invalid', String(withError.invalid));
check(
  withError.descriptions[0]?.role === 'alert',
  'field.error.role-alert',
  String(withError.descriptions[0]?.role),
);
check(
  withError.descriptions[0]?.color === withError.descriptions[0]?.dangerToken,
  'field.error.danger-token',
  `${withError.descriptions[0]?.color} vs ${withError.descriptions[0]?.dangerToken}`,
);
check(
  withError.describedBy !== withHint.describedBy,
  'field.error.replaces-hint-id',
  `${withHint.describedBy} → ${withError.describedBy}`,
);
check(withError.rowGap === '6px', 'field.error.row-gap', String(withError.rowGap));

// ── C. 回到 hint：旧 error id 不得残留（无悬空引用）───────────
await page.evaluate(() => {
  window.__fieldState.error = '';
});
await page.waitForTimeout(220);
const backToHint = await readControl('probe-field-input');
check(
  backToHint.descriptions.length === 1,
  'field.switchback.single',
  String(backToHint.describedBy),
);
check(
  backToHint.describedBy === withHint.describedBy,
  'field.switchback.restores-hint',
  String(backToHint.describedBy),
);
check(backToHint.invalid === null, 'field.switchback.clears-invalid', String(backToHint.invalid));
check(
  !(backToHint.describedBy ?? '').includes(withError.descriptions[0]?.id ?? 'x'),
  'field.switchback.no-dangling',
  String(backToHint.describedBy),
);

// ── D. 无 forId：回退到插槽内首个控件 ──────────────────────
const fallback = await readControl(null);
check(
  fallback?.descriptions[0]?.text === '回退接线',
  'field.fallback.wired',
  fallback?.describedBy,
);
check(fallback?.anyLabel === '备注', 'field.fallback.label', String(fallback?.anyLabel));

// ── E. 卸载：注入的 id 必须摘掉 ─────────────────────────────
await page.evaluate(async () => {
  const target = document.getElementById('probe-field-input');
  window.__beforeUnmount = {
    describedBy: target.getAttribute('aria-describedby'),
    invalid: target.getAttribute('aria-invalid'),
  };
  window.__fieldApp.unmount();
  await new Promise((resolve) => setTimeout(resolve, 60));
});
const afterUnmount = await page.evaluate(() => ({
  before: window.__beforeUnmount,
  describedBy:
    document.getElementById('probe-field-input')?.getAttribute('aria-describedby') ?? null,
  invalid: document.getElementById('probe-field-input')?.getAttribute('aria-invalid') ?? null,
}));
check(
  afterUnmount.before.describedBy !== null,
  'field.unmount.precondition',
  String(afterUnmount.before.describedBy),
);
check(
  afterUnmount.describedBy === null,
  'field.unmount.clears-describedby',
  String(afterUnmount.describedBy),
);
check(afterUnmount.invalid === null, 'field.unmount.clears-invalid', String(afterUnmount.invalid));

// ── F. 稳定性 ─────────────────────────────────────────────
check(consoleErrors.length === 0, 'field.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
