/**
 * 展示型原语实测（配色族）：UiAlert 四 tone 配色与 role、UiBadge 品牌/中性 + 圆点、
 * UiChip aria-pressed/count/禁用、UiEmptyState 结构与 action 插槽、UiSegmentedControl 语义与指示器几何、
 * dark 下配色仍可读。
 *
 * 结构族在 `ui-surfaces.mjs`；机制在 `helpers/surfaces-lab.mjs`（ADR-074）。
 */
import { page, check, SHOTS, read, finish } from './helpers/surfaces-lab.mjs';

// 分段指示器有过渡（宽度从 0 涨到选中项宽）：先等稳定再快照，否则 indicator 宽度会被读成 0
await page.waitForTimeout(360);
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

await finish();
