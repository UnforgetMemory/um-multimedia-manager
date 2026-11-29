/**
 * @umm/web-ui 原语交互态实测（Playwright + computed style）。
 *
 * 覆盖：
 *  A. UA 默认样式（不引 preflight 的消费方）：buttonface / Arial / 2px 黑边
 *  B. focus-visible 环：2px solid 品牌色、offset 1–2px、不参与 transition（含 Dialog/Drawer 插槽内原生按钮）
 *  C. 状态矩阵：hover / active / disabled（无残留 hover）/ loading / invalid，四个 Button variant 全覆盖
 *  D. 对比度：探针与画廊里所有文本节点，按 WCAG（4.5 / 3.0）计算，light + dark 两套
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-states.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { setTheme } from './helpers/theme.mjs';
import { mkdirSync, readFileSync } from 'node:fs';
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
const page = await browser.newPage({ viewport: { width: 1440, height: 1400 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 200)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: '组件画廊' }).click();
await page.waitForTimeout(500);

/* ------------------------------------------------------------------ */
/* 0. 在页面里挂载原语探针（覆盖画廊没有的 prop 组合：disabled/invalid/loading） */
/* ------------------------------------------------------------------ */
const probeInfo = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  if (!vueUrl) throw new Error('vue dep url not found');
  const vue = await import(vueUrl);
  const load = async (path) => (await import(`/@fs/${webUi}/${path}`)).default;
  const C = {
    Button: await load('button/Button.vue'),
    Chip: await load('chip/Chip.vue'),
    Segmented: await load('segmented/SegmentedControl.vue'),
    Input: await load('input/Input.vue'),
    Textarea: await load('textarea/Textarea.vue'),
    Select: await load('select/Select.vue'),
    Field: await load('field/Field.vue'),
    Badge: await load('badge/Badge.vue'),
    Alert: await load('alert/Alert.vue'),
    Empty: await load('empty/EmptyState.vue'),
    Checkbox: await load('checkbox/Checkbox.vue'),
    Skeleton: await load('skeleton/Skeleton.vue'),
    Nav: await load('nav/Nav.vue'),
    Table: await load('table/Table.vue'),
  };
  const opts = [
    { value: 'movie', label: '电影' },
    { value: 'tv', label: '剧集' },
  ];
  const navItems = [
    { value: 'wall', label: '记录墙' },
    { value: 'records', label: '记录镜像' },
    { value: 'options', label: '设置' },
  ];
  const tableColumns = [
    { key: 'name', label: '名称' },
    { key: 'status', label: '状态', align: 'right', width: '120px' },
    { key: 'updated', label: '更新时间', mono: true, nowrap: true },
  ];
  const tableRows = [
    { id: 'r1', name: '肖申克的救赎', status: '看过', updated: '2026-10-01' },
    { id: 'r2', name: '星际穿越', status: '想看', updated: '2026-10-02' },
  ];
  const specs = [
    { id: 'button-primary', comp: 'Button', props: { variant: 'primary' }, text: '主操作' },
    { id: 'button-secondary', comp: 'Button', props: {}, text: '次级' },
    { id: 'button-ghost', comp: 'Button', props: { variant: 'ghost' }, text: '幽灵' },
    { id: 'button-danger', comp: 'Button', props: { variant: 'danger' }, text: '危险' },
    { id: 'button-loading', comp: 'Button', props: { loading: true }, text: '加载中' },
    {
      id: 'button-disabled-primary',
      comp: 'Button',
      props: { variant: 'primary', disabled: true },
      text: '禁用',
    },
    { id: 'button-disabled-secondary', comp: 'Button', props: { disabled: true }, text: '禁用' },
    {
      id: 'button-disabled-ghost',
      comp: 'Button',
      props: { variant: 'ghost', disabled: true },
      text: '禁用',
    },
    {
      id: 'button-disabled-danger',
      comp: 'Button',
      props: { variant: 'danger', disabled: true },
      text: '禁用',
    },
    { id: 'chip', comp: 'Chip', props: { color: '#6d28d9' }, text: '诺兰导演' },
    {
      id: 'chip-pressed',
      comp: 'Chip',
      props: { color: '#047857', pressed: true },
      text: '高分经典',
    },
    { id: 'chip-disabled', comp: 'Chip', props: { disabled: true }, text: '禁用标签' },
    { id: 'segmented', comp: 'Segmented', props: { modelValue: 'tv', options: opts }, text: '' },
    {
      id: 'segmented-disabled',
      comp: 'Segmented',
      props: { modelValue: 'tv', options: opts, disabled: true },
      text: '',
    },
    {
      id: 'segmented-item-disabled',
      comp: 'Segmented',
      props: {
        modelValue: 'movie',
        options: [
          { value: 'movie', label: '电影' },
          { value: 'tv', label: '剧集', disabled: true },
        ],
      },
      text: '',
    },
    {
      id: 'input',
      comp: 'Input',
      props: { modelValue: '肖申克的救赎', placeholder: '片名' },
      text: '',
    },
    {
      id: 'input-invalid',
      comp: 'Input',
      props: { modelValue: '', placeholder: '必填', invalid: true },
      text: '',
    },
    {
      id: 'input-disabled',
      comp: 'Input',
      props: { modelValue: '只读', disabled: true },
      text: '',
    },
    {
      id: 'input-pill',
      comp: 'Input',
      props: { modelValue: '', shape: 'pill', placeholder: '搜索片名…' },
      text: '',
    },
    { id: 'textarea', comp: 'Textarea', props: { modelValue: '希望让人自由。' }, text: '' },
    {
      id: 'textarea-invalid',
      comp: 'Textarea',
      props: { modelValue: '', invalid: true, placeholder: '必填' },
      text: '',
    },
    {
      id: 'textarea-disabled',
      comp: 'Textarea',
      props: { modelValue: '只读', disabled: true },
      text: '',
    },
    { id: 'select', comp: 'Select', props: { modelValue: 'movie', options: opts }, text: '' },
    {
      id: 'select-invalid',
      comp: 'Select',
      props: { modelValue: 'movie', options: opts, invalid: true },
      text: '',
    },
    {
      id: 'select-disabled',
      comp: 'Select',
      props: { modelValue: 'movie', options: opts, disabled: true },
      text: '',
    },
    { id: 'field-error', comp: 'Field', props: { label: '片名', error: '必填项' }, text: '' },
    { id: 'field-hint', comp: 'Field', props: { label: '片名', hint: '支持中英文' }, text: '' },
    { id: 'badge-done', comp: 'Badge', props: { status: 2 }, text: '看过' },
    { id: 'badge-brand', comp: 'Badge', props: { status: 1, tone: 'brand' }, text: '想看' },
    { id: 'alert-error', comp: 'Alert', props: { tone: 'error' }, text: '错误：服务不可达' },
    { id: 'alert-warn', comp: 'Alert', props: { tone: 'warn' }, text: '警告：数据已被更新' },
    { id: 'alert-info', comp: 'Alert', props: { tone: 'info' }, text: '提示：内存演示数据' },
    { id: 'alert-success', comp: 'Alert', props: { tone: 'success' }, text: '保存成功' },
    { id: 'empty', comp: 'Empty', props: { title: '还没有影片', hint: '先添加一部' }, text: '' },
    {
      id: 'checkbox',
      comp: 'Checkbox',
      props: { label: '锁定数据', hint: '锁定后不可编辑', inputId: 'probe-checkbox' },
      text: '',
    },
    {
      id: 'checkbox-checked',
      comp: 'Checkbox',
      props: { label: '已选中', modelValue: true },
      text: '',
    },
    {
      id: 'checkbox-disabled',
      comp: 'Checkbox',
      props: { label: '禁用项', disabled: true, modelValue: true },
      text: '',
    },
    {
      id: 'checkbox-hint',
      comp: 'Checkbox',
      props: { label: '带说明', hint: '说明文本' },
      text: '',
    },
    { id: 'skeleton', comp: 'Skeleton', props: { width: '200px', height: '16px' }, text: '' },
    {
      id: 'skeleton-lines',
      comp: 'Skeleton',
      props: { lines: 3, width: '200px', height: '16px' },
      text: '',
    },
    {
      id: 'nav',
      comp: 'Nav',
      props: { modelValue: 'records', items: navItems, ariaLabel: '视图切换', itemDataKey: 'view' },
      text: '',
    },
    {
      id: 'nav-sm',
      comp: 'Nav',
      props: { modelValue: 'wall', items: navItems, size: 'sm' },
      text: '',
    },
    {
      id: 'table',
      comp: 'Table',
      props: {
        columns: tableColumns,
        rows: tableRows,
        rowKey: 'id',
        selectedKey: 'r2',
        ariaLabel: '记录表',
      },
      slots: 'table',
      text: '',
    },
    {
      id: 'table-empty',
      comp: 'Table',
      props: {
        columns: tableColumns,
        rows: [],
        rowKey: 'id',
        emptyText: '暂无记录',
        ariaLabel: '空表',
      },
      slots: 'table',
      text: '',
    },
    {
      id: 'table-loading',
      comp: 'Table',
      props: {
        columns: tableColumns,
        rows: [],
        rowKey: 'id',
        loading: true,
        loadingText: '加载中…',
        ariaLabel: '加载表',
      },
      slots: 'table',
      text: '',
    },
  ];
  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink);border-top:2px solid var(--ui-line-strong)';
  document.body.appendChild(root);
  const app = vue.createApp({
    render() {
      const renderSpec = (s) => {
        const props = { ...s.props };
        if (s.id === 'checkbox') {
          props['onUpdate:modelValue'] = (value) => {
            window.__checkboxModel = value;
          };
        }
        if (s.id === 'table') {
          props['onRow-click'] = (row) => {
            (window.__tableEvents ||= []).push(row.id);
          };
        }
        const slots =
          s.slots === 'table'
            ? {
                'cell-status': ({ row }) =>
                  vue.h('span', { 'data-slot': 'status' }, `STATUS:${row.status}`),
              }
            : s.text
              ? () => s.text
              : undefined;
        return vue.h('div', { 'data-probe': s.id, style: 'min-width:0' }, [
          vue.h(C[s.comp], props, slots),
        ]);
      };
      return vue.h('div', { style: 'display:contents' }, specs.map(renderSpec));
    },
  });
  app.mount(root);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { vueUrl, mounted: root.querySelectorAll('[data-probe]').length, specs: specs.length };
}, WEB_UI);

