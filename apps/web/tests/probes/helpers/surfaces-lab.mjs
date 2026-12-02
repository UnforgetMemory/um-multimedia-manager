/**
 * 展示型原语探针实验台（ADR-074）：浏览器 / 六个原语夹具挂载 / `read()` 快照。
 *
 * 原 `ui-surfaces.mjs` 858 行（`size:check` 基线最后一项）。按 ADR-072 的「拆探针 checklist」
 * 执行：机制下沉、断言留在探针、核对断言总数、四处同步、从基线删项。
 *
 * 注意：本文件在 `probes/helpers/`，相对 URL 比探针目录多退一级。
 */

import { createReporter } from './report.mjs';
import { startProbe, finishProbe, PROBE_PATHS } from './start-probe.mjs';

const WEB_UI = PROBE_PATHS.webUi;
const SHOTS = PROBE_PATHS.shots;

export const reporter = createReporter({ label: 'surfaces-lab' });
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
  const Alert = (await import(`/@fs/${webUi}/alert/Alert.vue`)).default;
  const Badge = (await import(`/@fs/${webUi}/badge/Badge.vue`)).default;
  const Chip = (await import(`/@fs/${webUi}/chip/Chip.vue`)).default;
  const EmptyState = (await import(`/@fs/${webUi}/empty/EmptyState.vue`)).default;
  const Segmented = (await import(`/@fs/${webUi}/segmented/SegmentedControl.vue`)).default;
  const Button = (await import(`/@fs/${webUi}/button/Button.vue`)).default;
  const Disclosure = (await import(`/@fs/${webUi}/disclosure/Disclosure.vue`)).default;
  const Card = (await import(`/@fs/${webUi}/card/Card.vue`)).default;
  const CardHeader = (await import(`/@fs/${webUi}/card/CardHeader.vue`)).default;
  const CardContent = (await import(`/@fs/${webUi}/card/CardContent.vue`)).default;
  const Separator = (await import(`/@fs/${webUi}/separator/Separator.vue`)).default;

  const state = vue.reactive({ tab: 'movie', clicked: 0, disclosureOpen: false });
  window.__surfacesState = state;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;display:flex;flex-direction:column;gap:18px;padding:18px;background:var(--ui-page);color:var(--ui-ink);width:520px';
  document.body.appendChild(root);

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:18px' }, [
          // Alert 四态
          vue.h(
            'div',
            { 'data-group': 'alerts', style: 'display:flex;flex-direction:column;gap:8px' },
            [
              vue.h(Alert, { tone: 'error', 'data-tone': 'error' }, () => '错误提示'),
              vue.h(Alert, { tone: 'warn', 'data-tone': 'warn' }, () => '警告提示'),
              vue.h(Alert, { tone: 'info', 'data-tone': 'info' }, () => '普通提示'),
              vue.h(Alert, { tone: 'success', 'data-tone': 'success' }, () => '成功提示'),
              vue.h(
                Alert,
                { tone: 'error', role: 'none', 'data-kind': 'alert-silent' },
                () => '静默错误',
              ),
            ],
          ),
          // Badge / Chip
          vue.h(
            'div',
            { 'data-group': 'badges', style: 'display:flex;gap:10px;align-items:center' },
            [
              vue.h(Badge, { 'data-kind': 'neutral' }, () => '中性'),
              vue.h(Badge, { tone: 'brand', 'data-kind': 'brand' }, () => '品牌'),
              vue.h(Badge, { 'data-kind': 'nodot', dot: false }, () => '无点'),
              vue.h(
                Chip,
                {
                  'data-kind': 'chip',
                  pressed: true,
                  count: 7,
                  onClick: () => {
                    state.clicked += 1;
                  },
                },
                () => '类型片',
              ),
              vue.h(Chip, { 'data-kind': 'chip-idle', pressed: false }, () => '未选'),
              vue.h(
                Chip,
                { 'data-kind': 'chip-static', interactive: false, dot: false },
                () => '静态标签',
              ),
              vue.h(
                Chip,
                { 'data-kind': 'chip-disabled', pressed: false, disabled: true },
                () => '禁用',
              ),
            ],
          ),
          // EmptyState（含 action 插槽）
          vue.h('div', { 'data-group': 'empty', style: 'border:1px solid var(--ui-line)' }, [
            vue.h(
              EmptyState,
              { title: '没有匹配的影片', hint: '试试放宽筛选条件。' },
              {
                icon: () =>
                  vue.h('svg', {
                    'data-icon': 'empty',
                    viewBox: '0 0 24 24',
                    width: 28,
                    height: 28,
                  }),
                action: () => vue.h(Button, { size: 'sm' }, () => '清除筛选条件'),
              },
            ),
          ]),
          // Button：验证 defineExpose({ focus })（供调用方在按钮卸载后归还焦点）
          vue.h('div', { 'data-group': 'button-focus' }, [
            vue.h(
              Button,
              {
                'data-kind': 'button-focus',
                ref: (el) => {
                  window.__focusButton = el;
                },
              },
              () => '焦点按钮',
            ),
          ]),
          // SegmentedControl
          vue.h('div', { 'data-group': 'segmented' }, [
            vue.h(Segmented, {
              modelValue: state.tab,
              'onUpdate:modelValue': (value) => {
                state.tab = value;
              },
              ariaLabel: '类型分段',
              options: [
                { value: 'movie', label: '电影' },
                { value: 'tv', label: '剧集' },
                { value: 'music', label: '音乐' },
              ],
            }),
          ]),
          vue.h('div', { 'data-probe': 'disclosure' }, [
            vue.h(
              Disclosure,
              {
                label: 'Probe disclosure',
                triggerClass: 'border-0',
                modelValue: state.disclosureOpen,
                'onUpdate:modelValue': (value) => {
                  state.disclosureOpen = value;
                },
              },
              () => vue.h('p', { 'data-disclosure-content': '' }, 'Disclosure panel'),
            ),
          ]),
          vue.h('div', { 'data-probe': 'card' }, [
            vue.h(Card, null, () => [
              vue.h(CardHeader, { 'data-card-part': 'header' }, () => 'Probe card heading'),
              vue.h(CardContent, { 'data-card-part': 'content' }, () =>
                vue.h('p', null, 'Probe card content'),
              ),
            ]),
          ]),
          ...[
            ['separator-horizontal-decorative', 'horizontal', true],
            ['separator-vertical-decorative', 'vertical', true],
            ['separator-horizontal-semantic', 'horizontal', false],
            ['separator-vertical-semantic', 'vertical', false],
          ].map(([id, orientation, decorative]) =>
            vue.h(
              'div',
              { 'data-probe': id, style: 'height:40px;display:flex;align-items:center' },
              [vue.h(Separator, { orientation, decorative })],
            ),
          ),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return {
    mounted: [
      'disclosure',
      'card',
      'separator-horizontal-decorative',
      'separator-vertical-decorative',
      'separator-horizontal-semantic',
      'separator-vertical-semantic',
    ].every((id) => Boolean(root.querySelector(`[data-probe="${id}"]`))),
  };
}, WEB_UI);

