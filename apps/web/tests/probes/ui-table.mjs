/**
 * UiTable 实测：3 列 2 行、cell-<key> 插槽、rowKey、选中高亮、空态 colspan、loading、
 * 横向滚动容器、键盘 Enter 触发 row-click、th[scope=col]、UA/字体/深色。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-table.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { setTheme } from './helpers/theme.mjs';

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
  const Table = (await import(`/@fs/${webUi}/table/Table.vue`)).default;

  const state = vue.reactive({ events: [] });
  window.__tableState = state;

  const columns = [
    { key: 'name', label: '名称' },
    { key: 'status', label: '状态', align: 'right', width: '120px' },
    { key: 'updated', label: '更新时间', mono: true, nowrap: true },
  ];
  const rows = [
    { id: 'r1', name: '肖申克的救赎', status: '看过', updated: '2026-10-01' },
    { id: 'r2', name: '星际穿越', status: '想看', updated: '2026-10-02' },
  ];

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:grid;gap:18px;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  const slot = {
    'cell-status': ({ row }) => vue.h('span', { 'data-slot': 'status' }, `STATUS:${row.status}`),
  };

  const app = vue.createApp({
    setup() {
      return () =>
        vue.h('div', { style: 'display:contents' }, [
          vue.h(
            'div',
            { 'data-probe': 'table' },
            vue.h(
              Table,
              {
                columns,
                rows,
                rowKey: 'id',
                selectedKey: 'r2',
                ariaLabel: '记录表',
                'onRow-click': (row) => state.events.push(row.id),
              },
              slot,
            ),
          ),
          vue.h(
            'div',
            { 'data-probe': 'table-empty' },
            vue.h(Table, {
              columns,
              rows: [],
              rowKey: 'id',
              emptyText: '暂无记录',
              ariaLabel: '空表',
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'table-loading' },
            vue.h(Table, {
              columns,
              rows: [],
              rowKey: 'id',
              loading: true,
              loadingText: '加载中…',
              ariaLabel: '加载表',
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'table-skeleton' },
            vue.h(Table, {
              columns,
              rows: [],
              rowKey: 'id',
              loading: true,
              loadingRows: 6,
              loadingText: '加载中…',
              ariaLabel: '骨架表',
            }),
          ),
          vue.h(
            'div',
            { 'data-probe': 'table-scroll', style: 'width:220px' },
            vue.h(Table, {
              columns: [
                { key: 'a', label: '宽列', width: '600px', nowrap: true },
                { key: 'b', label: 'B', width: '300px' },
                { key: 'c', label: 'C', width: '300px' },
              ],
              rows: [{ id: 's1', a: 'x'.repeat(120), b: 'y', c: 'z' }],
              rowKey: 'id',
            }),
          ),
        ]);
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { vueUrl, tables: root.querySelectorAll('table').length };
}, WEB_UI);
check(mounted.tables === 5, 'probe.mount', JSON.stringify(mounted));

const readTable = (probe) =>
  page.evaluate((id) => {
    /** 从 :root 令牌解析实际颜色（断言对比令牌而不是写死 rgb）。 */
    const tokenColor = (name) => {
      const probe = document.createElement('div');
      probe.style.color = `var(${name})`;
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const item = document.querySelector(`[data-probe="${id}"]`);
    // 结构：外层 relative（渐隐提示层）> 滚动容器（data-ui-table-scroll）> table
    const wrapper = item.querySelector('[data-ui-table-scroll]') ?? item.firstElementChild;
    const table = wrapper.querySelector('table');
    const th = [...table.querySelectorAll('thead th')];
    const rows = [...table.querySelectorAll('tbody tr')];
    const cellsOf = (tr) => [...tr.querySelectorAll('td')];
    const snap = (el) => {
      const s = getComputedStyle(el);
      return {
        bg: s.backgroundColor,
        color: s.color,
        borderBottomWidth: s.borderBottomWidth,
        borderBottomColor: s.borderBottomColor,
        font: s.fontFamily,
        fontSize: s.fontSize,
        fontWeight: s.fontWeight,
        textAlign: s.textAlign,
        textTransform: s.textTransform,
        whiteSpace: s.whiteSpace,
        overflowX: s.overflowX,
        cursor: s.cursor,
        outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
      };
    };
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    /** 把带 alpha/oklab 的行背景合成到表格表面色上，得到可断言的 rgb。 */
    const over = (fg, bg) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1, 1);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
    };
    const surface = getComputedStyle(wrapper).backgroundColor;
    return {
      tokens: { surface2: tokenColor('--ui-surface-2') },
      wrapper: snap(wrapper),
      tableFont: snap(table).font,
      bodyFont: getComputedStyle(document.body).fontFamily,
      caption: table.querySelector('caption')?.textContent?.trim() ?? '',
      th: th.map((el) => ({
        text: el.textContent.trim(),
        scope: el.getAttribute('scope'),
        ...snap(el),
      })),
      rows: rows.map((tr) => ({
        ariaSelected: tr.getAttribute('aria-selected'),
        tabindex: tr.getAttribute('tabindex'),
        resolvedBg: over(getComputedStyle(tr).backgroundColor, surface),
        cells: cellsOf(tr).map((td) => ({ text: td.textContent.trim(), ...snap(td) })),
        ...snap(tr),
      })),
      surface,
      tableWidth: table.getBoundingClientRect().width,
      wrapperScrollWidth: wrapper.scrollWidth,
      scrollAttr: {
        tabindex: wrapper.getAttribute('tabindex'),
        role: wrapper.getAttribute('role'),
        label: wrapper.getAttribute('aria-label'),
        fade: Boolean(item.querySelector('[data-ui-table-scroll-fade]')),
      },
      wrapperClientWidth: wrapper.clientWidth,
      events: [...window.__tableState.events],
      tbodyBusy: table.querySelector('tbody')?.getAttribute('aria-busy') ?? null,
    };
  }, probe);

