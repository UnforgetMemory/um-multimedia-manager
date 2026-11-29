/**
 * Theme-adaptive bar colors for the overview charts, read from the
 * `--umm-bar-*` design tokens via getComputedStyle (style.css registers them
 * per theme). Shared by WeeklyPanel and PlatformPanel — extracted from
 * OverviewTab.vue under the ≤600-line file gate.
 */

export function platformColor(hue: number, variant: 'bar' | 'icon'): string {
  const s = getComputedStyle(document.documentElement);
  const barL = s.getPropertyValue('--umm-bar-platform-l').trim();
  const iconL = s.getPropertyValue('--umm-bar-platform-icon-l').trim();
  switch (variant) {
    case 'bar':
      return `hsl(${hue}, 55%, ${barL || '45%'})`;
    case 'icon':
      return `hsl(${hue}, 55%, ${iconL || '40%'})`;
  }
}
