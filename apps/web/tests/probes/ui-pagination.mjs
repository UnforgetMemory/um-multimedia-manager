/**
 * UiPagination 实测：默认文案/offset 文案、*跳至页码（jumpable）*、四种 hasPrev×hasNext 禁用组合、loading 文案与 role=status、
 * prev/next emit、焦点环 2px 品牌、dark 配色、nav[aria-label]、390 不溢出、UiButton 复用。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-pagination.mjs）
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
  const Pagination = (await import(`/@fs/${webUi}/pagination/Pagination.vue`)).default;

  const state = vue.reactive({ prev: 0, next: 0, jump: 0, lastJumpOffset: null });
  window.__pagerState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:grid;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const pager = (props) =>
    vue.h(Pagination, {
      ...props,
      onPrev: () => state.prev++,
      onNext: () => state.next++,
      onJump: (offset) => {
        state.jump += 1;
        state.lastJumpOffset = offset;
      },
    });

  const app = vue.createApp({
    render() {
      return vue.h('div', { style: 'display:contents' }, [
        vue.h('div', { 'data-probe': 'pager-default' }, [
          pager({ offset: 0, limit: 50, hasNext: true, ariaLabel: '分页' }),
        ]),
        vue.h('div', { 'data-probe': 'pager-offset' }, [
          pager({ offset: 50, limit: 50, hasPrev: true, hasNext: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-00' }, [pager({ offset: 0, limit: 20 })]),
        vue.h('div', { 'data-probe': 'pager-10' }, [
          pager({ offset: 0, limit: 20, hasPrev: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-01' }, [
          pager({ offset: 0, limit: 20, hasNext: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-11' }, [
          pager({ offset: 0, limit: 20, hasPrev: true, hasNext: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-total' }, [
          pager({ offset: 13400, limit: 50, total: 13443, hasPrev: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-total-first' }, [
          pager({ offset: 0, limit: 50, total: 13443, hasNext: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-loading' }, [
          pager({ offset: 0, limit: 50, hasPrev: true, hasNext: true, loading: true }),
        ]),
        vue.h('div', { 'data-probe': 'pager-labels' }, [
          pager({
            offset: 0,
            limit: 10,
            hasNext: true,
            loading: true,
            prevLabel: 'Prev',
            nextLabel: 'Next',
            statusLabel: '偏移 0',
            loadingLabel: 'Loading…',
            ariaLabel: '翻页',
          }),
        ]),
        vue.h('div', { 'data-probe': 'pager-jump' }, [
          pager({
            offset: 0,
            limit: 50,
            total: 13443,
            hasNext: true,
            jumpable: true,
            jumpLabel: '跳至页码',
          }),
        ]),
        vue.h('div', { 'data-probe': 'pager-jump-single' }, [
          pager({ offset: 0, limit: 50, total: 30, jumpable: true, jumpLabel: '跳至页码' }),
        ]),
        vue.h('div', { 'data-probe': 'pager-390', style: 'width:358px' }, [
          pager({ offset: 0, limit: 50, hasNext: true }),
        ]),
      ]);
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { vueUrl, navs: root.querySelectorAll('nav').length };
}, WEB_UI);
check(mounted.navs === 13, 'probe.mount', JSON.stringify(mounted));

const read = (probe) =>
  page.evaluate((id) => {
    const item = document.querySelector(`[data-probe="${id}"]`);
    const nav = item.querySelector('nav');
    const buttons = [...nav.querySelectorAll('button')];
    const s = (el) => getComputedStyle(el);
    const status = nav.querySelector('span[aria-live]');
    const live = nav.querySelector('span[role="status"]');
    return {
      tag: nav.tagName.toLowerCase(),
      ariaLabel: nav.getAttribute('aria-label'),
      ariaBusy: nav.getAttribute('aria-busy'),
      flexWrap: s(nav).flexWrap,
      font: s(nav).fontFamily,
      fontSize: s(nav).fontSize,
      buttons: buttons.map((b) => ({
        text: b.textContent.trim(),
        disabled: b.disabled,
        radius: s(b).borderTopLeftRadius,
        fontSize: s(b).fontSize,
        bg: s(b).backgroundColor,
        color: s(b).color,
        outline: `${s(b).outlineStyle} ${s(b).outlineWidth} ${s(b).outlineColor} ${s(b).outlineOffset}`,
        transition: s(b).transitionProperty,
      })),
      statusText: status?.textContent?.trim() ?? '',
      jump: (() => {
        const input = nav.querySelector('input');
        if (!input) return null;
        const label = input.id ? document.querySelector(`label[for="${input.id}"]`) : null;
        return {
          labelText: label?.textContent?.trim() ?? '',
          value: input.value,
          height: Math.round(input.getBoundingClientRect().height),
          textAlign: s(input).textAlign,
          borderColor: s(input).borderTopColor,
          bg: s(input).backgroundColor,
          outline: `${s(input).outlineStyle} ${s(input).outlineWidth} ${s(input).outlineColor} ${s(input).outlineOffset}`,
          disabled: input.disabled,
          describedBy: input.getAttribute('aria-describedby'),
          hintText: (() => {
            const id = input.getAttribute('aria-describedby');
            return id ? (document.getElementById(id)?.textContent?.trim() ?? '') : '';
          })(),
        };
      })(),
      statusLive: status?.getAttribute('aria-live') ?? '',
      statusColor: status ? s(status).color : '',
      loadingText: live?.textContent?.trim() ?? '',
      loadingRole: live?.getAttribute('role') ?? '',
      navWidth: nav.getBoundingClientRect().width,
      navScrollWidth: nav.scrollWidth,
      navClientWidth: nav.clientWidth,
      events: { prev: window.__pagerState.prev, next: window.__pagerState.next },
      bodyFont: getComputedStyle(document.body).fontFamily,
    };
  }, probe);

/* 1. 默认文案 / 语义 / 复用 UiButton */
let d = await read('pager-default');
check(
  d.tag === 'nav' && d.ariaLabel === '分页',
  'pager.nav',
  JSON.stringify({ tag: d.tag, label: d.ariaLabel }),
);
check(d.statusText === '1–50', 'pager.default.status', d.statusText);
check(d.statusLive === 'polite', 'pager.status.live', d.statusLive);
check(d.flexWrap === 'wrap', 'pager.flex-wrap', d.flexWrap);
check(d.font === d.bodyFont && !/Arial/i.test(d.font), 'pager.font', d.font);
check(d.fontSize === '13px', 'pager.font-size', d.fontSize);
check(
  d.buttons.length === 2 && d.buttons[0].text === '‹' && d.buttons[1].text === '›',
  'pager.buttons',
  JSON.stringify(d.buttons.map((b) => b.text)),
);
check(
  d.buttons.every((b) => parseFloat(b.radius) >= 9999),
  'pager.reuse-uibutton.radius',
  JSON.stringify(d.buttons.map((b) => b.radius)),
);
check(
  d.buttons.every((b) => b.fontSize === '12px'),
  'pager.reuse-uibutton.size',
  JSON.stringify(d.buttons.map((b) => b.fontSize)),
);

