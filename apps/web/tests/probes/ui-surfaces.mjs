/**
 * 展示型原语实测（结构族）：UiDisclosure（键盘 / ARIA / 折叠与过渡）、UiCard 组合结构 / 类契约、
 * UiSeparator 横竖方向与装饰/语义模式、UiButton `defineExpose({ focus })`。
 *
 * 配色族（Alert/Badge/Chip/EmptyState/SegmentedControl/dark）在 `ui-surfaces-feedback.mjs`；
 * 机制在 `helpers/surfaces-lab.mjs`（ADR-074）。
 */
import { page, check, finish } from './helpers/surfaces-lab.mjs';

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

await finish();