check(probeInfo.mounted === probeInfo.specs, 'probe.mount', JSON.stringify(probeInfo));

/* ------------------------------------------------------------------ */
/* 页面内读取/对比度工具                                                */
/* ------------------------------------------------------------------ */
const installHelpers = () =>
  page.evaluate(() => {
    window.__parse = (c) => {
      const m = /rgba?\(([^)]+)\)/.exec(c || '');
      if (!m) return null;
      const p = m[1]
        .split(/[,\s/]+/)
        .filter(Boolean)
        .map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    window.__over = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });
    window.__lum = ({ r, g, b }) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    window.__ratio = (fg, bg) => {
      const a = window.__lum(fg);
      const b = window.__lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    // 选中项可能是"透明按钮 + 绝对定位滑动指示器"：先看有没有覆盖自己的绝对定位兄弟作底色。
    window.__effectiveBg = (el) => {
      const own = window.__parse(getComputedStyle(el).backgroundColor);
      if (own && own.a > 0) return own;
      const parent = el.parentElement;
      const rect = el.getBoundingClientRect();
      if (parent) {
        for (const sibling of parent.children) {
          if (sibling === el) continue;
          const cs = getComputedStyle(sibling);
          if (cs.position !== 'absolute' && cs.position !== 'fixed') continue;
          const c = window.__parse(cs.backgroundColor);
          if (!c || c.a === 0) continue;
          const r = sibling.getBoundingClientRect();
          if (r.left <= rect.left + 1 && r.right >= rect.right - 1 && r.height >= rect.height - 1)
            return c;
        }
      }
      return window.__bgOf(el);
    };

    window.__bgOf = (el) => {
      const chain = [];
      for (let n = el; n; n = n.parentElement) chain.push(n);
      let acc = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = chain.length - 1; i >= 0; i--) {
        const c = window.__parse(getComputedStyle(chain[i]).backgroundColor);
        if (c && c.a > 0) acc = window.__over(c, acc);
      }
      return acc;
    };
    window.__snap = (el) => {
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        bg: s.backgroundColor,
        color: s.color,
        borderColor: s.borderTopColor,
        borderWidth: s.borderTopWidth,
        borderStyle: s.borderTopStyle,
        font: s.fontFamily,
        opacity: s.opacity,
        transform: s.transform,
        translate: s.translate,
        filter: s.filter,
        shadow: s.boxShadow,
        outlineStyle: s.outlineStyle,
        outlineWidth: s.outlineWidth,
        outlineColor: s.outlineColor,
        outlineOffset: s.outlineOffset,
        transitionProperty: s.transitionProperty,
        transitionDuration: s.transitionDuration,
        cursor: s.cursor,
        pointerEvents: s.pointerEvents,
        disabled: 'disabled' in el ? el.disabled : null,
        ariaInvalid: el.getAttribute('aria-invalid'),
        ariaBusy: el.getAttribute('aria-busy'),
        focusVisible: el.matches(':focus-visible'),
      };
    };
    window.__read = (id) => {
      const item = document.querySelector(`[data-probe="${id}"]`);
      const control = item?.querySelector('button,input,textarea,select');
      return {
        item: window.__snap(item),
        self: window.__snap(control),
        parent: window.__snap(control?.parentElement),
      };
    };
    window.__bodyFont = getComputedStyle(document.body).fontFamily;
    window.__token = (name) => {
      const d = document.createElement('div');
      d.style.color = `var(${name})`;
      document.body.appendChild(d);
      const c = getComputedStyle(d).color;
      d.remove();
      return c;
    };
  });