/* 2. offset 文案 */
const o = await read('pager-offset');
check(o.statusText === '51–100', 'pager.offset.status', o.statusText);

/* 3. 四种禁用组合 */
const combos = [
  ['pager-00', false, false],
  ['pager-10', true, false],
  ['pager-01', false, true],
  ['pager-11', true, true],
];
for (const [id, hasPrev, hasNext] of combos) {
  const row = await read(id);
  check(
    row.buttons[0].disabled === !hasPrev,
    `pager.disabled.prev.${id}`,
    `${row.buttons[0].disabled}/${hasPrev}`,
  );
  check(
    row.buttons[1].disabled === !hasNext,
    `pager.disabled.next.${id}`,
    `${row.buttons[1].disabled}/${hasNext}`,
  );
}
check(
  d.buttons[0].disabled === true && d.buttons[1].disabled === false,
  'pager.default.disabled',
  JSON.stringify(d.buttons.map((b) => b.disabled)),
);

/* 3b. 大数据集（total）：首/尾页 + 「第 X / Y 页」，边界页各自禁用 */
{
  const readPager = (probeId) =>
    page.evaluate((id) => {
      const host = document.querySelector(`[data-probe="${id}"]`);
      const nav = host?.querySelector('nav');
      if (!nav) return null;
      const buttons = [...nav.querySelectorAll('button')].map((button) => ({
        text: button.textContent.trim(),
        disabled: button.disabled,
      }));
      return { buttons, text: nav.textContent.replace(/\s+/g, ' ').trim() };
    }, probeId);
  const lastPage = await readPager('pager-total');
  const firstPage = await readPager('pager-total-first');
  check(lastPage !== null && firstPage !== null, 'pager.total.exists', '找不到多页探针');
  if (lastPage && firstPage) {
    check(lastPage.buttons.length === 4, 'pager.total.buttons', String(lastPage.buttons.length));
    check(
      lastPage.buttons.map((button) => button.text).join('/') === '«/‹/›/»',
      'pager.total.order',
      lastPage.buttons.map((button) => button.text).join('/'),
    );
    check(lastPage.text.includes('269 / 269'), 'pager.total.page-text', lastPage.text);
    check(
      lastPage.buttons.find((button) => button.text === '«')?.disabled === false &&
        lastPage.buttons.find((button) => button.text === '‹')?.disabled === false &&
        lastPage.buttons.find((button) => button.text === '›')?.disabled === true &&
        lastPage.buttons.find((button) => button.text === '»')?.disabled === true,
      'pager.total.last-page-disabled',
      JSON.stringify(lastPage.buttons),
    );
    check(firstPage.text.includes('1 / 269'), 'pager.total.first-page-text', firstPage.text);
    check(
      firstPage.buttons.find((button) => button.text === '«')?.disabled === true &&
        firstPage.buttons.find((button) => button.text === '‹')?.disabled === true &&
        firstPage.buttons.find((button) => button.text === '›')?.disabled === false &&
        firstPage.buttons.find((button) => button.text === '»')?.disabled === false,
      'pager.total.first-page-disabled',
      JSON.stringify(firstPage.buttons),
    );
    // 未提供 total 时不应出现首/尾页（向后兼容）
    const plain = await page.evaluate(() => {
      const nav = document.querySelector('[data-probe="pager-default"] nav');
      return [...(nav?.querySelectorAll('button') ?? [])].map((button) =>
        button.textContent.trim(),
      );
    });
    check(plain.join('/') === '‹/›', 'pager.total.optional', plain.join('/'));
  }
}

