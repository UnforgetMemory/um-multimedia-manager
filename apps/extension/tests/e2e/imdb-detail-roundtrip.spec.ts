/**
 * X13 #2 — legacy content-script detail round trip (IMDb).
 *
 * Chain (all real, background IndexedDB included):
 *   content.ts (matches *://www.imdb.com/title/tt*) → fullInit (healthCheck +
 *   injectGlobalStyles) → router.ts `www.imdb.com/title/tt` route →
 *   handlers/imdb.ts handleIMDbDetailPage → createDetailPageHandler:
 *   waitForElement([data-testid=hero__pageTitle]) → scanIMDbPageStatus →
 *   Store.dbGet(imdb_records) → renderIMDbStatusChip (.umm-status-chip
 *   [data-umm-owner=imdb-movie]) → on page-done: Store.dbPut + toast.
 *   startIMDbStateObserver then re-runs the WHOLE pipeline when IMDb's own
 *   state nodes mutate (user clicks watched / rates) — simulated here by
 *   mutating exactly those DOM nodes, no reload.
 *
 * Key contract proven end-to-end: `{type}::{providerId}` =
 * `movie::tt0111161` in store `imdb_records` (identity.fromUrl pins IMDb to
 * type 'movie'), read back through the MV3 service worker via DB_GET.
 */

import {
  IMDB_STORE,
  expect,
  installImdbMocks,
  makeStoreRecord,
  sendRuntimeMessage,
  test,
} from './fixtures/extension-harness';
import { imdbTitlePageHtml } from './fixtures/imdb-title-page';

const TITLE_ID = 'tt0111161';
const TITLE = 'The E2E Redemption';
const RECORD_KEY = `movie::${TITLE_ID}`;
const TITLE_URL = `https://www.imdb.com/title/${TITLE_ID}/`;

const CHIP = '.umm-status-chip[data-umm-owner="imdb-movie"]';

/** Mutate the two IMDb state carriers exactly as IMDb's own JS would. */
async function simulateUserMarkWatched(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate((titleId) => {
    const watchedBtn = document.querySelector<HTMLButtonElement>(
      `[data-testid="watched-button-${titleId}"]`,
    );
    if (!watchedBtn) throw new Error('[e2e] watched button missing from fixture');
    watchedBtn.setAttribute('aria-pressed', 'true');
    watchedBtn.textContent = 'Watched';

    const ratingBtn = document.querySelector<HTMLButtonElement>(
      '[data-testid="hero-rating-bar__user-rating"] button',
    );
    if (!ratingBtn) throw new Error('[e2e] rating bar missing from fixture');
    ratingBtn.querySelector('[data-testid="hero-rating-bar__user-rating__unrated"]')?.remove();
    ratingBtn.setAttribute('aria-label', '8/10');
    ratingBtn.textContent = '8/10';
  }, TITLE_ID);
}

test('legacy IMDb pipeline: chip mounts, user-marking is picked up live and persisted to imdb_records', async ({
  extContext,
  extPage,
}) => {
  await installImdbMocks(extContext, {
    titleDetailHtml: imdbTitlePageHtml({ titleId: TITLE_ID, title: TITLE, watched: false }),
  });

  const page = await extContext.newPage();
  await page.goto(TITLE_URL, { waitUntil: 'domcontentloaded' });

  // Pipeline ran once on load: scan=none → dbGet(empty) → chip rendered, no DB write.
  const chip = page.locator(CHIP);
  await expect(chip).toHaveCount(1, { timeout: 60_000 });
  await expect(chip).toHaveAttribute('data-status', 'none');
  const initial = await sendRuntimeMessage(extPage, 'DB_GET', {
    storeName: IMDB_STORE,
    key: RECORD_KEY,
  });
  expect(initial.success).toBe(true);
  expect(initial.record ?? null).toBe(null);

  // User marks watched + rates 8/10 on the host page → state observer re-runs
  // the full pipeline → chip flips to done WITHOUT reload + base save writes.
  await simulateUserMarkWatched(page);
  await expect(chip).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(chip.locator('.umm-rating')).toHaveText('8/10');
  // The replace path keeps exactly one chip on the anchor row.
  await expect(page.locator(CHIP)).toHaveCount(1);

  // The record really landed in the background IndexedDB under the
  // {type}::{providerId} key (answer comes from the MV3 service worker).
  await expect
    .poll(
      async () => {
        const res = await sendRuntimeMessage(extPage, 'DB_GET', {
          storeName: IMDB_STORE,
          key: RECORD_KEY,
        });
        return `${String(res.record?.status)}|${String(res.record?.rating)}`;
      },
      { timeout: 30_000 },
    )
    .toBe('2|8');
  const stored = await sendRuntimeMessage(extPage, 'DB_GET', {
    storeName: IMDB_STORE,
    key: RECORD_KEY,
  });
  expect(stored.record?.url).toBe(TITLE_URL);
});