// 挂载断言：两条探针各验一次（同 ADR-071/072）
check(mounted.mounted, 'surfaces.mount');

const read = () =>
  page.evaluate(() => {
    /** 令牌取色：断言对比设计令牌而不是写死色值。 */
    const token = (name) => {
      const probe = document.createElement('div');
      probe.style.color = `var(${name})`;
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const probe = document.querySelector('#ui-probe');
    const style = (el) => getComputedStyle(el);
    const alerts = [
      ...probe.querySelectorAll('[data-group="alerts"] > [data-tone]:not([data-kind])'),
    ].map((el) => ({
      tone: el.getAttribute('data-tone'),
      role: el.getAttribute('role'),
      iconSig: (() => {
        const svg = el.querySelector('svg');
        if (!svg) return null;
        return [...svg.children]
          .map(
            (c) =>
              c.getAttribute('d') ??
              (c.getAttribute('cx') ?? '') + ':' + (c.getAttribute('cy') ?? ''),
          )
          .join('|');
      })(),
      iconAriaHidden: el.querySelector('svg')?.getAttribute('aria-hidden') ?? null,
      bg: style(el).backgroundColor,
      border: style(el).borderTopColor,
      color: style(el).color,
      radius: style(el).borderTopLeftRadius,
      margin: style(el).margin,
      font: style(el).fontFamily,
    }));
    const silentAlert = probe.querySelector('[data-kind="alert-silent"]');
    const badges = [...probe.querySelectorAll('[data-kind]')];
    const chip = probe.querySelector('[data-kind="chip"]');
    const chipStatic = probe.querySelector('[data-kind="chip-static"]');
    const chipDisabled = probe.querySelector('[data-kind="chip-disabled"]');
    const empty = probe.querySelector('[data-group="empty"] > div');
    const segmented = probe.querySelector('[data-group="segmented"]');
    const segButtons = [...segmented.querySelectorAll('button')];
    const segIndicator = segmented.querySelector('span[aria-hidden="true"]');
    const segSelected = segButtons.find((button) => button.getAttribute('aria-pressed') === 'true');
    return {
      alerts,
      silentAlertRole: silentAlert?.getAttribute('role') ?? null,
      tokens: {
        dangerInk: token('--ui-danger-ink'),
        warnInk: token('--ui-warn-ink'),
        successInk: token('--ui-success-ink'),
        inkSoft: token('--ui-ink-soft'),
        brand: token('--ui-brand'),
        brandSolid: token('--ui-brand-solid'),
        dotBrand: token('--ui-brand'),
      },
      badges: badges.map((el) => ({
        kind: el.getAttribute('data-kind'),
        tag: el.tagName.toLowerCase(),
        text: el.textContent.trim(),
        bg: style(el).backgroundColor,
        color: style(el).color,
        dotColor: el.querySelector('span') ? style(el.querySelector('span')).backgroundColor : null,
        dotCount: el.querySelectorAll('span[aria-hidden="true"]').length,
      })),
      chip: chip
        ? {
            tag: chip.tagName.toLowerCase(),
            pressed: chip.getAttribute('aria-pressed'),
            text: chip.textContent.trim(),
            bg: style(chip).backgroundColor,
            radius: style(chip).borderTopLeftRadius,
            height: Math.round(chip.getBoundingClientRect().height),
            cursor: style(chip).cursor,
          }
        : null,
      chipStatic: chipStatic
        ? { tag: chipStatic.tagName.toLowerCase(), role: chipStatic.getAttribute('role') }
        : null,
      chipDisabled: chipDisabled
        ? {
            disabled: chipDisabled.disabled,
            opacity: style(chipDisabled).opacity,
            cursor: style(chipDisabled).cursor,
          }
        : null,
      empty: empty
        ? (() => {
            const title = empty.querySelector('div[data-ui-empty-title]');
            const hint = empty.querySelector('div[data-ui-empty-hint]');
            const action = empty.querySelector('div[data-ui-empty-action]');
            const icon = empty.querySelector('[data-icon="empty"]');
            return {
              title: title?.textContent?.trim() ?? null,
              titleFont: title ? style(title).fontFamily : null,
              titleMargin: title ? style(title).margin : null,
              hint: hint?.textContent?.trim() ?? null,
              hintMargin: hint ? style(hint).margin : null,
              padding: style(empty).padding,
              align: style(empty).textAlign,
              iconSlot: !!icon,
              iconWrapped: icon?.parentElement?.getAttribute('aria-hidden') ?? null,
              iconToTitle:
                icon && title
                  ? Math.round(
                      title.getBoundingClientRect().top - icon.getBoundingClientRect().bottom,
                    )
                  : null,
              actionSlot: !!action,
              actionGap:
                hint && action
                  ? Math.round(
                      action.getBoundingClientRect().top - hint.getBoundingClientRect().bottom,
                    )
                  : null,
            };
          })()
        : null,
      segmented: {
        groupRole: segmented.querySelector('[role="group"]')?.getAttribute('role') ?? null,
        groupLabel: segmented.querySelector('[role="group"]')?.getAttribute('aria-label') ?? null,
        pressed: segButtons.map((button) => button.getAttribute('aria-pressed')),
        labels: segButtons.map((button) => button.textContent.trim()),
        tabbable: segButtons.filter((button) => button.tabIndex === 0).length,
        selectedWeight: segSelected ? style(segSelected).fontWeight : null,
        unselectedWeight: segButtons.find(
          (button) => button.getAttribute('aria-pressed') === 'false',
        )
          ? style(segButtons.find((button) => button.getAttribute('aria-pressed') === 'false'))
              .fontWeight
          : null,
        indicator: segIndicator
          ? {
              width: Math.round(segIndicator.getBoundingClientRect().width),
              height: Math.round(segIndicator.getBoundingClientRect().height),
              selectedWidth: segSelected
                ? Math.round(segSelected.getBoundingClientRect().width)
                : null,
              radius: style(segIndicator).borderTopLeftRadius,
              bg: style(segIndicator).backgroundColor,
            }
          : null,
        model: window.__surfacesState.tab,
        height: Math.round(
          segmented.querySelector('[role="group"]').getBoundingClientRect().height,
        ),
      },
    };
  });

export { page, browser, consoleErrors, SHOTS, read };

/** 收口：控制台零错误 + 汇总 + 关浏览器 + 退出码。 */
export async function finish(id = 'surfaces.console') {
  await finishProbe({ browser, consoleErrors, check, reporter, id });
}
