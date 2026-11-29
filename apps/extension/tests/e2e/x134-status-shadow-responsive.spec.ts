import { expect, test } from './fixtures/extension-harness';
import {
  JAV_IDS_STORE,
  installSehuatangMocks,
  seedAdultRecord,
  waitForBackgroundReady,
} from './fixtures/host-mocks';
import { probeStatusGeometry } from './fixtures/status-geometry-probe';
import { SEHUATANG_WATCHED_ROWS, sehuatangListHtml } from './fixtures/sehuatang-page';

const LIST_URL = 'https://www.sehuatang.net/forum-9-1.html';
const OVERLAY_ID = 'umm-sht-overlay';
const VIEWPORTS = [
  { width: 1280, height: 720, name: '720p' },
  { width: 1920, height: 1080, name: '1080p' },
  { width: 2560, height: 1440, name: '1440p' },
  { width: 3840, height: 2160, name: '4K' },
] as const;

test('Sehuatang Shadow status controls stay contained from 720p through 4K', async ({
  extContext,
  extPage,
}) => {
  await installSehuatangMocks(extContext, { listHtml: sehuatangListHtml() });
  for (const row of SEHUATANG_WATCHED_ROWS) {
    if (!row.avId) continue;
    expect((await seedAdultRecord(extPage, JAV_IDS_STORE, row.avId, LIST_URL)).success).toBe(true);
  }
  await waitForBackgroundReady(extPage);

  const page = await extContext.newPage();
  await page.goto(LIST_URL, { waitUntil: 'domcontentloaded' });
  await expect
    .poll(async () => (await probeStatusGeometry(page, OVERLAY_ID)).statusGeometry.length, {
      timeout: 60_000,
    })
    .toBeGreaterThan(0);

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const probe = await probeStatusGeometry(page, OVERLAY_ID);
    const result = await page.evaluate(() => ({
      viewport: { width: innerWidth, height: innerHeight },
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    expect(result.viewport, viewport.name).toEqual({
      width: viewport.width,
      height: viewport.height,
    });
    expect(result.overflowX, `${viewport.name} host overflow`).toBe(false);
    expect(probe.statusGeometry, `${viewport.name} status geometry`).not.toHaveLength(0);
    for (const status of probe.statusGeometry) {
      expect(status.width, `${viewport.name} status width`).toBeGreaterThanOrEqual(22);
      expect(status.height, `${viewport.name} status height`).toBeGreaterThanOrEqual(22);
      expect(status.right, `${viewport.name} status right`).toBeLessThanOrEqual(viewport.width + 1);
      expect(status.bottom, `${viewport.name} status bottom`).toBeLessThanOrEqual(
        viewport.height + 1,
      );
    }
    expect(probe.floatbarGeometry, `${viewport.name} floatbar`).not.toBeNull();
    expect(probe.floatbarGeometry!.left).toBeGreaterThanOrEqual(-1);
    expect(probe.floatbarGeometry!.right).toBeLessThanOrEqual(viewport.width + 1);
    expect(probe.floatbarGeometry!.bottom).toBeLessThanOrEqual(viewport.height + 1);
  }
});