test('legacy IMDb pipeline: prewatched page renders done chip and backfills the record on first load', async ({
  extContext,
  extPage,
}) => {
  await installImdbMocks(extContext, {
    titleDetailHtml: imdbTitlePageHtml({
      titleId: TITLE_ID,
      title: TITLE,
      watched: true,
      userRating: 9,
    }),
  });

  const page = await extContext.newPage();
  await page.goto(TITLE_URL, { waitUntil: 'domcontentloaded' });

  const chip = page.locator(CHIP);
  await expect(chip).toHaveCount(1, { timeout: 60_000 });
  await expect(chip).toHaveAttribute('data-status', 'done');
  await expect(chip.locator('.umm-rating')).toHaveText('9/10');

  await expect
    .poll(
      async () => {
        const res = await sendRuntimeMessage(extPage, 'DB_GET', {
          storeName: IMDB_STORE,
          key: RECORD_KEY,
        });
        return res.record?.status ?? -1;
      },
      { timeout: 30_000 },
    )
    .toBe(2);
});

/**
 * X32 #2 — the external-write direction on the legacy detail chain.
 *
 * The IMDb state observer re-runs the pipeline when IMDb's OWN nodes mutate,
 * which covers the user-marked case. A record written elsewhere (popup, another
 * tab, NeoDB/WebDAV sync) changes no host DOM at all, so nothing re-renders the
 * chip until reload. This test therefore touches ONLY the database.
 */
test('an external record write and a later delete refresh the IMDb chip without any host DOM change', async ({
  extContext,
  extPage,
}) => {
  await installImdbMocks(extContext, {
    titleDetailHtml: imdbTitlePageHtml({ titleId: TITLE_ID, title: TITLE, watched: false }),
  });

  const page = await extContext.newPage();
  await page.goto(TITLE_URL, { waitUntil: 'domcontentloaded' });

  const chip = page.locator(CHIP);
  await expect(chip).toHaveCount(1, { timeout: 60_000 });
  await expect(chip).not.toHaveAttribute('data-status', 'done');

  // Reload would fake freshness: a token proves this very document survived.
  await page.evaluate(() => {
    (window as Window & { __ummDocToken?: string }).__ummDocToken = 'pre-write';
  });

  const put = await sendRuntimeMessage(extPage, 'DB_PUT', {
    storeName: IMDB_STORE,
    key: RECORD_KEY,
    record: makeStoreRecord(TITLE_URL, 2, 9),
  });
  expect(put.success).toBe(true);

  await expect(chip).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(chip.locator('.umm-rating')).toHaveText('9/10');
  // Exactly one chip: the refresh must replace, never stack.
  await expect(page.locator(CHIP)).toHaveCount(1);

  const del = await sendRuntimeMessage(extPage, 'DB_DELETE', {
    storeName: IMDB_STORE,
    key: RECORD_KEY,
  });
  expect(del.success).toBe(true);

  await expect(chip).not.toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(page.locator(CHIP)).toHaveCount(1);
  expect(page.url()).toBe(TITLE_URL);
  const token = await page.evaluate(
    () => (window as Window & { __ummDocToken?: string }).__ummDocToken,
  );
  expect(token).toBe('pre-write');
});