/* 4. loading 文案 + role=status + aria-busy + 双禁用 */
const l = await read('pager-loading');
check(
  l.buttons.every((b) => b.disabled === true),
  'pager.loading.buttons',
  JSON.stringify(l.buttons.map((b) => b.disabled)),
);
check(
  l.loadingText === 'Loading…' && l.loadingRole === 'status',
  'pager.loading.status',
  JSON.stringify({ text: l.loadingText, role: l.loadingRole }),
);
check(l.ariaBusy === 'true', 'pager.loading.aria-busy', String(l.ariaBusy));

/* 5. 自定义标签 */
const c = await read('pager-labels');
check(c.ariaLabel === '翻页', 'pager.custom.aria-label', String(c.ariaLabel));
check(
  c.buttons[0].text === 'Prev' && c.buttons[1].text === 'Next',
  'pager.custom.buttons',
  JSON.stringify(c.buttons.map((b) => b.text)),
);
check(c.statusText === '偏移 0', 'pager.custom.status', c.statusText);
check(c.loadingText === 'Loading…', 'pager.custom.loading', c.loadingText);

/* 6. emit prev/next 各一次 + 禁用不触发 */
const before = await read('pager-offset');
await page.locator('[data-probe="pager-offset"] button').nth(0).click();
await page.waitForTimeout(100);
await page.locator('[data-probe="pager-offset"] button').nth(1).click();
await page.waitForTimeout(100);
const after = await read('pager-offset');
check(
  after.events.prev === before.events.prev + 1 && after.events.next === before.events.next + 1,
  'pager.emit',
  JSON.stringify(after.events),
);
const disabledBefore = (await read('pager-00')).events.prev;
await page
  .locator('[data-probe="pager-00"] button')
  .nth(0)
  .click({ force: true })
  .catch(() => {});
await page.waitForTimeout(100);
const disabledAfter = (await read('pager-00')).events.prev;
check(
  disabledAfter === disabledBefore,
  'pager.disabled.no-emit',
  `${disabledBefore}→${disabledAfter}`,
);

/* 7. 焦点环 2px 品牌 */
await page.keyboard.press('Tab');
await page.evaluate(() => document.querySelector('[data-probe="pager-offset"] button').focus());
await page.waitForTimeout(220);
const ringRow = await read('pager-offset');
const ring = ringRow.buttons[0].outline;
check(ring === 'solid 2px rgb(0, 98, 204) 2px', 'pager.focus-ring', ring);
check(
  !/(outline|all)/.test(ringRow.buttons[0].transition),
  'pager.focus-transition',
  ringRow.buttons[0].transition,
);

