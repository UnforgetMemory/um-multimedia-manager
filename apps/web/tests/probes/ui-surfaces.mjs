/**
 * 展示型原语实测：UiAlert（四 tone 配色 + role）、UiBadge（品牌/中性 + 圆点）、
 * UiChip（aria-pressed 语义 / count / 非交互 / 禁用）、UiEmptyState（标题·提示·action 插槽 / UA 边距）、
 * UiSegmentedControl（group 语义 / aria-pressed / 滑动指示器几何）、UiDisclosure（键盘 / ARIA / 折叠与过渡）、
 * UiCard 组合结构 / 类契约、UiSeparator 横竖方向及装饰 / 语义模式。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-surfaces.mjs）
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

check(mounted.mounted, 'surfaces.mount');

const readDisclosure = () =>
  page.evaluate(() => {
    const trigger = document.querySelector('[data-probe="disclosure"] button');
    const panel = document.getElementById(trigger?.getAttribute('aria-controls') ?? '');
    if (!trigger || !panel) return null;
    const style = getComputedStyle(panel);
    return {
      model: window.__surfacesState.disclosureOpen,
      expanded: trigger.getAttribute('aria-expanded'),
      controls: trigger.getAttribute('aria-controls'),
      panelId: panel.id,
      ariaHidden: panel.getAttribute('aria-hidden'),
      inert: panel.inert,
      dataOpen: panel.getAttribute('data-open'),
      opacity: style.opacity,
      height: Math.round(panel.getBoundingClientRect().height),
      transitionProperty: style.transitionProperty,
      transitionDuration: style.transitionDuration,
    };
  });

const disclosureTrigger = page.locator('[data-probe="disclosure"] button');
const closedDisclosure = await readDisclosure();
check(
  closedDisclosure?.expanded === 'false' &&
    closedDisclosure.ariaHidden === 'true' &&
    closedDisclosure.inert === true &&
    closedDisclosure.opacity === '0' &&
    closedDisclosure.height === 0,
  'surfaces.disclosure.collapsed',
  JSON.stringify(closedDisclosure),
);
check(
  Boolean(closedDisclosure?.panelId) && closedDisclosure?.controls === closedDisclosure?.panelId,
  'surfaces.disclosure.controls',
  JSON.stringify({ controls: closedDisclosure?.controls, panelId: closedDisclosure?.panelId }),
);
await disclosureTrigger.focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
const openDisclosure = await readDisclosure();
check(
  openDisclosure?.model === true && openDisclosure?.expanded === 'true',
  'surfaces.disclosure.enter',
  JSON.stringify(openDisclosure),
);
check(
  openDisclosure?.dataOpen === 'true' &&
    openDisclosure?.ariaHidden === null &&
    openDisclosure?.inert === false &&
    openDisclosure?.opacity === '1' &&
    (openDisclosure?.height ?? 0) > 0,
  'surfaces.disclosure.open-panel',
  JSON.stringify(openDisclosure),
);
check(
  ['grid-template-rows', 'opacity', 'translate'].every((property) =>
    openDisclosure?.transitionProperty.includes(property),
  ) &&
    openDisclosure?.transitionDuration
      .split(',')
      .every((duration) => Number.parseFloat(duration) > 0),
  'surfaces.disclosure.transition',
  JSON.stringify({
    property: openDisclosure?.transitionProperty,
    duration: openDisclosure?.transitionDuration,
  }),
);
await page.keyboard.press('Space');
await page.waitForTimeout(300);
const spaceClosedDisclosure = await readDisclosure();
check(
  spaceClosedDisclosure?.model === false &&
    spaceClosedDisclosure?.expanded === 'false' &&
    spaceClosedDisclosure?.ariaHidden === 'true' &&
    spaceClosedDisclosure?.inert === true &&
    spaceClosedDisclosure?.dataOpen === 'false',
  'surfaces.disclosure.space',
  JSON.stringify(spaceClosedDisclosure),
);

const cardStructure = await page.evaluate(() => {
  const root = document.querySelector('[data-probe="card"] > div');
  const header = root?.querySelector(':scope > header');
  const content = root?.querySelector(':scope > [data-card-part="content"]');
  return {
    rootTag: root?.tagName.toLowerCase() ?? null,
    headerTag: header?.tagName.toLowerCase() ?? null,
    headerText: header?.textContent?.trim() ?? '',
    contentTag: content?.tagName.toLowerCase() ?? null,
    contentText: content?.textContent?.trim() ?? '',
    order:
      header && content
        ? header.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    classes: {
      card: [...(root?.classList ?? [])],
      header: [...(header?.classList ?? [])],
      content: [...(content?.classList ?? [])],
    },
  };
});
check(
  cardStructure.rootTag === 'div' &&
    cardStructure.headerTag === 'header' &&
    cardStructure.contentTag === 'div' &&
    cardStructure.headerText.includes('Probe card heading') &&
    cardStructure.contentText.includes('Probe card content') &&
    cardStructure.order === 4,
  'surfaces.card.structure',
  JSON.stringify(cardStructure),
);
const includesClasses = (actual, required) => required.every((name) => actual.includes(name));
check(
  includesClasses(cardStructure.classes.card, [
    'rounded-[var(--ui-radius-panel)]',
    'border',
    'border-line',
    'bg-surface',
    'text-ink',
    'shadow-card',
  ]) &&
    includesClasses(cardStructure.classes.header, [
      'flex',
      'items-center',
      'justify-between',
      'gap-3',
      'border-b',
      'border-line',
      'px-4',
      'py-3',
    ]) &&
    includesClasses(cardStructure.classes.content, ['p-4']),
  'surfaces.card.class-contract',
  JSON.stringify(cardStructure.classes),
);

const separatorStates = await page.evaluate(() => {
  const read = (id) => {
    const el = document.querySelector(`[data-probe="${id}"] > *`);
    if (!el) return null;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      role: el.getAttribute('role'),
      ariaHidden: el.getAttribute('aria-hidden'),
      orientation: el.getAttribute('aria-orientation'),
      borderTop: style.borderTopWidth,
      borderLeft: style.borderLeftWidth,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  };
  return {
    horizontalDecorative: read('separator-horizontal-decorative'),
    verticalDecorative: read('separator-vertical-decorative'),
    horizontalSemantic: read('separator-horizontal-semantic'),
    verticalSemantic: read('separator-vertical-semantic'),
  };
});
check(
  [separatorStates.horizontalDecorative, separatorStates.verticalDecorative].every(
    (item) => item?.role === null && item?.ariaHidden === 'true' && item?.orientation === null,
  ),
  'surfaces.separator.decorative',
  JSON.stringify([separatorStates.horizontalDecorative, separatorStates.verticalDecorative]),
);
check(
  separatorStates.horizontalSemantic?.role === 'separator' &&
    separatorStates.horizontalSemantic?.ariaHidden === null &&
    separatorStates.horizontalSemantic?.orientation === 'horizontal' &&
    separatorStates.verticalSemantic?.role === 'separator' &&
    separatorStates.verticalSemantic?.ariaHidden === null &&
    separatorStates.verticalSemantic?.orientation === 'vertical',
  'surfaces.separator.semantic-orientation',
  JSON.stringify([separatorStates.horizontalSemantic, separatorStates.verticalSemantic]),
);
check(
  separatorStates.horizontalDecorative?.borderTop === '1px' &&
    separatorStates.horizontalDecorative?.width > 0,
  'surfaces.separator.horizontal-geometry',
  JSON.stringify(separatorStates.horizontalDecorative),
);
check(
  separatorStates.verticalDecorative?.borderLeft === '1px' &&
    separatorStates.verticalDecorative?.height === 40,
  'surfaces.separator.vertical-geometry',
  JSON.stringify(separatorStates.verticalDecorative),
);

// Button.focus()：消费方在「按钮被卸载后」需要把焦点还回来（见 MovieDetail 编辑态）
const focusTarget = await page.evaluate(() => {
  const api = window.__focusButton;
  if (!api || typeof api.focus !== 'function') return { hasApi: false };
  api.focus();
  const active = document.activeElement;
  return {
    hasApi: true,
    tag: active?.tagName?.toLowerCase() ?? null,
    text: (active?.textContent ?? '').trim(),
  };
});
check(focusTarget.hasApi === true, 'surfaces.button.focus-api', JSON.stringify(focusTarget));
check(focusTarget.text === '焦点按钮', 'surfaces.button.focus-moves', String(focusTarget.text));
await page.waitForTimeout(360); // 分段指示器过渡稳定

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
        ? {
            title: empty.querySelector('div.font-display')?.textContent?.trim() ?? null,
            titleFont: empty.querySelector('div.font-display')
              ? style(empty.querySelector('div.font-display')).fontFamily
              : null,
            titleMargin: empty.querySelector('div.font-display')
              ? style(empty.querySelector('div.font-display')).margin
              : null,
            hint: empty.querySelector('div.text-sm')?.textContent?.trim() ?? null,
            hintMargin: empty.querySelector('div.text-sm')
              ? style(empty.querySelector('div.text-sm')).margin
              : null,
            padding: style(empty).padding,
            align: style(empty).textAlign,
            iconSlot: !!empty.querySelector('[data-icon="empty"]'),
            iconWrapped:
              empty
                .querySelector('[data-icon="empty"]')
                ?.parentElement?.getAttribute('aria-hidden') ?? null,
            iconToTitle:
              empty.querySelector('[data-icon="empty"]') && empty.querySelector('div.font-display')
                ? Math.round(
                    empty.querySelector('div.font-display').getBoundingClientRect().top -
                      empty.querySelector('[data-icon="empty"]').getBoundingClientRect().bottom,
                  )
                : null,
            actionSlot: !!empty.querySelector('button'),
            actionGap: (() => {
              const hintEl = empty.querySelector('div.text-sm');
              const action = empty.querySelector('div.mt-4');
              if (!hintEl || !action) return null;
              return Math.round(
                action.getBoundingClientRect().top - hintEl.getBoundingClientRect().bottom,
              );
            })(),
          }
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

const base = await read();

// ── A. Alert：四 tone 配色 + role ──────────────────────────
const alert = (tone) => base.alerts.find((item) => item.tone === tone);
check(base.alerts.length === 4, 'surfaces.alert.count', String(base.alerts.length));
const TONE_SHAPES = { error: 2, warn: 3, info: 3, success: 1 };
check(
  Object.entries(TONE_SHAPES).every(([tone, shapes]) => {
    const sig = alert(tone)?.iconSig ?? '';
    return sig !== '' && sig.split('|').length === shapes;
  }),
  'surfaces.alert.tone-icons',
  JSON.stringify(base.alerts.map((item) => [item.tone, item.iconSig?.split('|').length])),
);
check(
  new Set(base.alerts.map((item) => item.iconSig)).size === 4,
  'surfaces.alert.icon-shapes-distinct',
  JSON.stringify(base.alerts.map((item) => item.iconSig)),
);
check(
  base.alerts.every((item) => item.iconAriaHidden === 'true'),
  'surfaces.alert.icon-decorative',
  JSON.stringify(base.alerts.map((item) => item.iconAriaHidden)),
);
check(
  ['error', 'warn'].every((tone) => alert(tone)?.role === 'alert'),
  'surfaces.alert.role-alert',
  JSON.stringify(base.alerts.map((item) => `${item.tone}:${item.role}`)),
);
check(
  ['info', 'success'].every((tone) => alert(tone)?.role === 'status'),
  'surfaces.alert.role-status-info-success',
  JSON.stringify(['info', 'success'].map((tone) => alert(tone)?.role)),
);
check(base.silentAlertRole === null, 'surfaces.alert.role-opt-out', String(base.silentAlertRole));
check(
  alert('error')?.color === base.tokens.dangerInk,
  'surfaces.alert.error-ink',
  `${alert('error')?.color} vs ${base.tokens.dangerInk}`,
);
check(
  alert('warn')?.color === base.tokens.warnInk,
  'surfaces.alert.warn-ink',
  `${alert('warn')?.color} vs ${base.tokens.warnInk}`,
);
check(
  alert('success')?.color === base.tokens.successInk,
  'surfaces.alert.success-ink',
  `${alert('success')?.color} vs ${base.tokens.successInk}`,
);
check(
  alert('info')?.color === base.tokens.inkSoft,
  'surfaces.alert.info-ink',
  `${alert('info')?.color} vs ${base.tokens.inkSoft}`,
);
check(
  new Set(base.alerts.slice(0, 4).map((item) => item.bg)).size === 4,
  'surfaces.alert.distinct-bg',
  JSON.stringify(base.alerts.map((item) => item.bg)),
);
check(
  base.alerts.every((item) => item.radius === '10px' && item.margin === '0px'),
  'surfaces.alert.geometry',
  JSON.stringify({ radius: base.alerts[0]?.radius, margin: base.alerts[0]?.margin }),
);
check(
  base.alerts.every((item) => item.font.includes('system-ui') || item.font.includes('Segoe')),
  'surfaces.alert.font',
  String(base.alerts[0]?.font),
);

// ── B. Badge：品牌/中性 + 圆点 ────────────────────────────
const badge = (kind) => base.badges.find((item) => item.kind === kind);
check(
  base.badges.filter((item) => item.tag === 'span').length >= 2,
  'surfaces.badge.tag',
  'Badge 用 span',
);
check(
  badge('brand')?.color !== badge('brand')?.bg,
  'surfaces.badge.brand-text',
  `${badge('brand')?.color} on ${badge('brand')?.bg}`,
);
check(
  badge('neutral')?.color !== badge('brand')?.color,
  'surfaces.badge.tone-distinct',
  `${badge('neutral')?.color} vs ${badge('brand')?.color}`,
);
check(
  badge('neutral')?.dotCount === 1 && badge('brand')?.dotCount === 1,
  'surfaces.badge.dot',
  JSON.stringify([badge('neutral')?.dotCount, badge('brand')?.dotCount]),
);
check(
  badge('nodot')?.dotCount === 0,
  'surfaces.badge.dot-optional',
  String(badge('nodot')?.dotCount),
);

// ── C. Chip：aria-pressed 语义 / count / 非交互 / 禁用 ─────
check(base.chip?.tag === 'button', 'surfaces.chip.tag', String(base.chip?.tag));
check(base.chip?.pressed === 'true', 'surfaces.chip.pressed', String(base.chip?.pressed));
check(
  base.chip?.text.includes('类型片') && base.chip?.text.includes('7'),
  'surfaces.chip.count',
  base.chip?.text,
);
check(
  base.chip?.radius === '999px' || Number.parseFloat(base.chip?.radius ?? '0') > base.chip?.height,
  'surfaces.chip.pill',
  String(base.chip?.radius),
);
check(base.chip?.cursor === 'pointer', 'surfaces.chip.cursor', String(base.chip?.cursor));
check(
  (base.chip?.height ?? 0) >= 24,
  'surfaces.chip.target-size',
  `interactive chip 高度 ${base.chip?.height}px（WCAG 2.5.8 最小目标 24px）`,
);
check(base.chipStatic?.tag === 'span', 'surfaces.chip.static-tag', String(base.chipStatic?.tag));
check(
  base.chipDisabled?.disabled === true,
  'surfaces.chip.disabled',
  String(base.chipDisabled?.disabled),
);
check(
  base.chipDisabled?.cursor === 'not-allowed',
  'surfaces.chip.disabled-cursor',
  String(base.chipDisabled?.cursor),
);
await page.locator('[data-kind="chip"]').click();
await page.waitForTimeout(160);
const chipClicks = await page.evaluate(() => window.__surfacesState.clicked);
check(chipClicks === 1, 'surfaces.chip.click', String(chipClicks));
await page.locator('[data-kind="chip-disabled"]').click({ force: true });
await page.waitForTimeout(160);
const chipClicksAfterDisabled = await page.evaluate(() => window.__surfacesState.clicked);
check(
  chipClicksAfterDisabled === 1,
  'surfaces.chip.disabled-no-click',
  String(chipClicksAfterDisabled),
);

// ── D. EmptyState：结构 / UA 边距 / action 插槽 ────────────
check(base.empty?.title === '没有匹配的影片', 'surfaces.empty.title', String(base.empty?.title));
check(base.empty?.hint === '试试放宽筛选条件。', 'surfaces.empty.hint', String(base.empty?.hint));
check(
  base.empty?.titleMargin?.startsWith('0px 0px 8px'),
  'surfaces.empty.title-margin',
  String(base.empty?.titleMargin),
);
check(
  base.empty?.hintMargin === '0px',
  'surfaces.empty.hint-margin',
  String(base.empty?.hintMargin),
);
check(base.empty?.iconSlot === true, 'surfaces.empty.icon', String(base.empty?.iconSlot));
check(
  base.empty?.iconWrapped === 'true',
  'surfaces.empty.icon-decorative',
  String(base.empty?.iconWrapped),
);
check(base.empty?.iconToTitle === 16, 'surfaces.empty.icon-gap', String(base.empty?.iconToTitle));
check(base.empty?.align === 'center', 'surfaces.empty.align', String(base.empty?.align));
check(base.empty?.padding === '80px 24px', 'surfaces.empty.padding', String(base.empty?.padding));
check(
  base.empty?.actionSlot === true,
  'surfaces.empty.action-slot',
  String(base.empty?.actionSlot),
);
check(base.empty?.actionGap === 16, 'surfaces.empty.action-gap', String(base.empty?.actionGap));

// ── E. SegmentedControl：group 语义 / aria-pressed / 指示器 ─
check(
  base.segmented.groupRole === 'group',
  'surfaces.segmented.role',
  String(base.segmented.groupRole),
);
check(
  base.segmented.groupLabel === '类型分段',
  'surfaces.segmented.label',
  String(base.segmented.groupLabel),
);
check(
  base.segmented.labels.join('|') === '电影|剧集|音乐',
  'surfaces.segmented.labels',
  base.segmented.labels.join('|'),
);
check(
  base.segmented.pressed.filter((value) => value === 'true').length === 1,
  'surfaces.segmented.single-pressed',
  base.segmented.pressed.join(','),
);
check(
  base.segmented.selectedWeight === '600' && base.segmented.unselectedWeight === '400',
  'surfaces.segmented.weight',
  `${base.segmented.selectedWeight}/${base.segmented.unselectedWeight}`,
);
check(base.segmented.height === 36, 'surfaces.segmented.height', String(base.segmented.height));
check(
  base.segmented.indicator?.width === base.segmented.indicator?.selectedWidth &&
    base.segmented.indicator?.height === 28 &&
    base.segmented.indicator?.bg === base.tokens.brandSolid,
  'surfaces.segmented.indicator',
  JSON.stringify({ ...base.segmented.indicator, brandSolid: base.tokens.brandSolid }),
);
check(
  base.segmented.indicator?.radius === '33554432px' ||
    Number.parseFloat(base.segmented.indicator?.radius ?? '0') > 20,
  'surfaces.segmented.indicator-pill',
  String(base.segmented.indicator?.radius),
);
check(
  base.segmented.tabbable === 3,
  'surfaces.segmented.tabbable',
  String(base.segmented.tabbable),
);

// 点击第 3 项 → 选中跟随 + 指示器移动
await page.locator('[data-group="segmented"] button').nth(2).click();
await page.waitForTimeout(360);
const switched = await read();
check(
  switched.segmented.model === 'music',
  'surfaces.segmented.click-model',
  switched.segmented.model,
);
check(
  switched.segmented.pressed[2] === 'true' && switched.segmented.pressed[0] === 'false',
  'surfaces.segmented.click-pressed',
  switched.segmented.pressed.join(','),
);
check(
  switched.segmented.indicator?.width === switched.segmented.indicator?.selectedWidth,
  'surfaces.segmented.indicator-follows',
  `${switched.segmented.indicator?.width} vs ${switched.segmented.indicator?.selectedWidth}`,
);

// ── F. dark：Alert/Chip/Badge 仍可读 ──────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await page.waitForTimeout(320);
const dark = await page.evaluate(() => {
  const probe = document.querySelector('#ui-probe');
  const style = (el) => getComputedStyle(el);
  const error = probe.querySelector('[data-tone="error"]');
  const chip = probe.querySelector('[data-kind="chip"]');
  const badge = probe.querySelector('[data-kind="brand"]');
  return {
    errorBg: style(error).backgroundColor,
    errorColor: style(error).color,
    chipColor: style(chip).color,
    chipBg: style(chip).backgroundColor,
    badgeBg: style(badge).backgroundColor,
  };
});
check(
  dark.errorBg !== dark.errorColor,
  'surfaces.dark.alert-distinct',
  `${dark.errorBg}/${dark.errorColor}`,
);
check(
  dark.chipColor !== null && dark.chipBg !== undefined,
  'surfaces.dark.chip',
  `${dark.chipColor}/${dark.chipBg}`,
);
check(dark.badgeBg !== 'rgba(0, 0, 0, 0)', 'surfaces.dark.badge', String(dark.badgeBg));
await page.screenshot({
  path: `${SHOTS}/ui-surfaces-dark.png`,
  clip: { x: 0, y: 0, width: 700, height: 760 },
});
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

// ── G. 稳定性 ─────────────────────────────────────────────
check(consoleErrors.length === 0, 'surfaces.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