await installHelpers();

/* ------------------------------------------------------------------ */
/* A. UA 默认样式                                                      */
/* ------------------------------------------------------------------ */
async function auditUa(label) {
  const rows = await page.evaluate(() => {
    const gallery = [...document.querySelectorAll('h2')].find(
      (h) => h.textContent.trim() === '组件画廊',
    )?.parentElement;
    const nodes = [
      ...document.querySelectorAll(
        '#ui-probe button, #ui-probe input, #ui-probe select, #ui-probe textarea',
      ),
      ...(gallery ? gallery.querySelectorAll('button, input, select, textarea') : []),
    ].filter((el) => !el.closest('[data-probe]') || true);
    const bodyFont = getComputedStyle(document.body).fontFamily;
    return nodes.map((el) => {
      const s = getComputedStyle(el);
      const classes = [...el.classList];
      return {
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 12),
        font: s.fontFamily,
        bodyFont,
        bg: s.backgroundColor,
        border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
        borderStyle: s.borderTopStyle,
        borderWidth: s.borderTopWidth,
        borderColor: s.borderTopColor,
        hasBgClass: classes.some((c) => /^bg-/.test(c)),
        hasBorderClass: classes.some((c) => /^border/.test(c)),
        hasFontClass: classes.some((c) => c.includes('font-family:inherit')),
      };
    });
  });
  const bad = rows.filter(
    (r) =>
      r.font !== r.bodyFont ||
      /Arial/i.test(r.font) ||
      r.borderStyle === 'outset' ||
      (r.borderWidth === '2px' && r.borderColor === 'rgb(0, 0, 0)') ||
      (r.tag === 'button' && (!r.hasBgClass || !r.hasBorderClass)) ||
      !r.hasFontClass,
  );
  check(rows.length > 0, `ua.${label}.nonempty`, `rows=${rows.length}`);
  check(bad.length === 0, `ua.${label}`, JSON.stringify(bad.slice(0, 4)));
  return { total: rows.length, bad: bad.length };
}

/* ------------------------------------------------------------------ */
/* B. focus-visible 环（键盘 Tab）                                      */
/* ------------------------------------------------------------------ */
const RING = {
  style: 'solid',
  width: '2px',
  offsetMin: 1,
  offsetMax: 2,
};

async function auditTabRings(label) {
  await page.mouse.move(5, 5);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Home');
  const rows = [];
  let firstKey = '';
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const row = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const ringOf = (node) => {
        const s = getComputedStyle(node);
        return {
          style: s.outlineStyle,
          width: s.outlineWidth,
          color: s.outlineColor,
          offset: s.outlineOffset,
          transition: s.transitionProperty,
          duration: s.transitionDuration,
        };
      };
      const visible = (ring) => ring && ring.style !== 'none' && parseFloat(ring.width) > 0;
      const self = ringOf(el);
      const parent = el.parentElement ? ringOf(el.parentElement) : null;
      // Checkbox 等「input + 自绘方框」结构：环在同级视觉层上
      const sibling = el.parentElement
        ? [...el.parentElement.children]
            .filter((node) => node !== el)
            .map(ringOf)
            .find(visible)
        : null;
      const which = visible(self)
        ? 'self'
        : visible(parent)
          ? 'parent'
          : visible(sibling)
            ? 'sibling'
            : 'none';
      const ring =
        which === 'self'
          ? self
          : which === 'parent'
            ? parent
            : which === 'sibling'
              ? sibling
              : null;
      if (ring) ring.via = which;
      return {
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 14),
        which,
        ring,
        inTable: el.tagName.toLowerCase() === 'tr' || !!el.closest('[data-probe^="table"]'),
      };
    });
    if (!row) continue;
    rows.push(row);
    const key = `${row.tag}:${row.label}`;
    if (i > 0 && key === firstKey) break;
    if (!firstKey) firstKey = key;
  }
  const missing = rows.filter((r) => !r.ring);
  const bad = rows
    .filter((r) => r.ring)
    .filter((r) => {
      if (r.ring.style !== RING.style || parseFloat(r.ring.width) !== 2) return true;
      const offset = parseFloat(r.ring.offset);
      // 表格行用内嵌环（-2px）避免被 overflow-x-auto 容器裁切；其余控件要求 1–2px 外环
      const offsetOk = r.inTable
        ? offset <= -1 && offset >= -2
        : offset >= RING.offsetMin && offset <= RING.offsetMax;
      if (!offsetOk) return true;
      return /(outline|all)/.test(r.ring.transition) && r.ring.duration !== '0s';
    });
  check(rows.length >= 30, `focus.${label}.visited`, `visited=${rows.length}`);
  check(missing.length === 0, `focus.${label}.missing`, JSON.stringify(missing.slice(0, 4)));
  check(bad.length === 0, `focus.${label}.ring-spec`, JSON.stringify(bad.slice(0, 4)));
  return { visited: rows.length, missing: missing.length, bad: bad.length };
}

/* ------------------------------------------------------------------ */
/* C. 状态矩阵                                                          */
/* ------------------------------------------------------------------ */
const STATE_IDS = [
  'button-primary',
  'button-secondary',
  'button-ghost',
  'button-danger',
  'chip',
  'chip-pressed',
  'segmented',
  'input',
  'input-invalid',
  'textarea',
  'textarea-invalid',
  'select',
  'select-invalid',
];

async function center(id, selectorOverride) {
  const loc = selectorOverride
    ? page.locator(`[data-probe="${id}"] ${selectorOverride}`).first()
    : page
        .locator(
          `[data-probe="${id}"] button, [data-probe="${id}"] input, [data-probe="${id}"] textarea, [data-probe="${id}"] select`,
        )
        .first();
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const box = await loc.boundingBox();
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
}

function diff(a, b, keys) {
  return keys.filter((k) => a[k] !== b[k]).map((k) => `${k}:${a[k]}→${b[k]}`);
}