/* ---------------- 1. 结构：3 列 2 行 / th scope / caption ---------------- */
let t = await readTable('table');
check(t.th.length === 3, 'table.columns', String(t.th.length));
check(
  t.th.every((h) => h.scope === 'col'),
  'table.th-scope',
  JSON.stringify(t.th.map((h) => h.scope)),
);
check(t.rows.length === 2, 'table.rows', String(t.rows.length));
check(t.caption === '记录表', 'table.caption', t.caption);
check(t.wrapper.overflowX === 'auto', 'table.overflow-x', t.wrapper.overflowX);

/* ---------------- 2. 单元格默认值 / 插槽 ---------------- */
check(t.rows[0].cells[0].text === '肖申克的救赎', 'table.cell-default', t.rows[0].cells[0].text);
check(t.rows[0].cells[1].text === 'STATUS:看过', 'table.cell-slot', t.rows[0].cells[1].text);
check(t.rows[1].cells[1].text === 'STATUS:想看', 'table.cell-slot.scope', t.rows[1].cells[1].text);
check(t.rows[0].cells[2].text === '2026-10-01', 'table.cell-mono-text', t.rows[0].cells[2].text);

/* ---------------- 3. rowKey / 选中高亮 ---------------- */
check(
  t.rows[0].ariaSelected === 'false' && t.rows[1].ariaSelected === 'true',
  'table.aria-selected',
  JSON.stringify(t.rows.map((r) => r.ariaSelected)),
);
const near = (rgb, [r, g, b], tol = 2) => {
  const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(rgb || '');
  if (!m) return false;
  return [1, 2, 3].every((i) => Math.abs(Number(m[i]) - [r, g, b][i - 1]) <= tol);
};
check(
  near(t.rows[1].resolvedBg, [244, 249, 255]),
  'table.selected.bg',
  `${t.rows[1].resolvedBg} via ${t.rows[1].bg}`,
);
check(t.rows[0].resolvedBg === 'rgb(255, 255, 255)', 'table.unselected.bg', t.rows[0].resolvedBg);
check(t.rows[1].cells[0].text === '星际穿越', 'table.rowkey.selected-row', t.rows[1].cells[0].text);

