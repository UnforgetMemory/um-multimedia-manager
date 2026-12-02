/**
 * Doulist modal theme tokens (extracted from doulist-replace.ts, P2 split).
 *
 * Light/dark token set for the themed doulist management dialog.
 * Pure data — no DOM access.
 *
 * ADR-037：并入 ADR-033 iOS 语言（legacy light-DOM 面）。映射规则：
 *   - 表面 = iOS Grouped：light page #f2f2f7 / surface #fff / surface-2 #f0f0f5；
 *     dark surface #1c1c1e / secondary #2c2c2e（Vibrancy 族），输入底 #28282b。
 *   - 文字 = iOS 三级可访问档：light #1c1c1e / #48484a / #636366；
 *     dark #ffffff / #c7c7cc / #8e8e93。旧 #5d6a81 在 #fff 上仅 4.17:1（AA 缺陷）。
 *   - 品牌 = systemBlue：文字/焦点档 #0062cc（light）/ #4a9eff（dark）；
 *     实底档 #0066cc（light）/ #0a6fdb（dark），一律配白墨（onAccent 不再用深墨）。
 *   - 状态绿 checked = iOS st-done（#1b7a3d / #4cd07d）。
 */

export interface DialogTheme {
  overlayBg: string;
  panelBg: string;
  panelBorder: string;
  panelShadow: string;
  headerBg: string;
  headerBorder: string;
  titleColor: string;
  closeColor: string;
  closeHoverBg: string;
  closeHoverColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  surfaceAlt: string;
  borderDark: string;
  inputBg: string;
  inputBorder: string;
  onAccent: string;
  accent: string;
  accentGlow: string;
  accentSubtle: string;
  tableHeaderBg: string;
  theadText: string;
  rowBorder: string;
  rowHover: string;
  selectedBg: string;
  checkedColor: string;
  checkedBg: string;
  uncheckedColor: string;
  confirmBg: string;
  emptyText: string;
  scrollThumb: string;
  placeholderColor: string;
  labelColor: string;
  yesBtnBg: string;
  noBtnBg: string;
  noBtnText: string;
  noBtnBorder: string;
  borderInputBlur: string;
}

export function createDialogTheme(dark: boolean): DialogTheme {
  // Dark branch = iOS Grouped 暗面（Vibrancy 族 #1c1c1e/#2c2c2e/#3a3a3c，
  // 白-alpha 分隔线）；light branch = iOS Grouped 亮面。两套均见 ADR-037。
  return {
    overlayBg: dark ? 'rgb(0 0 0 / 0.58)' : 'rgb(0 0 0 / 0.32)',
    panelBg: dark ? '#1c1c1e' : '#ffffff',
    panelBorder: dark ? 'rgb(255 255 255 / 0.1)' : '#d1d1d6',
    panelShadow: dark ? 'rgb(0 0 0 / 0.4)' : 'rgb(0 0 0 / 0.15)',
    headerBg: dark ? '#28282b' : '#f0f0f5',
    headerBorder: dark ? 'rgb(255 255 255 / 0.08)' : '#d1d1d6',
    titleColor: dark ? '#ffffff' : '#1c1c1e',
    closeColor: dark ? '#8e8e93' : '#636366',
    closeHoverBg: dark ? '#3a3a3c' : '#f0f0f5',
    closeHoverColor: dark ? '#ffffff' : '#1c1c1e',
    textPrimary: dark ? '#ffffff' : '#1c1c1e',
    textSecondary: dark ? '#c7c7cc' : '#48484a',
    textMuted: dark ? '#8e8e93' : '#636366',
    surfaceAlt: dark ? '#3a3a3c' : '#ffffff',
    borderDark: dark ? '#7c7c80' : '#8a8a8e',
    inputBg: dark ? '#28282b' : '#f2f2f7',
    inputBorder: dark ? '#7c7c80' : '#8a8a8e',
    onAccent: '#ffffff',
    accent: dark ? '#4a9eff' : '#0062cc',
    accentGlow: dark ? 'rgb(74 158 255 / 0.16)' : 'rgb(0 102 204 / 0.14)',
    accentSubtle: dark ? 'rgb(74 158 255 / 0.1)' : 'rgb(0 102 204 / 0.07)',
    tableHeaderBg: dark ? '#28282b' : '#f0f0f5',
    theadText: dark ? '#8e8e93' : '#636366',
    rowBorder: dark ? 'rgb(255 255 255 / 0.08)' : '#e5e5ea',
    rowHover: dark ? '#28282b' : '#f0f0f5',
    selectedBg: dark ? 'rgb(74 158 255 / 0.14)' : '#e9f2ff',
    checkedColor: dark ? '#4cd07d' : '#1b7a3d',
    checkedBg: dark ? 'rgb(76 208 125 / 0.14)' : 'rgb(27 122 61 / 0.1)',
    uncheckedColor: dark ? '#8e8e93' : '#636366',
    confirmBg: dark ? 'rgb(28 28 30 / 0.93)' : 'rgb(255 255 255 / 0.93)',
    emptyText: dark ? '#8e8e93' : '#636366',
    scrollThumb: dark ? '#48484a' : '#c7c7cc',
    placeholderColor: dark ? '#8e8e93' : '#636366',
    labelColor: dark ? '#8e8e93' : '#636366',
    yesBtnBg: dark ? '#0a6fdb' : '#0066cc',
    noBtnBg: dark ? '#3a3a3c' : '#ffffff',
    noBtnText: dark ? '#c7c7cc' : '#48484a',
    noBtnBorder: dark ? '#7c7c80' : '#8a8a8e',
    borderInputBlur: dark ? '#7c7c80' : '#8a8a8e',
  };
}