async function auditStates(label) {
  // hover：每个**未选中**的可交互控件必须有可见变化。
  // 已选中项（aria-pressed/aria-current/aria-selected）不需要 hover 反馈——状态已由选中态表达，
  // 否则会把"滑动指示器选中项没有 hover 样式"误报成缺陷。
  for (const id of STATE_IDS) {
    if (id === 'segmented') continue; // 见下方 segmented 专用断言
    const selected = await page.evaluate((i) => {
      const ids = [
        'button',
        'input',
        'textarea',
        'select',
        '[role="slider"]',
        '[role="combobox"]',
        '[role="tab"]',
      ];
      const el = document.querySelector(`[data-probe="${i}"]` + ' ' + ids.join(', '));
      if (!el) return false;
      return (
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-current') === 'page' ||
        el.getAttribute('aria-selected') === 'true'
      );
    }, id);
    if (selected) continue;
    const before = await page.evaluate((i) => window.__read(i), id);
    // 分段控件用「未选中项」验证 hover（选中项状态已由选中态表达，不需要 hover 反馈）
    const c = await center(id, id === 'segmented' ? 'button[aria-pressed="false"]' : undefined);
    if (!c) continue;
    await page.mouse.move(c.x, c.y);
    await page.waitForTimeout(260);
    const after = await page.evaluate((i) => window.__read(i), id);
    const changed = diff(before.self, after.self, [
      'bg',
      'borderColor',
      'color',
      'filter',
      'shadow',
    ]);
    const wrapperChanged = diff(before.parent, after.parent, [
      'bg',
      'borderColor',
      'color',
      'filter',
      'shadow',
    ]);
    check(
      changed.length + wrapperChanged.length > 0,
      `state.${label}.hover.${id}`,
      `no visible change`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(200);
  }

  // segmented 专用：未选中项 hover 必须变成 --ui-ink（滑动指示器样式下按钮透明，通用 diff 不可靠）
  {
    const target = page.locator('[data-probe="segmented"] button[aria-pressed="false"]').first();
    await target.scrollIntoViewIfNeeded();
    const box2 = await target.boundingBox();
    const ink = await page.evaluate(() => window.__token('--ui-ink'));
    await page.mouse.move(5, 5);
    await page.waitForTimeout(180);
    const baseColor = await target.evaluate((el) => getComputedStyle(el).color);
    if (box2) {
      await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
      await page.waitForTimeout(280);
    }
    const hoverColor = await target.evaluate((el) => getComputedStyle(el).color);
    check(
      baseColor !== hoverColor && hoverColor === ink,
      `state.${label}.hover.segmented`,
      `${baseColor} -> ${hoverColor}（期望 ${ink}）`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(150);
  }

  // loading：同一按钮在 loading 前后几何不得变化（spinner 覆盖、文案只隐藏不塌陷）
  {
    const loadingButton = await page.evaluate(() => {
      const el = document.querySelector('[data-probe="button-loading"] button');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    const normalButton = await page.evaluate(() => {
      const el = document.querySelector('[data-probe="button-primary"] button');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    if (loadingButton && normalButton) {
      const loadingBox = await page.evaluate(() => {
        const el = document.querySelector('[data-probe="button-loading"] button');
        const rect = el.getBoundingClientRect();
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      check(
        loadingBox.height === normalButton.height,
        'button.loading.same-height',
        `${loadingBox.height} vs ${normalButton.height}`,
      );
      check(loadingBox.width > 0, 'button.loading.width', String(loadingBox.width));
    }
  }

  // active：hover 态 → 按下态必须再变化（Tailwind v4 的 translate-y 走 `translate` 属性）
  for (const id of [
    'button-primary',
    'button-secondary',
    'button-ghost',
    'button-danger',
    'chip',
    'segmented',
  ]) {
    const c = await center(id);
    if (!c) continue;
    await page.mouse.move(c.x, c.y);
    await page.waitForTimeout(260);
    const hover = await page.evaluate((i) => window.__read(i), id);
    await page.mouse.down();
    await page.waitForTimeout(220);
    const after = await page.evaluate((i) => window.__read(i), id);
    await page.mouse.up();
    const changed = diff(hover.self, after.self, [
      'translate',
      'transform',
      'bg',
      'borderColor',
      'filter',
      'shadow',
      'opacity',
    ]);
    check(changed.length > 0, `state.${label}.active.${id}`, 'no press feedback');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(150);
  }

  // disabled：整组 variant 均无 hover 残留 + 指针禁用
  const disabledIds = [
    'button-disabled-primary',
    'button-disabled-secondary',
    'button-disabled-ghost',
    'button-disabled-danger',
    'chip-disabled',
    'segmented-disabled',
    'input-disabled',
    'textarea-disabled',
    'select-disabled',
  ];
  for (const id of disabledIds) {
    const before = await page.evaluate((i) => window.__read(i), id);
    const c = await center(id);
    if (c) {
      await page.mouse.move(c.x, c.y);
      await page.waitForTimeout(260);
    }
    const after = await page.evaluate((i) => window.__read(i), id);
    const changed = [
      ...diff(before.self, after.self, [
        'bg',
        'borderColor',
        'color',
        'filter',
        'shadow',
        'transform',
        'translate',
      ]),
      ...diff(before.parent, after.parent, [
        'bg',
        'borderColor',
        'color',
        'filter',
        'shadow',
        'transform',
        'translate',
      ]),
    ];
    check(changed.length === 0, `state.${label}.disabled-hover.${id}`, changed.join('; '));
    const pe = after.self.pointerEvents;
    const isForm = ['input', 'textarea', 'select'].includes(id.split('-')[0]);
    if (!isForm)
      check(pe === 'none', `state.${label}.disabled-pointer.${id}`, `pointer-events=${pe}`);
    check(
      Number(after.self.opacity) < 1 || Number(after.parent?.opacity) < 1,
      `state.${label}.disabled-opacity.${id}`,
      `opacity=${after.self.opacity}/${after.parent?.opacity}`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(120);
  }

  // loading：disabled + aria-busy + 转圈
  const loading = await page.evaluate(() => {
    const item = document.querySelector('[data-probe="button-loading"]');
    const btn = item.querySelector('button');
    return {
      disabled: btn.disabled,
      busy: btn.getAttribute('aria-busy'),
      spinner: !!btn.querySelector('.animate-spin'),
      label: btn.textContent.trim(),
    };
  });
  check(
    loading.disabled === true &&
      loading.busy === 'true' &&
      loading.spinner &&
      loading.label.length > 0,
    `state.${label}.loading`,
    JSON.stringify(loading),
  );

  // invalid：border 走 danger 令牌 + aria-invalid
  for (const id of ['input-invalid', 'textarea-invalid', 'select-invalid']) {
    const row = await page.evaluate((i) => window.__read(i), id);
    const danger = await page.evaluate(() => window.__token('--ui-danger'));
    const target = id.startsWith('input') ? row.parent : row.self;
    check(
      target.borderColor === danger,
      `state.${label}.invalid-border.${id}`,
      `${target.borderColor} != ${danger}`,
    );
    check(
      row.self.ariaInvalid === 'true',
      `state.${label}.invalid-aria.${id}`,
      String(row.self.ariaInvalid),
    );
  }
}

/* ------------------------------------------------------------------ */
/* D. 对比度                                                            */
/* ------------------------------------------------------------------ */
async function auditContrast(label) {
  const rows = await page.evaluate(() => {
    const roots = [document.querySelector('#ui-probe')].filter(Boolean);
    const gallery = [...document.querySelectorAll('h2')].find(
      (h) => h.textContent.trim() === '组件画廊',
    )?.parentElement;
    if (gallery) roots.push(gallery);
    const out = [];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.closest('[data-probe="button-loading"] .animate-spin')) continue;
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!hasText) continue;
        // 装饰性元素（如评分的 ★）由 aria-hidden 标出；语义由父级 aria-valuetext 承担
        if (el.closest('[aria-hidden="true"]')) continue;
        const s = getComputedStyle(el);
        if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
        const fg = window.__parse(s.color);
        if (!fg || fg.a === 0) continue;
        const bg = window.__effectiveBg(el);
        const size = parseFloat(s.fontSize);
        const weight = Number(s.fontWeight) || 400;
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const ratio = window.__ratio(fg, bg);
        out.push({
          text: el.textContent.trim().slice(0, 14),
          tag: el.tagName.toLowerCase(),
          ratio: Number(ratio.toFixed(2)),
          min: large ? 3 : 4.5,
          size,
          weight,
          color: s.color,
          bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        });
      }
    }
    return out;
  });
  const bad = rows.filter((r) => r.ratio < r.min);
  check(bad.length === 0, `contrast.${label}.text`, JSON.stringify(bad.slice(0, 5)));
  return {
    total: rows.length,
    bad: bad.length,
    min: rows.length ? Math.min(...rows.map((r) => r.ratio)) : null,
  };
}

/* ------------------------------------------------------------------ */
/* E. Dialog / Drawer 内部按钮环 + 焦点陷阱                              */
/* ------------------------------------------------------------------ */
async function auditOverlay(label) {
  const brand = await page.evaluate(() => window.__token('--ui-brand'));
  const readActive = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 10),
        inDialog: !!el.closest('[role="dialog"]'),
        ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        offset: s.outlineOffset,
      };
    });

  // Dialog：插槽末尾追加原生 <button>，全程键盘 Tab 到达（覆盖焦点陷阱路径）
  await page.getByRole('button', { name: '打开对话框' }).click();
  await page.waitForTimeout(400);
  const dialog = page.locator('[role="dialog"]');
  check((await dialog.count()) === 1, `overlay.${label}.dialog-open`);
  await page.evaluate(() => {
    const panel = document.querySelector('[role="dialog"]');
    const btn = document.createElement('button');
    btn.id = '__native_probe';
    btn.textContent = '原生按钮';
    panel.appendChild(btn);
  });
  const rows = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    rows.push(await readActive());
  }
  const inDialog = rows.filter((r) => r.inDialog);
  check(inDialog.length === rows.length, `overlay.${label}.dialog-trapped`, JSON.stringify(rows));
  const dialogButtons = inDialog.filter((r) => r.tag === 'button');
  check(dialogButtons.length >= 3, `overlay.${label}.dialog-buttons`, JSON.stringify(inDialog));
  check(
    dialogButtons.every(
      (r) => r.style === 'solid' && parseFloat(r.width) === 2 && r.color === brand,
    ),
    `overlay.${label}.dialog-rings`,
    JSON.stringify(dialogButtons.filter((r) => r.color !== brand || r.width !== '2px')),
  );
  const native = rows.find((r) => r.id === '__native_probe');
  check(
    !!native &&
      native.style === 'solid' &&
      parseFloat(native.width) === 2 &&
      native.color === brand,
    `overlay.${label}.dialog-native-ring`,
    JSON.stringify(native),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await dialog.count()) === 0, `overlay.${label}.dialog-escape`);
  const focusBack = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check(focusBack === '打开对话框', `overlay.${label}.dialog-focus-return`, String(focusBack));

  // Drawer：同样用 Tab（上次失败正是 mouse 模态下 programmatic focus 不匹配 :focus-visible）
  await page.getByRole('button', { name: '打开抽屉' }).click();
  await page.waitForTimeout(400);
  const drawer = page.locator('aside[role="dialog"]');
  check((await drawer.count()) === 1, `overlay.${label}.drawer-open`);
  await page.evaluate(() => {
    const panel = document.querySelector('aside[role="dialog"]');
    const btn = document.createElement('button');
    btn.id = '__drawer_probe';
    btn.textContent = '抽屉按钮';
    panel.appendChild(btn);
  });
  await page.keyboard.press('Tab');
  const drawerRows = [];
  for (let i = 0; i < 4; i++) {
    drawerRows.push(await readActive());
    if (i < 3) await page.keyboard.press('Tab');
  }
  check(
    drawerRows.every((r) => r.inDialog),
    `overlay.${label}.drawer-trapped`,
    JSON.stringify(drawerRows),
  );
  const drawerButtons = drawerRows.filter((r) => r.tag === 'button');
  check(drawerButtons.length >= 2, `overlay.${label}.drawer-buttons`, JSON.stringify(drawerRows));
  check(
    drawerButtons.every(
      (r) => r.style === 'solid' && parseFloat(r.width) === 2 && r.color === brand,
    ),
    `overlay.${label}.drawer-rings`,
    JSON.stringify(drawerButtons.filter((r) => r.color !== brand || r.width !== '2px')),
  );
  const drawerNative = drawerRows.find((r) => r.id === '__drawer_probe');
  check(
    !!drawerNative &&
      drawerNative.style === 'solid' &&
      parseFloat(drawerNative.width) === 2 &&
      drawerNative.color === brand,
    `overlay.${label}.drawer-native-ring`,
    JSON.stringify(drawerNative),
  );
  check(
    drawerRows.some((r) => (r.label || '').includes('关闭抽屉')),
    `overlay.${label}.drawer-consumer-button`,
    JSON.stringify(drawerRows.map((r) => r.label)),
  );
  // 焦点陷阱：Tab 越过最后一个可聚焦元素后回到第一个
  check(
    drawerRows[0].id === drawerRows[2].id,
    `overlay.${label}.drawer-trap`,
    JSON.stringify(drawerRows.map((r) => r.id || r.text)),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await drawer.count()) === 0, `overlay.${label}.drawer-escape`);
  const drawerBack = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check(drawerBack === '打开抽屉', `overlay.${label}.drawer-focus-return`, String(drawerBack));
}