/* ---------------- 4. 表头/单元格 token 与边框 ---------------- */
check(
  t.th[0].textAlign === 'left' && t.th[1].textAlign === 'right',
  'table.th-align',
  JSON.stringify(t.th.map((h) => h.textAlign)),
);
check(
  t.th[0].fontSize === '11px' && t.th[0].fontWeight === '600',
  'table.th-type',
  `${t.th[0].fontSize}/${t.th[0].fontWeight}`,
);
check(t.th[0].textTransform === 'uppercase', 'table.th-uppercase', t.th[0].textTransform);
check(
  t.th[0].bg === (t.tokens?.surface2 ?? ''),
  'table.th-bg',
  `${t.th[0].bg} vs ${t.tokens?.surface2}`,
);
check(
  t.rows[0].cells[0].borderBottomWidth === '1px',
  'table.row-border',
  t.rows[0].cells[0].borderBottomWidth,
);
check(
  t.rows[1].cells[0].borderBottomWidth === '0px',
  'table.last-row-border',
  t.rows[1].cells[0].borderBottomWidth,
);
check(t.rows[0].cells[2].whiteSpace === 'nowrap', 'table.nowrap', t.rows[0].cells[2].whiteSpace);
check(
  t.rows[0].cells[2].fontSize === '12px' && /mono/i.test(t.rows[0].cells[2].font),
  'table.mono',
  `${t.rows[0].cells[2].fontSize}/${t.rows[0].cells[2].font}`,
);

/* ---------------- 5. 空态 colspan ---------------- */
const empty = await readTable('table-empty');
check(
  empty.rows.length === 1 && empty.rows[0].cells.length === 1,
  'table.empty.row',
  `${empty.rows.length}/${empty.rows[0]?.cells.length}`,
);
const emptyColspan = await page.evaluate(() =>
  document.querySelector('[data-probe="table-empty"] tbody td')?.getAttribute('colspan'),
);
check(emptyColspan === '3', 'table.empty.colspan', String(emptyColspan));
check(empty.rows[0].cells[0].text === '暂无记录', 'table.empty.text', empty.rows[0].cells[0].text);

/* ---------------- 6. loading ---------------- */
const loading = await readTable('table-loading');
check(loading.tbodyBusy === 'true', 'table.loading.busy', String(loading.tbodyBusy));
check(
  loading.rows.length === 1 && loading.rows[0].cells[0].text === '加载中…',
  'table.loading.text',
  loading.rows[0]?.cells[0]?.text,
);

/* ---------------- 7. 横向滚动 ---------------- */
const scroll = await readTable('table-scroll');
check(scroll.wrapper.overflowX === 'auto', 'table.scroll.overflow', scroll.wrapper.overflowX);
check(
  scroll.wrapperScrollWidth > scroll.wrapperClientWidth,
  'table.scroll.overflows',
  `${scroll.wrapperScrollWidth}>${scroll.wrapperClientWidth}`,
);

// 溢出滚动区：可键盘聚焦（WCAG 2.1.1）+ region 语义 + 消费方可本地化名称 + 右侧渐隐提示
check(
  scroll.scrollAttr.tabindex === '0',
  'table.scroll.focusable',
  String(scroll.scrollAttr.tabindex),
);
check(scroll.scrollAttr.role === 'region', 'table.scroll.region', String(scroll.scrollAttr.role));
check(
  (scroll.scrollAttr.label ?? '').includes('Scrollable table'),
  'table.scroll.label',
  String(scroll.scrollAttr.label),
);
check(scroll.scrollAttr.fade === true, 'table.scroll.fade', String(scroll.scrollAttr.fade));
// 未溢出的普通表不进入 Tab 序列（避免多余停靠点）
check(t.scrollAttr.tabindex === null, 'table.no-tabindex-when-fits', String(t.scrollAttr.tabindex));

