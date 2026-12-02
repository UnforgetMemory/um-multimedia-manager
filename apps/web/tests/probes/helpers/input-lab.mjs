/**
 * UiInput / UiTextarea 探针实验台（ADR-073）：浏览器 / 夹具挂载 / `read()` 快照。
 *
 * 原 `ui-input.mjs` 723 行（超 600 行尺寸门禁）。按 ADR-072 的「拆探针 checklist」执行：
 * 机制下沉、断言留在探针、**核对断言总数**（拆前 72，拆后应仍为 72）。
 *
 * 注意：本文件在 `probes/helpers/`，相对 URL 比探针目录多退一级。
 */

import { createReporter } from './report.mjs';
import { startProbe, finishProbe, PROBE_PATHS } from './start-probe.mjs';

const WEB_UI = PROBE_PATHS.webUi;
const SHOTS = PROBE_PATHS.shots;

export const reporter = createReporter({ label: 'input-lab' });
export const { check } = reporter;

const { browser, page, consoleErrors } = await startProbe({
  width: 1200,
  height: 900,
  openGallery: false,
  settleMs: 300,
});

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Input = (await import(`/@fs/${webUi}/input/Input.vue`)).default;
  const Textarea = (await import(`/@fs/${webUi}/textarea/Textarea.vue`)).default;

  const inputApi = vue.ref(null);
  window.__inputApi = inputApi;
  window.__inputApiEvents = { keys: [], enters: 0, blurs: 0 };
  const state = vue.reactive({
    text: '初始值',
    pill: '',
    invalid: '写错了',
    disabled: '不可编辑',
    area: '一句话短评',
    areaInvalid: '出错了',
    areaDisabled: '只读',
    clear: '可清空的搜索',
    clearEmpty: '',
    number: '5',
    api: 'abc',
  });
  window.__inputState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:14px;padding:18px;background:var(--ui-page);color:var(--ui-ink);width:420px';
  document.body.appendChild(root);

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:14px' }, [
          vue.h(Input, {
            'data-kind': 'box',
            modelValue: state.text,
            'onUpdate:modelValue': (value) => {
              state.text = value;
            },
            inputId: 'probe-input-box',
            placeholder: '搜索片名…',
          }),
          vue.h(Input, {
            'data-kind': 'pill',
            shape: 'pill',
            modelValue: state.pill,
            'onUpdate:modelValue': (value) => {
              state.pill = value;
            },
            inputId: 'probe-input-pill',
            type: 'search',
            ariaLabel: '搜索',
          }),
          vue.h(Input, {
            'data-kind': 'invalid',
            modelValue: state.invalid,
            'onUpdate:modelValue': (value) => {
              state.invalid = value;
            },
            inputId: 'probe-input-invalid',
            invalid: true,
          }),
          vue.h(Input, {
            'data-kind': 'disabled',
            modelValue: state.disabled,
            'onUpdate:modelValue': (value) => {
              state.disabled = value;
            },
            inputId: 'probe-input-disabled',
            disabled: true,
          }),
          vue.h(Input, {
            'data-kind': 'clearable',
            modelValue: state.clear,
            'onUpdate:modelValue': (value) => {
              state.clear = value;
            },
            inputId: 'probe-input-clearable',
            shape: 'pill',
            type: 'search',
            clearable: true,
            clearLabel: '清除搜索',
            ariaLabel: '搜索',
          }),
          vue.h(Input, {
            'data-kind': 'clearable-empty',
            modelValue: state.clearEmpty,
            'onUpdate:modelValue': (value) => {
              state.clearEmpty = value;
            },
            inputId: 'probe-input-clearable-empty',
            shape: 'pill',
            clearable: true,
            clearLabel: '清除搜索',
          }),
          vue.h(Input, {
            'data-kind': 'number',
            modelValue: state.number,
            'onUpdate:modelValue': (value) => {
              state.number = value;
            },
            inputId: 'probe-input-number',
            type: 'number',
            ariaLabel: '年份',
          }),
          vue.h(Input, {
            'data-kind': 'api',
            ref: inputApi,
            modelValue: state.api,
            'onUpdate:modelValue': (value) => {
              state.api = value;
            },
            inputId: 'probe-input-api',
            type: 'search',
            inputClass: 'probe-inner-control',
            name: 'probe-search',
            autocomplete: 'off',
            title: 'Search title',
            min: 1,
            max: 10,
            onKeydown: (event) => {
              window.__inputApiEvents.keys.push(event.key);
            },
            onEnter: () => {
              window.__inputApiEvents.enters += 1;
            },
            onBlur: () => {
              window.__inputApiEvents.blurs += 1;
            },
          }),
          // 键盘事件转发：keydown 全量转发、Enter 额外发 enter（组件上 @keydown.enter 不可靠）
          vue.h(Input, {
            'data-kind': 'enter',
            modelValue: '',
            inputId: 'probe-input-enter',
            onKeydown: (event) => {
              window.__inputEnter = window.__inputEnter ?? { down: [], enter: [] };
              window.__inputEnter.down.push(event.key);
            },
            onEnter: (event) => {
              window.__inputEnter = window.__inputEnter ?? { down: [], enter: [] };
              window.__inputEnter.enter.push(event.key);
            },
          }),
          // 必填语义（aria-required 必须挂原生 input）
          vue.h(Input, {
            'data-kind': 'required',
            inputId: 'probe-input-required',
            required: true,
            modelValue: '',
          }),
          vue.h(Textarea, {
            'data-kind': 'area',
            modelValue: state.area,
            'onUpdate:modelValue': (value) => {
              state.area = value;
            },
            inputId: 'probe-area',
            placeholder: '写点什么…',
            rows: 3,
            ariaLabel: '短评',
          }),
          vue.h(Textarea, {
            'data-kind': 'area-invalid',
            modelValue: state.areaInvalid,
            'onUpdate:modelValue': (value) => {
              state.areaInvalid = value;
            },
            inputId: 'probe-area-invalid',
            invalid: true,
            rows: 2,
          }),
          vue.h(Textarea, {
            'data-kind': 'area-disabled',
            modelValue: state.areaDisabled,
            'onUpdate:modelValue': (value) => {
              state.areaDisabled = value;
            },
            inputId: 'probe-area-disabled',
            disabled: true,
          }),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return {
    inputs: root.querySelectorAll('input').length,
    textareas: root.querySelectorAll('textarea').length,
  };
}, WEB_UI);