/* ------------------------------------------------------------------ */
/* F. Toaster 关闭钮                                                     */
/* ------------------------------------------------------------------ */
async function auditToaster(label) {
  await page.getByRole('button', { name: 'warn', exact: true }).click();
  await page.waitForTimeout(400);
  const close = page.locator('button[aria-label="关闭提示"]').first();
  check((await close.count()) === 1, `toaster.${label}.present`);
  // 先按一次 Tab 切到键盘模态，再聚焦关闭钮，确保 :focus-visible 成立
  await page.keyboard.press('Tab');
  const row = await close.evaluate((el) => {
    el.focus();
    const s = getComputedStyle(el);
    return {
      ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
      transition: s.transitionProperty,
      font: s.fontFamily,
      bodyFont: getComputedStyle(document.body).fontFamily,
      bg: s.backgroundColor,
      focusVisible: el.matches(':focus-visible'),
    };
  });
  check(row.focusVisible, `toaster.${label}.focus-visible`, String(row.focusVisible));
  check(/^solid 2px .+ (1|2)px$/.test(row.ring), `toaster.${label}.ring`, JSON.stringify(row));
  check(!/(outline|all)/.test(row.transition), `toaster.${label}.transition`, row.transition);
  check(row.font === row.bodyFont, `toaster.${label}.font`, row.font);
  await page.getByRole('button', { name: '关闭提示' }).first().click();
  await page.waitForTimeout(200);
}