/* ---------------- 8. 键盘 Enter / 点击行 ---------------- */
await page.keyboard.press('Tab');
await page.evaluate(() => document.querySelector('[data-probe="table"] tbody tr').focus());
await page.waitForTimeout(220);
t = await readTable('table');
const rowFocusRing = t.rows[0].outline;
check(rowFocusRing.startsWith('solid 2px'), 'table.row.focus-ring', rowFocusRing);
check(rowFocusRing.includes('rgb(0, 98, 204)'), 'table.row.focus-ring-brand', rowFocusRing);
check(
  !/outline|all/.test(t.rows[0].transition),
  'table.row.focus-transition',
  t.rows[0].transition,
);
check(t.rows[0].tabindex === '0', 'table.row.tabindex', String(t.rows[0].tabindex));
await page.keyboard.press('Enter');
await page.waitForTimeout(120);
t = await readTable('table');
check(t.events.join(',') === 'r1', 'table.enter.row-click', JSON.stringify(t.events));
await page.locator('[data-probe="table"] tbody tr').nth(1).click();
await page.waitForTimeout(120);
t = await readTable('table');
check(t.events.join(',') === 'r1,r2', 'table.click.row-click', JSON.stringify(t.events));

/* ---------------- 9. hover 行 ---------------- */
const beforeHover = (await readTable('table')).rows[0].bg;
await page.locator('[data-probe="table"] tbody tr').first().hover();
await page.waitForTimeout(240);
const afterHover = (await readTable('table')).rows[0].bg;
check(beforeHover !== afterHover, 'table.hover.row', `${beforeHover}→${afterHover}`);
await page.mouse.move(5, 5);
await page.waitForTimeout(150);

/* ---------------- 10. UA / 字体 ---------------- */
t = await readTable('table');
check(t.tableFont === t.bodyFont && !/Arial/i.test(t.tableFont), 'table.font', t.tableFont);
check(t.rows[0].fontSize === '13px', 'table.font-size', t.rows[0].fontSize);

/* ---------------- 11. 深色 ---------------- */
// 等令牌真的切到暗色：固定 260ms 在慢机器上会读到过渡中的值（实测假红到rgb(137,128,119)）
t = await setTheme(page, 'dark', () => readTable('table'));
check(
  near(t.rows[1].resolvedBg, [20, 33, 47]),
  'table.dark.selected.bg',
  `${t.rows[1].resolvedBg} via ${t.rows[1].bg}`,
);
check(
  t.th[0].bg === (t.tokens?.surface2 ?? ''),
  'table.dark.th-bg',
  `${t.th[0].bg} vs ${t.tokens?.surface2}`,
);
const darkSelectedBg = t.rows[1].resolvedBg;
await setTheme(page, null, () => readTable('table'));

// ── 加载骨架：loadingRows>0 时用与数据行同高的骨架行代替单行文案（表格不塌陷）──
const skeletonInfo = await page.evaluate(() => {
  const host = document.querySelector('[data-probe="table-skeleton"]');
  const table = host?.querySelector('table');
  if (!table) return null;
  const rows = [...table.querySelectorAll('tbody tr')];
  const skeletons = rows.filter((row) => row.getAttribute('aria-hidden') === 'true');
  const dataHost = document.querySelector('[data-probe="table"] table');
  const dataRow = dataHost?.querySelector('tbody tr');
  const status = table.querySelector('tbody [role="status"]');
  return {
    skeletonCount: skeletons.length,
    skeletonHeight: skeletons[0] ? Math.round(skeletons[0].getBoundingClientRect().height) : null,
    dataHeight: dataRow ? Math.round(dataRow.getBoundingClientRect().height) : null,
    statusText: status?.textContent?.trim() ?? null,
    statusSrOnly: status ? status.closest('td')?.classList.contains('sr-only') || false : null,
    visibleLoadingText: [...table.querySelectorAll('tbody td')].some(
      (cell) => cell.textContent.trim() === '加载中…' && !cell.classList.contains('sr-only'),
    ),
  };
});
check(skeletonInfo !== null, 'table.skeleton.exists', '找不到骨架表');
if (skeletonInfo) {
  check(
    skeletonInfo.skeletonCount === 6,
    'table.skeleton.rows',
    String(skeletonInfo.skeletonCount),
  );
  // 行高依赖继承的 line-height（探针环境与应用可能不同），这里守「同一档位」而非逐像素相等；
  // 应用上下文的精确值（37px）由 web e2e 断言。
  check(
    Math.abs(skeletonInfo.skeletonHeight - skeletonInfo.dataHeight) <= 6,
    'table.skeleton.height-parity',
    `${skeletonInfo.skeletonHeight} vs ${skeletonInfo.dataHeight}`,
  );
  check(
    skeletonInfo.statusText === '加载中…',
    'table.skeleton.status',
    String(skeletonInfo.statusText),
  );
  check(
    skeletonInfo.statusSrOnly,
    'table.skeleton.status-sr-only',
    String(skeletonInfo.statusSrOnly),
  );
  check(
    !skeletonInfo.visibleLoadingText,
    'table.skeleton.no-visible-text',
    String(skeletonInfo.visibleLoadingText),
  );
}