/**
 * ADR-037 浏览器级收口：legacy 注入层的 iOS 角色在真实 Chromium 中解析为实测值。
 *
 * 此前 ADR-037 的值正确性只有 ds:check 对比度矩阵 + 纯函数单测（Node 侧字符串），
 * 没有「层叠 + computed style」证据。本用例在真实 IMDb 宿主页上量：
 * 浅/深两套 `--umm-*` 令牌、主按钮实底（渐变/平铺）、面板表面与状态文字档。
 * bite 边界：任何 role 值回退（accent/primary/done-text/panel）都会让断言变红。
 */
test('legacy injected styles resolve the ADR-037 iOS roles in a real browser (light + dark)', async ({
  extContext,
  extPage,
}) => {
  await installImdbMocks(extContext, {
    titleDetailHtml: imdbTitlePageHtml({ titleId: TITLE_ID, title: TITLE, watched: false }),
  });

  const page = await extContext.newPage();
  await page.goto(TITLE_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(CHIP)).toHaveCount(1, { timeout: 60_000 });

  const setTheme = async (theme: 'light' | 'dark'): Promise<void> => {
    await extPage.evaluate(async (value) => {
      await chrome.storage.local.set({ 'umm:appearance': { theme: value } });
    }, theme);
    await page.waitForFunction(
      (expected) => document.documentElement.getAttribute('data-umm-theme') === expected,
      theme,
    );
  };

  /** 注入一个共享组件探针，量真实层叠后的 computed 值（不依赖页面已有元素）。 */
  const measure = () =>
    page.evaluate(() => {
      const btn = document.createElement('button');
      btn.className = 'umm-btn umm-btn--primary';
      const panel = document.createElement('div');
      panel.className = 'umm-panel';
      panel.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(btn, panel);
      const root = getComputedStyle(document.documentElement);
      const btnStyle = getComputedStyle(btn);
      const panelStyle = getComputedStyle(panel);
      const result = {
        attr: document.documentElement.getAttribute('data-umm-theme'),
        accent: root.getPropertyValue('--umm-accent').trim(),
        doneText: root.getPropertyValue('--umm-text-done').trim(),
        secondary: root.getPropertyValue('--umm-overlay-text-secondary').trim(),
        primaryImage: btnStyle.backgroundImage,
        primaryColor: btnStyle.backgroundColor,
        panelBg: panelStyle.backgroundColor,
      };
      btn.remove();
      panel.remove();
      return result;
    });

  await setTheme('light');
  const light = await measure();
  expect(light.attr).toBe('light');
  expect(light.accent).toBe('#0062cc');
  // 实底 = iOS systemBlue solid pair 渐变（#0066cc → #0057ad，白字 5.57/7.08）
  expect(light.primaryImage).toContain('linear-gradient');
  expect(light.primaryImage).toContain('rgb(0, 102, 204)');
  expect(light.primaryImage).toContain('rgb(0, 87, 173)');
  // iOS Grouped 表面：面板 = surface #ffffff
  expect(light.panelBg).toBe('rgb(255, 255, 255)');
  expect(light.doneText).toBe('#1b7a3d');

  await setTheme('dark');
  const dark = await measure();
  expect(dark.attr).toBe('dark');
  expect(dark.accent).toBe('#4a9eff');
  // 暗色 primary = ios-brand-fill-dark 平铺实底（白字 4.87）
  expect(dark.primaryImage).toBe('none');
  expect(dark.primaryColor).toBe('rgb(10, 111, 219)');
  // ADR-044：暗面并入 iOS Grouped——面板 = surface-2 #28282b、次级文字 = iOS dark ink-soft。
  expect(dark.panelBg).toBe('rgb(40, 40, 43)');
  expect(dark.doneText).toBe('#4cd07d');
  expect(dark.secondary).toBe('#c7c7cc');

  // 还原浅色，避免污染同一 context 的后续用例
  await setTheme('light');
});