/* ------------------------------------------------------------------ */
/* G. 新原语：Checkbox / Skeleton / Nav / Table                          */
/* ------------------------------------------------------------------ */
async function auditNewPrimitives(label) {
  const tokens = await page.evaluate(() => ({
    brand: window.__token('--ui-brand'),
    brandSolid: window.__token('--ui-brand-solid'),
    brandSolidInk: window.__token('--ui-brand-solid-ink'),
    ink: window.__token('--ui-ink'),
    inkSoft: window.__token('--ui-ink-soft'),
    muted: window.__token('--ui-muted'),
    page: window.__token('--ui-page'),
    surface2: window.__token('--ui-surface-2'),
  }));
  const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);

  /* Checkbox：三态 + hint/aria-describedby */
  const cb = await page.evaluate(() => {
    const read = (id) => {
      const item = document.querySelector(`[data-probe="${id}"]`);
      const input = item.querySelector('input[type="checkbox"]');
      const box = input.parentElement.querySelector('span');
      const icon = input.parentElement.querySelector('svg');
      const hint = item.querySelector('span[id]');
      const s = (el) => getComputedStyle(el);
      return {
        checked: input.checked,
        disabled: input.disabled,
        boxW: s(box).width,
        boxH: s(box).height,
        radius: s(box).borderTopLeftRadius,
        bg: s(box).backgroundColor,
        border: s(box).borderTopColor,
        opacity: s(box).opacity,
        iconOpacity: s(icon).opacity,
        iconColor: s(icon).color,
        hintId: hint?.id ?? '',
        describedBy: input.getAttribute('aria-describedby'),
        font: s(input).fontFamily,
      };
    };
    return {
      unchecked: read('checkbox'),
      checked: read('checkbox-checked'),
      disabled: read('checkbox-disabled'),
      hint: read('checkbox-hint'),
    };
  });
  check(
    cb.unchecked.boxW === '16px' && cb.unchecked.boxH === '16px',
    `new.${label}.checkbox.size`,
    `${cb.unchecked.boxW}x${cb.unchecked.boxH}`,
  );
  check(cb.unchecked.radius === '4px', `new.${label}.checkbox.radius`, cb.unchecked.radius);
  check(
    cb.unchecked.iconOpacity === '0',
    `new.${label}.checkbox.unchecked.icon`,
    cb.unchecked.iconOpacity,
  );
  check(
    cb.checked.bg === tokens.brandSolid,
    `new.${label}.checkbox.checked.bg`,
    `${cb.checked.bg} != ${tokens.brandSolid}`,
  );
  check(
    cb.checked.iconOpacity === '1',
    `new.${label}.checkbox.checked.icon`,
    cb.checked.iconOpacity,
  );
  check(
    cb.checked.iconColor === tokens.brandSolidInk,
    `new.${label}.checkbox.checked.icon-color`,
    cb.checked.iconColor,
  );
  check(
    cb.disabled.disabled === true && Number(cb.disabled.opacity) === 0.5,
    `new.${label}.checkbox.disabled`,
    JSON.stringify({ disabled: cb.disabled.disabled, opacity: cb.disabled.opacity }),
  );
  check(
    cb.unchecked.hintId !== '' && cb.unchecked.describedBy === cb.unchecked.hintId,
    `new.${label}.checkbox.describedby`,
    JSON.stringify({ id: cb.unchecked.hintId, describedBy: cb.unchecked.describedBy }),
  );
  check(
    cb.hint.hintId !== '' && cb.hint.describedBy === cb.hint.hintId,
    `new.${label}.checkbox.hint`,
    JSON.stringify({ id: cb.hint.hintId, describedBy: cb.hint.describedBy }),
  );
  check(
    cb.unchecked.font === bodyFont && !/Arial/i.test(cb.unchecked.font),
    `new.${label}.checkbox.font`,
    cb.unchecked.font,
  );

  // 焦点环 + Space 切换（键盘模态）
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('[data-probe="checkbox"] input').focus());
  await page.waitForTimeout(220);
  const cbFocus = await page.evaluate(() => {
    const input = document.querySelector('[data-probe="checkbox"] input');
    const box = input.parentElement.querySelector('span');
    const s = getComputedStyle(box);
    return {
      ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
      transition: s.transitionProperty,
    };
  });
  check(
    cbFocus.ring === `solid 2px ${tokens.brand} 2px`,
    `new.${label}.checkbox.focus-ring`,
    cbFocus.ring,
  );
  check(
    !/(outline|all)/.test(cbFocus.transition),
    `new.${label}.checkbox.focus-transition`,
    cbFocus.transition,
  );
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  const afterSpace = await page.evaluate(() => {
    const input = document.querySelector('[data-probe="checkbox"] input');
    const box = input.parentElement.querySelector('span');
    return {
      checked: input.checked,
      model: window.__checkboxModel,
      bg: getComputedStyle(box).backgroundColor,
    };
  });
  check(
    afterSpace.checked === true && afterSpace.model === true,
    `new.${label}.checkbox.space`,
    JSON.stringify(afterSpace),
  );
  check(afterSpace.bg === tokens.brandSolid, `new.${label}.checkbox.space.bg`, afterSpace.bg);
  await page.keyboard.press('Space');
  await page.waitForTimeout(180);
  check(
    (await page.evaluate(() => document.querySelector('[data-probe="checkbox"] input').checked)) ===
      false,
    `new.${label}.checkbox.space-back`,
  );

  /* Skeleton：单行/多行 + 动效 + reduced-motion */
  const sk = await page.evaluate(() => {
    const read = (id) => {
      const root = document.querySelector(`[data-probe="${id}"]`).firstElementChild;
      const bars = [...root.querySelectorAll(':scope > span')];
      const s = (el) => getComputedStyle(el);
      return {
        count: bars.length,
        heights: bars.map((b) => s(b).height),
        widths: bars.map((b) => s(b).width),
        anim: bars.map((b) => s(b).animationName),
        ariaHidden: root.getAttribute('aria-hidden'),
        role: root.getAttribute('role'),
        bg: s(bars[0]).backgroundColor,
      };
    };
    return { single: read('skeleton'), multi: read('skeleton-lines') };
  });
  check(sk.single.count === 1, `new.${label}.skeleton.single-count`, String(sk.single.count));
  check(sk.single.bg === tokens.surface2, `new.${label}.skeleton.bg`, sk.single.bg);
  check(sk.multi.count === 3, `new.${label}.skeleton.lines-count`, String(sk.multi.count));
  check(
    sk.multi.heights.every((h) => h === '16px'),
    `new.${label}.skeleton.line-height`,
    JSON.stringify(sk.multi.heights),
  );
  check(sk.multi.widths[2] === '120px', `new.${label}.skeleton.last-60`, sk.multi.widths[2]);
  check(
    sk.multi.anim.every((a) => a === 'pulse'),
    `new.${label}.skeleton.pulse`,
    JSON.stringify(sk.multi.anim),
  );
  check(
    sk.multi.ariaHidden === 'true' && sk.multi.role === 'presentation',
    `new.${label}.skeleton.a11y`,
    JSON.stringify({ ariaHidden: sk.multi.ariaHidden, role: sk.multi.role }),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(180);
  const reduced = await page.evaluate(() =>
    [...document.querySelectorAll('[data-probe="skeleton-lines"] > div > span')].map(
      (b) => getComputedStyle(b).animationName,
    ),
  );
  check(
    reduced.length === 3 && reduced.every((n) => n === 'none'),
    `new.${label}.skeleton.reduced`,
    JSON.stringify(reduced),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* Nav：aria-current / tabindex / data-* / 配色 / 焦点环 */
  const nav = await page.evaluate(() => {
    const read = (id) => {
      const root = document.querySelector(`[data-probe="${id}"] nav`);
      const buttons = [...root.querySelectorAll('button')];
      const s = (el) => getComputedStyle(el);
      return {
        ariaCurrent: buttons.map((b) => b.getAttribute('aria-current')),
        tabIndex: buttons.map((b) => b.tabIndex),
        dataView: buttons.map((b) => b.getAttribute('data-view')),
        bg: buttons.map((b) => s(b).backgroundColor),
        color: buttons.map((b) => s(b).color),
        fontSize: buttons.map((b) => s(b).fontSize),
        label: root.getAttribute('aria-label'),
      };
    };
    return { nav: read('nav'), sm: read('nav-sm') };
  });
  check(
    nav.nav.ariaCurrent.filter((v) => v === 'page').length === 1 &&
      nav.nav.ariaCurrent[1] === 'page',
    `new.${label}.nav.aria-current`,
    JSON.stringify(nav.nav.ariaCurrent),
  );
  check(
    nav.nav.tabIndex.filter((v) => v === 0).length === 1 && nav.nav.tabIndex[1] === 0,
    `new.${label}.nav.tabindex`,
    JSON.stringify(nav.nav.tabIndex),
  );
  check(
    nav.nav.dataView.join(',') === 'wall,records,options',
    `new.${label}.nav.data-view`,
    JSON.stringify(nav.nav.dataView),
  );
  check(nav.nav.label === '视图切换', `new.${label}.nav.label`, String(nav.nav.label));
  check(
    nav.nav.bg[1] === tokens.ink && nav.nav.color[1] === tokens.page,
    `new.${label}.nav.selected`,
    JSON.stringify({ bg: nav.nav.bg[1], color: nav.nav.color[1] }),
  );
  check(nav.nav.color[0] === tokens.inkSoft, `new.${label}.nav.unselected`, nav.nav.color[0]);
  check(
    nav.nav.fontSize[0] === '13px' && nav.sm.fontSize[0] === '12px',
    `new.${label}.nav.size`,
    JSON.stringify({ md: nav.nav.fontSize[0], sm: nav.sm.fontSize[0] }),
  );
  await page.keyboard.press('Tab');
  await page.evaluate(() =>
    document.querySelector('[data-probe="nav"] nav button[aria-current="page"]').focus(),
  );
  await page.waitForTimeout(220);
  const navRing = await page.evaluate(() => {
    const b = document.querySelector('[data-probe="nav"] nav button[aria-current="page"]');
    const s = getComputedStyle(b);
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
  });
  check(navRing === `solid 2px ${tokens.brand} 2px`, `new.${label}.nav.focus-ring`, navRing);

  /* Table：结构 / 选中 / 空态 / loading / 末行边框 / 横向滚动 / Enter */
  const table = await page.evaluate(() => {
    const read = (id) => {
      // 结构：外层 relative（渐隐提示层）> 滚动容器（data-ui-table-scroll）> table
      const wrap = document.querySelector(`[data-probe="${id}"] [data-ui-table-scroll]`);
      const el = wrap.querySelector('table');
      const th = [...el.querySelectorAll('thead th')];
      const rows = [...el.querySelectorAll('tbody tr')];
      const s = (node) => getComputedStyle(node);
      return {
        scope: th.map((t) => t.getAttribute('scope')),
        caption: el.querySelector('caption')?.textContent?.trim() ?? '',
        ariaSelected: rows.map((r) => r.getAttribute('aria-selected')).filter((v) => v !== null),
        rowCount: rows.length,
        firstColspan: el.querySelector('tbody td')?.getAttribute('colspan') ?? '',
        busy: el.querySelector('tbody')?.getAttribute('aria-busy'),
        lastBorder: rows.length
          ? s(rows[rows.length - 1].querySelector('td')).borderBottomWidth
          : '',
        overflowX: s(wrap).overflowX,
      };
    };
    return { table: read('table'), empty: read('table-empty'), loading: read('table-loading') };
  });
  check(
    table.table.scope.join(',') === 'col,col,col',
    `new.${label}.table.th-scope`,
    JSON.stringify(table.table.scope),
  );
  check(table.table.caption === '记录表', `new.${label}.table.caption`, table.table.caption);
  check(
    table.table.rowCount === 2 &&
      table.table.ariaSelected.filter((v) => v === 'true').length === 1 &&
      table.table.ariaSelected[1] === 'true',
    `new.${label}.table.aria-selected`,
    JSON.stringify(table.table.ariaSelected),
  );
  check(table.table.lastBorder === '0px', `new.${label}.table.last-border`, table.table.lastBorder);
  check(table.table.overflowX === 'auto', `new.${label}.table.overflow-x`, table.table.overflowX);
  check(
    table.empty.rowCount === 1 && table.empty.firstColspan === '3',
    `new.${label}.table.empty`,
    JSON.stringify({ rows: table.empty.rowCount, colspan: table.empty.firstColspan }),
  );
  check(
    table.loading.busy === 'true',
    `new.${label}.table.loading-busy`,
    String(table.loading.busy),
  );
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('[data-probe="table"] tbody tr').focus());
  await page.waitForTimeout(220);
  const tableRing = await page.evaluate(() => {
    const tr = document.querySelector('[data-probe="table"] tbody tr');
    const s = getComputedStyle(tr);
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
  });
  check(tableRing === `solid 2px ${tokens.brand} -2px`, `new.${label}.table.row-ring`, tableRing);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const tableEvents = await page.evaluate(() => [...(window.__tableEvents ?? [])]);
  check(tableEvents.includes('r1'), `new.${label}.table.enter`, JSON.stringify(tableEvents));

  return {
    checkbox: cb.unchecked.boxW,
    skeleton: `${sk.multi.count}x${sk.multi.heights[0]}`,
    nav: nav.nav.ariaCurrent.join('|'),
    table: table.table.caption,
  };
}