/* 8. 390 不溢出 */
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(250);
const mobile = await read('pager-390');
check(
  mobile.navScrollWidth <= mobile.navClientWidth,
  'pager.390.no-overflow',
  `${mobile.navScrollWidth}/${mobile.navClientWidth}`,
);
check(mobile.navWidth <= 390, 'pager.390.width', String(mobile.navWidth));
check(mobile.flexWrap === 'wrap', 'pager.390.wrap', mobile.flexWrap);
await page.setViewportSize({ width: 1440, height: 1000 });

/* 9. dark 配色 + 焦点环 */
// 等过渡真正结束（Web Animations 判据）
await setTheme(page, 'dark', () => null);
const dark = await read('pager-offset');
check(dark.statusColor === 'rgb(142, 142, 147)', 'pager.dark.status', dark.statusColor);
await page.evaluate(() => document.querySelector('[data-probe="pager-offset"] button').focus());
await page.waitForTimeout(220);
const darkRing = (await read('pager-offset')).buttons[0].outline;
check(darkRing === 'solid 2px rgb(74, 158, 255) 2px', 'pager.dark.focus-ring', darkRing);
await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

/* 10. 跳至页码：仅多页 + jumpable 时出现；Enter 提交；越界夹取；非数字忽略 */
const jumpRow = await read('pager-jump');
check(jumpRow.jump !== null, 'pager.jump.exists');
check(jumpRow.jump?.labelText === '跳至页码', 'pager.jump.label', String(jumpRow.jump?.labelText));
check(jumpRow.jump?.value === '1', 'pager.jump.initial-value', String(jumpRow.jump?.value));
check(jumpRow.jump?.height === 30, 'pager.jump.height', String(jumpRow.jump?.height));
check(jumpRow.jump?.textAlign === 'center', 'pager.jump.align', String(jumpRow.jump?.textAlign));
const singleRow = await read('pager-jump-single');
check(singleRow.jump === null, 'pager.jump.hidden-single-page', JSON.stringify(singleRow.jump));
check(
  jumpRow.jump?.describedBy !== null,
  'pager.jump.range-describedby',
  String(jumpRow.jump?.describedBy),
);
check(
  jumpRow.jump?.hintText === 'Range 1–269',
  'pager.jump.range-hint-text',
  String(jumpRow.jump?.hintText),
);
const plainRow = await read('pager-offset');
check(plainRow.jump === null, 'pager.jump.hidden-when-not-jumpable', JSON.stringify(plainRow.jump));

const jumpInput = page.locator('[data-probe="pager-jump"] input');
await jumpInput.fill('5');
await jumpInput.press('Enter');
await page.waitForTimeout(180);
const jumpState = await page.evaluate(() => ({
  jump: window.__pagerState.jump,
  offset: window.__pagerState.lastJumpOffset,
  value: document.querySelector('[data-probe="pager-jump"] input')?.value ?? null,
}));
check(jumpState.jump === 1, 'pager.jump.emits', String(jumpState.jump));
check(jumpState.offset === 200, 'pager.jump.offset', String(jumpState.offset));
check(jumpState.value === '5', 'pager.jump.keeps-value', String(jumpState.value));

// 越界：999 → 夹到最后一页 269（offset 13400）
await jumpInput.fill('999');
await jumpInput.press('Enter');
await page.waitForTimeout(180);
const clamped = await page.evaluate(() => ({
  offset: window.__pagerState.lastJumpOffset,
  value: document.querySelector('[data-probe="pager-jump"] input')?.value ?? null,
}));
check(clamped.offset === 13400, 'pager.jump.clamp-max', String(clamped.offset));
check(clamped.value === '269', 'pager.jump.clamp-value', String(clamped.value));

// 非数字被过滤 + Enter 回落当前页（offset 未提供 total 语义时停在 1）
await jumpInput.fill('abc');
check(
  (await jumpInput.inputValue()) === '',
  'pager.jump.digits-only',
  await jumpInput.inputValue(),
);
await jumpInput.press('Enter');
await page.waitForTimeout(150);
check(
  (await jumpInput.inputValue()) === '1',
  'pager.jump.reset-non-numeric',
  await jumpInput.inputValue(),
);

console.log(
  JSON.stringify(
    {
      default: {
        status: d.statusText,
        buttons: d.buttons.map((b) => ({ text: b.text, disabled: b.disabled })),
      },
      offset: o.statusText,
      loading: { text: l.loadingText, role: l.loadingRole, busy: l.ariaBusy },
      emits: after.events,
      focusRing: ring,
      dark: { status: dark.statusColor, ring: darkRing },
      mobile: {
        width: mobile.navWidth,
        scroll: mobile.navScrollWidth,
        client: mobile.navClientWidth,
      },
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