// ── 数值列对齐：align:right 必须同时作用于表头与单元格（只对齐表头是常见半实现）──
const alignInfo = await page.evaluate(() => {
  const table = document.querySelector('[data-probe="table"] table');
  if (!table) return null;
  const headers = [...table.querySelectorAll('thead th')].map((th) => ({
    text: th.textContent.trim(),
    align: getComputedStyle(th).textAlign,
    dataAlign: th.getAttribute('data-align'),
    numeric: getComputedStyle(th).fontVariantNumeric,
  }));
  const firstRow = table.querySelector('tbody tr');
  const cells = firstRow
    ? [...firstRow.children].map((cell) => ({
        text: cell.textContent.trim(),
        align: getComputedStyle(cell).textAlign,
        dataAlign: cell.getAttribute('data-align'),
        numeric: getComputedStyle(cell).fontVariantNumeric,
      }))
    : [];
  return { headers, cells };
});
check(alignInfo !== null, 'table.align.exists', '找不到表格');
if (alignInfo) {
  const statusHeader = alignInfo.headers.find((h) => h.text === '状态');
  // 探针给状态列挂了 cell-status 插槽（文本形如 STATUS:看过），按前缀定位
  const statusCell = alignInfo.cells.find((c) => c.text.startsWith('STATUS:'));
  check(statusHeader?.align === 'right', 'table.align.header', String(statusHeader?.align));
  check(
    statusHeader?.dataAlign === 'right',
    'table.align.header-data',
    String(statusHeader?.dataAlign),
  );
  check(
    statusHeader?.numeric === 'tabular-nums',
    'table.align.header-numeric',
    String(statusHeader?.numeric),
  );
  check(statusCell?.align === 'right', 'table.align.cell', String(statusCell?.align));
  check(statusCell?.dataAlign === 'right', 'table.align.cell-data', String(statusCell?.dataAlign));
  check(
    statusCell?.numeric === 'tabular-nums',
    'table.align.cell-numeric',
    String(statusCell?.numeric),
  );
  const nameHeader = alignInfo.headers.find((h) => h.text === '名称');
  const nameCell = alignInfo.cells.find((c) => c.text === '肖申克的救赎');
  check(nameHeader?.align === 'left', 'table.align.text-header', String(nameHeader?.align));
  check(nameCell?.align === 'left', 'table.align.text-cell', String(nameCell?.align));
  check(
    nameCell?.numeric !== 'tabular-nums',
    'table.align.text-not-numeric',
    String(nameCell?.numeric),
  );
}

console.log(
  JSON.stringify(
    {
      table: { columns: t.th.length, rows: t.rows.length, caption: t.caption },
      selected: { light: 'rgba(233,242,255,0.5)→rgb(244,249,255)', dark: darkSelectedBg },
      scroll: { client: scroll.wrapperClientWidth, scrollWidth: scroll.wrapperScrollWidth },
      events: t.events,
      focusRing: rowFocusRing,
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
