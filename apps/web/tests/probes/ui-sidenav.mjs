/**
 * UiSideNav 实测：`<nav aria-label>` + `<ul>/<li>` + 按钮列表语义、唯一 `aria-current="page"`、
 * 计数徽标、无 preflight 下的 UA 清理（list-style none / margin / padding / 字体继承）、
 * 每项都可 Tab（与 UiNav 的 roving 不同）、点击选中、空态文案、选中态与 hover 区分、dark 配色。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-sidenav.mjs）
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
  const SideNav = (await import(`/@fs/${webUi}/side-nav/SideNav.vue`)).default;

  const state = vue.reactive({
    store: 'douban_movie',
    empty: '',
    emptyItems: [],
  });
  window.__sideNavState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;gap:24px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const items = [
    { value: 'douban_movie', label: 'douban_movie', count: 13443 },
    { value: 'neodb_movie', label: 'neodb_movie', count: 1155 },
    { value: 'bangumi_tv', label: 'bangumi_tv', count: 2 },
    { value: 'tmdb_movie', label: 'tmdb_movie' },
  ];

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;gap:24px;align-items:flex-start' }, [
          vue.h('div', { style: 'width:240px' }, [
            vue.h(SideNav, {
              modelValue: state.store,
              'onUpdate:modelValue': (value) => {
                state.store = value;
              },
              items,
              label: '库列表',
            }),
          ]),
          vue.h('div', { style: 'width:240px' }, [
            vue.h(SideNav, {
              modelValue: state.empty,
              'onUpdate:modelValue': (value) => {
                state.empty = value;
              },
              items: state.emptyItems,
              label: '空库列表',
              emptyText: '还没有任何库',
            }),
          ]),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { navs: root.querySelectorAll('nav').length };
}, WEB_UI);

check(mounted.navs === 2, 'sidenav.mount', String(mounted.navs));

const read = () =>
  page.evaluate(() => {
    const navs = [...document.querySelectorAll('#ui-probe nav')];
    const nav = navs.find((el) => el.getAttribute('aria-label') === '库列表');
    const ul = nav?.querySelector('ul');
    const list = [...(nav?.querySelectorAll('li') ?? [])];
    const buttons = [...(nav?.querySelectorAll('li button') ?? [])];
    const style = (el) => getComputedStyle(el);
    const selected = buttons.find((button) => button.getAttribute('aria-current') === 'page');
    const unselected = buttons.find((button) => button.getAttribute('aria-current') === null);
    const emptyNav = navs.find((el) => el.getAttribute('aria-label') === '空库列表');
    return {
      ariaLabel: nav?.getAttribute('aria-label') ?? null,
      currentCount: buttons.filter((button) => button.getAttribute('aria-current') === 'page')
        .length,
      currentLabel: selected?.textContent?.trim() ?? null,
      itemCount: list.length,
      // 结构：外层 span（可选图标 + 文本）+ 可选计数 span；图标是消费方组件、无文本。
      labels: buttons.map(
        (button) =>
          button.querySelector('span span')?.textContent?.trim() ??
          button.querySelector('span')?.textContent?.trim() ??
          '',
      ),
      counts: buttons.map((button) => {
        // 有计数时 span 数为 3（外层/文本/计数）；无计数时只有 2 个。
        const spans = button.querySelectorAll('span');
        return spans.length >= 3 ? spans[spans.length - 1].textContent.trim() : null;
      }),
      listStyle: ul ? style(ul).listStyleType : null,
      ulMargin: ul ? style(ul).margin : null,
      ulPadding: ul ? style(ul).paddingLeft : null,
      ulGap: ul ? style(ul).rowGap : null,
      itemTag: list[0]?.tagName.toLowerCase() ?? null,
      buttonFont: buttons[0] ? style(buttons[0]).fontFamily : null,
      buttonWidth: buttons[0] ? Math.round(buttons[0].getBoundingClientRect().width) : null,
      buttonHeight: buttons[0] ? Math.round(buttons[0].getBoundingClientRect().height) : null,
      buttonRadius: buttons[0] ? style(buttons[0]).borderTopLeftRadius : null,
      selectedBg: selected ? style(selected).backgroundColor : null,
      unselectedBg: unselected ? style(unselected).backgroundColor : null,
      selectedBorder: selected ? style(selected).borderTopColor : null,
      unselectedBorder: unselected ? style(unselected).borderTopColor : null,
      selectedWeight: selected ? style(selected).fontWeight : null,
      unselectedWeight: unselected ? style(unselected).fontWeight : null,
      tabbable: buttons.filter((button) => button.tabIndex === 0).length,
      emptyText: emptyNav?.textContent?.trim() ?? null,
      emptyHasList: emptyNav?.querySelector('ul') !== null,
      emptyParagraphMargin: emptyNav?.querySelector('p')
        ? style(emptyNav.querySelector('p')).margin
        : null,
      model: window.__sideNavState.store,
    };
  });

// ── A. 结构与语义 ──────────────────────────────────────────
const base = await read();
check(base.ariaLabel === '库列表', 'sidenav.aria-label', String(base.ariaLabel));
check(base.itemCount === 4, 'sidenav.items', String(base.itemCount));
check(base.itemTag === 'li', 'sidenav.li', String(base.itemTag));
check(
  base.labels.join('|') === 'douban_movie|neodb_movie|bangumi_tv|tmdb_movie',
  'sidenav.labels',
  base.labels.join('|'),
);
check(
  base.counts.slice(0, 3).join('|') === '13443|1155|2',
  'sidenav.counts',
  base.counts.join('|'),
);
check(base.counts[3] === null, 'sidenav.count-absent', String(base.counts[3]));
check(base.currentCount === 1, 'sidenav.current-unique', String(base.currentCount));
check(
  base.currentLabel?.startsWith('douban_movie'),
  'sidenav.current-label',
  String(base.currentLabel),
);

// ── B. 无 preflight 的 UA 清理 ─────────────────────────────
check(base.listStyle === 'none', 'sidenav.ua.list-style', String(base.listStyle));
check(base.ulMargin === '0px', 'sidenav.ua.margin', String(base.ulMargin));
check(base.ulPadding === '0px', 'sidenav.ua.padding', String(base.ulPadding));
check(base.ulGap === '4px', 'sidenav.ua.gap', String(base.ulGap));
check(
  base.buttonFont.includes('system-ui') || base.buttonFont.includes('Segoe'),
  'sidenav.ua.font',
  String(base.buttonFont),
);

// ── C. 控件几何与选中态 ────────────────────────────────────
check(base.buttonWidth === 240, 'sidenav.width', String(base.buttonWidth));
check(
  base.buttonHeight >= 30 && base.buttonHeight <= 40,
  'sidenav.height',
  String(base.buttonHeight),
);
check(base.buttonRadius === '10px', 'sidenav.radius', String(base.buttonRadius));
check(
  base.selectedBg !== base.unselectedBg || base.selectedBorder !== base.unselectedBorder,
  'sidenav.selected-distinct',
  `${base.selectedBg}/${base.selectedBorder} vs ${base.unselectedBg}/${base.unselectedBorder}`,
);
check(
  base.selectedWeight === '600' && base.unselectedWeight === '400',
  'sidenav.selected-weight',
  `${base.selectedWeight}/${base.unselectedWeight}`,
);
check(
  base.selectedBorder !== base.unselectedBorder,
  'sidenav.selected-border',
  `${base.selectedBorder} vs ${base.unselectedBorder}`,
);

// ── D. 键盘可达：每项都是 Tab 位（与 UiNav roving 不同）────
check(base.tabbable === 4, 'sidenav.tabbable-all', String(base.tabbable));

// ── E. hover：未选中项背景变化 ─────────────────────────────
// 用 locator.hover 让 Playwright 自己做命中测试（手算坐标可能被页面其它层挡住）
await page.mouse.move(5, 5);
await page.waitForTimeout(180);
const beforeHover = await read();
await page.locator('#ui-probe nav[aria-label="库列表"] li button').nth(1).hover();
await page.waitForTimeout(240);
const afterHover = await read();
check(
  beforeHover.unselectedBg !== afterHover.unselectedBg,
  'sidenav.hover.bg',
  `${beforeHover.unselectedBg} → ${afterHover.unselectedBg}`,
);
await page.mouse.move(5, 5);
await page.waitForTimeout(180);

// ── F. 点击切换选中 ────────────────────────────────────────
await page.locator('#ui-probe nav[aria-label="库列表"] li button').nth(1).click();
await page.waitForTimeout(220);
const clicked = await read();
check(clicked.model === 'neodb_movie', 'sidenav.click.model', clicked.model);
check(
  clicked.currentLabel?.startsWith('neodb_movie'),
  'sidenav.click.current',
  String(clicked.currentLabel),
);
check(clicked.currentCount === 1, 'sidenav.click.single-current', String(clicked.currentCount));

// ── G. 键盘激活（Enter）────────────────────────────────────
await page.locator('#ui-probe nav[aria-label="库列表"] li button').nth(2).focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(220);
const keyed = await read();
check(keyed.model === 'bangumi_tv', 'sidenav.keyboard.enter', keyed.model);

// ── H. 焦点环 2px 品牌 ────────────────────────────────────
await page.keyboard.press('Tab');
await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(160);
const ring = await page.evaluate(() => {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el.tagName !== 'BUTTON') return null;
  const style = getComputedStyle(el);
  return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor };
});
check(
  ring !== null &&
    ring.style === 'solid' &&
    ring.width === '2px' &&
    ring.color === 'rgb(0, 98, 204)',
  'sidenav.focus-ring',
  JSON.stringify(ring),
);

// ── I. 空态 ────────────────────────────────────────────────
check(base.emptyText === '还没有任何库', 'sidenav.empty.text', String(base.emptyText));
check(base.emptyHasList === false, 'sidenav.empty.no-ul', String(base.emptyHasList));
check(
  base.emptyParagraphMargin === '0px',
  'sidenav.empty.ua-margin',
  String(base.emptyParagraphMargin),
);

// ── J. dark 配色 ──────────────────────────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await page.evaluate(() => {
  const nav = [...document.querySelectorAll('#ui-probe nav')].find(
    (el) => el.getAttribute('aria-label') === '库列表',
  );
  const selected = [...nav.querySelectorAll('li button')].find(
    (el) => el.getAttribute('aria-current') === 'page',
  );
  const style = getComputedStyle(selected);
  return { color: style.color, bg: style.backgroundColor, border: style.borderTopColor };
});
check(dark.color === 'rgb(255, 255, 255)', 'sidenav.dark.text', dark.color);
check(dark.bg === 'rgb(28, 28, 30)', 'sidenav.dark.surface', dark.bg);
await page.screenshot({
  path: `${SHOTS}/ui-sidenav-dark.png`,
  clip: { x: 0, y: 0, width: 700, height: 420 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── K. 稳定性 ─────────────────────────────────────────────
check(consoleErrors.length === 0, 'sidenav.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