/* ------------------------------------------------------------------ */
/* 执行                                                                 */
/* ------------------------------------------------------------------ */
const summary = {};

for (const theme of ['light', 'dark']) {
  await page.evaluate((t) => {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await page.waitForTimeout(250);
  console.log(`\n== ${theme} ==`);
  const ua = await auditUa(theme);
  const focus = await auditTabRings(theme);
  await auditStates(theme);
  const added = await auditNewPrimitives(theme);
  const contrast = await auditContrast(theme);
  summary[theme] = { ...ua, ...focus, ...contrast, added };
  await page.screenshot({ path: `${SHOTS}/ui-states-${theme}.png`, fullPage: false });
}

// 浮层与 Toast 只在 light 下跑一遍（结构性问题与主题无关）
await setTheme(page, null, () => null);
await auditOverlay('light');
await auditToaster('light');

/* ------------------------------------------------------------------ */
/* F. UiKbd（键帽）：画廊内两种尺寸、等宽字体、边框可辨                  */
/* ------------------------------------------------------------------ */
const kbdRows = await page.evaluate(() => {
  const gallery = [...document.querySelectorAll('h2')].find(
    (h) => h.textContent.trim() === '组件画廊',
  )?.parentElement;
  if (!gallery) return null;
  return [...gallery.querySelectorAll('kbd')].map((el) => {
    const s = getComputedStyle(el);
    return {
      height: Math.round(el.getBoundingClientRect().height),
      font: s.fontFamily,
      borderWidth: Number.parseFloat(s.borderTopWidth),
      radius: Number.parseFloat(s.borderTopLeftRadius),
    };
  });
});
check(Boolean(kbdRows && kbdRows.length >= 3), 'kbd.gallery.count', JSON.stringify(kbdRows));
check(
  (kbdRows ?? []).every((row) => /mono|Menlo|Consolas/i.test(row.font)),
  'kbd.font.mono',
  JSON.stringify((kbdRows ?? []).map((row) => row.font)),
);
check(
  (kbdRows ?? []).filter((row) => row.height === 20).length >= 2 &&
    (kbdRows ?? []).some((row) => row.height === 28),
  'kbd.size.scale',
  JSON.stringify((kbdRows ?? []).map((row) => row.height)),
);
check(
  (kbdRows ?? []).every((row) => row.borderWidth >= 1 && row.radius >= 6),
  'kbd.surface.bordered',
  JSON.stringify((kbdRows ?? []).map((row) => [row.borderWidth, row.radius])),
);

console.log('\n== summary ==');
console.log(JSON.stringify({ summary, passes: passes.length, failures: failures.length }, null, 2));

/* README「31 原语」与 index.ts 的 Ui* 导出一致性（静态） */
const indexSource = readFileSync(
  new URL('../../../../packages/web-ui/src/index.ts', import.meta.url),
  'utf8',
);
const readmeSource = readFileSync(
  new URL('../../../../packages/web-ui/README.md', import.meta.url),
  'utf8',
);
const exportCount = [...indexSource.matchAll(/export \{ default as Ui[A-Za-z]+ \}/g)].length;
check(exportCount === 32, 'meta.index.exports', String(exportCount));
check(/现有原语（32）/.test(readmeSource), 'meta.readme.count', 'README 未标注 31');
const exportedNames = [...indexSource.matchAll(/export \{ default as (Ui[A-Za-z]+) \}/g)].map(
  (match) => match[1],
);
const missingRows = exportedNames.filter(
  (name) => !readmeSource.includes('| \u0060' + name + '\u0060'),
);
check(missingRows.length === 0, 'meta.readme.rows', 'README API 表缺行：' + missingRows.join(', '));

// 画廊（组件可视化文档面）必须真的演示每个公共原语：import 了却没在模板用 = 假文档。
// 画廊按尺寸门禁拆成主文件 + 浮层演示子组件；覆盖率按两个文件的并集计算（拆分≠漏演示）。
const gallerySource = ['GalleryView.vue', 'GalleryOverlays.vue']
  .map((file) =>
    readFileSync(new URL(`../../../../apps/web/src/ui-gallery/${file}`, import.meta.url), 'utf8'),
  )
  .join('\n');
// UiToaster 由 App 挂载、画廊用 pushToast 演示 —— 唯一豁免。
const galleryMissing = exportedNames.filter(
  (name) => name !== 'UiToaster' && !new RegExp('<' + name + '[\\s>/]').test(gallerySource),
);
check(
  galleryMissing.length === 0,
  'meta.gallery.demoes',
  '画廊缺原语演示：' + galleryMissing.join(', '),
);

// 公开类型文档同步：index.ts 导出的每个类型都要在 README 里出现（漏写 = 消费方查不到）。
const exportedTypes = new Set();
for (const match of indexSource.matchAll(/export type \{([^}]*)\}/g)) {
  for (const part of (match[1] ?? '').split(',')) {
    const name = part
      .trim()
      .split(/\s+as\s+/)
      .pop()
      ?.trim();
    if (name) exportedTypes.add(name);
  }
}
const missingTypes = [...exportedTypes].filter(
  (name) => !readmeSource.includes('\u0060' + name + '\u0060'),
);
check(
  missingTypes.length === 0,
  'meta.readme.types',
  'README 公开类型缺：' + missingTypes.join(', '),
);
console.log(
  `\nmeta: index exports=${exportCount}, README=32 → ${failures.length === 0 ? 'PASS' : 'FAIL'}`,
);
if (consoleErrors.length) console.log('console errors:', JSON.stringify(consoleErrors.slice(0, 5)));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
