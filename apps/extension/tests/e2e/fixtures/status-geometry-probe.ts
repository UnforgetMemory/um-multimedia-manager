import type { Page } from '@playwright/test';

export interface StatusGeometryProbe {
  statusGeometry: Array<{ width: number; height: number; right: number; bottom: number }>;
  floatbarGeometry: { left: number; right: number; bottom: number } | null;
}

export async function probeStatusGeometry(
  page: Page,
  overlayId: string,
): Promise<StatusGeometryProbe> {
  return page.evaluate((id) => {
    const shadow = document.getElementById(id)?.shadowRoot;
    if (!shadow) return { statusGeometry: [], floatbarGeometry: null };
    const statusGeometry = Array.from(
      shadow.querySelectorAll<HTMLElement>('.umm-header-info, .umm-sht-stats, .umm-sht-tab-count'),
    ).map(({ offsetWidth: width, offsetHeight: height, offsetLeft: left }) => ({
      width,
      height,
      right: left + width,
      bottom: height,
    }));
    const floatbar = shadow.querySelector<HTMLElement>('.umm-sht-floatbar');
    return {
      statusGeometry,
      floatbarGeometry: floatbar
        ? {
            left: floatbar.offsetLeft,
            right: floatbar.offsetLeft + floatbar.offsetWidth,
            bottom: floatbar.offsetHeight,
          }
        : null,
    };
  }, overlayId);
}
