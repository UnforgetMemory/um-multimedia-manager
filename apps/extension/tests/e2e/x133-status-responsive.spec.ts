import { expect, test } from './fixtures/extension-harness';
import {
  BANGUMI_STORE,
  installBangumiMocks,
  seedRecord,
  waitForBackgroundReady,
} from './fixtures/host-mocks';
import { BANGUMI_LIST_ITEMS, bangumiBrowserListHtml } from './fixtures/bangumi-page';

const LIST_URL = 'https://bangumi.tv/anime/browser';
const VIEWPORTS = [
  { width: 1280, height: 720, name: '720p' },
  { width: 1920, height: 1080, name: '1080p' },
  { width: 2560, height: 1440, name: '1440p' },
  { width: 3840, height: 2160, name: '4K' },
] as const;

test('legacy status markers remain readable and contained from 720p through 4K', async ({
  extContext,
  extPage,
}) => {
  await installBangumiMocks(extContext, { browserListHtml: bangumiBrowserListHtml() });
  for (const item of BANGUMI_LIST_ITEMS) {
    if (item.status === null || item.decoyId) continue;
    expect(
      (
        await seedRecord(
          extPage,
          BANGUMI_STORE,
          `tv::${item.subjectId}`,
          `https://bangumi.tv/subject/${item.subjectId}/`,
          item.status,
          item.rating,
        )
      ).success,
    ).toBe(true);
  }
  await waitForBackgroundReady(extPage, BANGUMI_STORE);

  const page = await extContext.newPage();
  await page.goto(LIST_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#umm-global-styles')).toBeAttached({ timeout: 60_000 });
  await expect(page.locator('.umm-list-status')).toHaveCount(4, { timeout: 30_000 });

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const result = await page.evaluate(() => {
      const documentWidth = document.documentElement.scrollWidth;
      const markers = [...document.querySelectorAll<HTMLElement>('.umm-list-status')];
      return {
        viewport: { width: innerWidth, height: innerHeight },
        overflowX: documentWidth > innerWidth + 1,
        markers: markers.map((marker) => {
          const box = marker.getBoundingClientRect();
          return {
            width: box.width,
            height: box.height,
            right: box.right,
            text: marker.textContent?.trim() ?? '',
            fontSize: getComputedStyle(marker).fontSize,
            lineHeight: getComputedStyle(marker).lineHeight,
            card: (() => {
              const card = marker.closest('li');
              const cardBox = card?.getBoundingClientRect();
              return cardBox ? { left: cardBox.left, right: cardBox.right } : null;
            })(),
          };
        }),
      };
    });
    expect(result.viewport, viewport.name).toEqual({
      width: viewport.width,
      height: viewport.height,
    });
    expect(result.overflowX, `${viewport.name} should not overflow horizontally`).toBe(false);
    expect(result.markers, `${viewport.name} should render four markers`).toHaveLength(4);
    for (const marker of result.markers) {
      expect(marker.width, `${viewport.name} marker width`).toBeGreaterThanOrEqual(22);
      expect(marker.height, `${viewport.name} marker height`).toBeGreaterThanOrEqual(22);
      expect(marker.right, `${viewport.name} marker right edge`).toBeLessThanOrEqual(
        (marker.card?.right ?? viewport.width) + 1,
      );
      expect(marker.text, `${viewport.name} marker text`).not.toBe('');
      expect(marker.fontSize, `${viewport.name} marker font`).toMatch(/^\d+(?:\.\d+)?px$/);
    }
  }
});
