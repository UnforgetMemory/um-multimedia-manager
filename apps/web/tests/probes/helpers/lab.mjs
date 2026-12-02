/**
 * 画廊探针实验台（ADR-067）：浏览器、画廊页面、页面内探针挂载与读取工具的唯一实现。
 *
 * 原 `ui-states.mjs` 把这套 setup 与 8 个 audit 混在一个 1499 行文件里；拆分后四个探针共用本模块，
 * 保证「挂载的原语集合」「页面内工具函数」「控制台错误收集」在各探针间完全一致。
 *
 * 副作用（按设计）：import 本模块即启动 Chromium、打开画廊、挂载 `#ui-probe` 并装好页内工具。
 * 只用静态断言的探针（`ui-exports-sync.mjs`）**不要** import 它。
 */

import { createReporter } from './report.mjs';
import { startProbe, PROBE_PATHS } from './start-probe.mjs';

const WEB_UI = PROBE_PATHS.webUi;
const SHOTS = PROBE_PATHS.shots;
const APP_URL = PROBE_PATHS.appUrl;

export const reporter = createReporter({ label: 'gallery-lab' });
export const { check } = reporter;

const { browser, page, consoleErrors } = await startProbe({
  width: 1440,
  height: 1400,
  openGallery: true,
  settleMs: 500,
});

/* ------------------------------------------------------------------ */
/* 0. 在页面里挂载原语探针（覆盖画廊没有的 prop 组合：disabled/invalid/loading） */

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

export { browser, page, consoleErrors, WEB_UI, SHOTS, APP_URL };

/** 页内工具装好后的标记（各探针无需重复安装）。 */
export const labReady = Boolean(probeInfo && probeInfo.mounted > 0);