check(mounted.inputs === 10, 'input.mount.inputs', String(mounted.inputs));
check(mounted.textareas === 3, 'input.mount.textareas', String(mounted.textareas));

const read = () =>
  page.evaluate(() => {
    const probe = document.querySelector('#ui-probe');
    const style = (el) => getComputedStyle(el);
    const token = (name) => {
      const div = document.createElement('div');
      div.style.color = `var(${name})`;
      document.body.appendChild(div);
      const color = style(div).color;
      div.remove();
      return color;
    };
    const shellOf = (input) => input.parentElement;
    const boxes = [...probe.querySelectorAll('[data-kind]')];
    const readInput = (kind) => {
      const host = boxes.find((el) => el.getAttribute('data-kind') === kind);
      if (!host) return null;
      const input = host.tagName === 'INPUT' ? host : host.querySelector('input');
      const shell = input ? shellOf(input) : host;
      return {
        tag: input?.tagName.toLowerCase() ?? null,
        value: input?.value ?? null,
        inputClass: input?.className ?? '',
        name: input?.getAttribute('name') ?? null,
        autocomplete: input?.getAttribute('autocomplete') ?? null,
        title: input?.getAttribute('title') ?? null,
        min: input?.getAttribute('min') ?? null,
        max: input?.getAttribute('max') ?? null,
        invalid: input?.getAttribute('aria-invalid') ?? null,
        ariaLabel: input?.getAttribute('aria-label') ?? null,
        placeholder: input?.getAttribute('placeholder') ?? null,
        placeholderColor: input ? getComputedStyle(input, '::placeholder').color : null,
        shellHeight: shell ? Math.round(shell.getBoundingClientRect().height) : null,
        shellRadius: shell ? style(shell).borderTopLeftRadius : null,
        shellBorder: shell ? style(shell).borderTopColor : null,
        shellBg: shell ? style(shell).backgroundColor : null,
        shellOutline: shell
          ? `${style(shell).outlineStyle} ${style(shell).outlineWidth} ${style(shell).outlineColor}`
          : null,
        inputFont: input ? style(input).fontFamily : null,
        disabled: input?.disabled ?? null,
        cursor: input ? style(input).cursor : null,
        shellOpacity: shell ? style(shell).opacity : null,
        appearance: input ? (style(input).appearance ?? style(input).webkitAppearance) : null,
      };
    };
    const readArea = (kind) => {
      const area = [...probe.querySelectorAll('textarea')].find(
        (el) => el.getAttribute('data-kind') === kind,
      );
      if (!area) return null;
      const s = style(area);
      return {
        invalid: area.getAttribute('aria-invalid') ?? null,
        ariaLabel: area.getAttribute('aria-label') ?? null,
        rows: area.rows,
        value: area.value,
        border: s.borderTopColor,
        bg: s.backgroundColor,
        radius: s.borderTopLeftRadius,
        font: s.fontFamily,
        resize: s.resize,
        disabled: area.disabled,
        cursor: s.cursor,
        opacity: s.opacity,
        placeholderColor: getComputedStyle(area, '::placeholder').color,
      };
    };
    return {
      tokens: {
        muted: token('--ui-muted'),
        brand: token('--ui-brand'),
        danger: token('--ui-danger'),
        controlLine: token('--ui-control-line'),
        surface: token('--ui-surface'),
        surface2: token('--ui-surface-2'),
      },
      box: readInput('box'),
      pill: readInput('pill'),
      invalid: readInput('invalid'),
      disabled: readInput('disabled'),
      clearable: {
        ...readInput('clearable'),
        button: (() => {
          const host = boxes.find((el) => el.getAttribute('data-kind') === 'clearable');
          const button = host?.querySelector('button');
          if (!button) return null;
          const s = style(button);
          return {
            ariaLabel: button.getAttribute('aria-label'),
            width: Math.round(button.getBoundingClientRect().width),
            height: Math.round(button.getBoundingClientRect().height),
            glyphHidden: button.querySelector('span')?.getAttribute('aria-hidden') ?? null,
            radius: s.borderTopLeftRadius,
            bg: s.backgroundColor,
            color: s.color,
            type: button.getAttribute('type'),
          };
        })(),
      },
      number: readInput('number'),
      api: readInput('api'),
      clearableEmpty: {
        ...readInput('clearable-empty'),
        button: (() => {
          const host = boxes.find((el) => el.getAttribute('data-kind') === 'clearable-empty');
          return host?.querySelector('button') ? 'present' : null;
        })(),
      },
      area: readArea('area'),
      areaInvalid: readArea('area-invalid'),
      areaDisabled: readArea('area-disabled'),
    };
  });

export { page, browser, consoleErrors, SHOTS, read };

/** 收口：控制台零错误 + 汇总 + 关浏览器 + 退出码。 */
export async function finish(id = 'input.console') {
  await finishProbe({ browser, consoleErrors, check, reporter, id });
}
