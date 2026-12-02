/**
 * X27-C — the marking dialog's real click surface (douban detail overlay).
 *
 * `detail-record-roundtrip.spec.ts` covers the golden path only (已看 + 评分 → 保存
 * → 落库 → 免重载回显). The bar itself exposes 13 click/keyboard handlers; the
 * branches that had never been driven in a real browser are exactly where the
 * regressions hide: the wish tab (which must NOT offer a rating row), the tag
 * chips and the Enter-to-add path, the comment counter, and the three dismissal
 * routes that must leave the store untouched.
 *
 * Every case asserts against the background-owned IndexedDB through the service
 * worker (DB_GET) rather than a UI echo, so "the dialog closed" can never be
 * mistaken for "nothing was written".
 */

import {
  DOUBAN_STORE,
  expect,
  installDoubanMocks,
  sendRuntimeMessage,
  test,
} from './fixtures/extension-harness';
import { doubanMovieDetailHtml, movieDetailUrl } from './fixtures/movie-detail-page';

const MASK = '#umm-detail-mask';
const MARK_BTN = `${MASK} .umm-mark-btn`;
const PANEL = `${MASK} .umm-dialog-panel`;
const ACTIVE_PICK = `${MASK} .umm-dialog-pick--active`;

/**
 * 选项按钮以 `data-umm-pick` 定位，不再按中文文案 `:has-text()`——文案现在经
 * content i18n 解析，语言取决于 harness（navigator.language=en-US）。
 * 需要断言「回显」时先读出该语言下的实际文本，再比对同一串：钉住的是
 * 对话框选项 ↔ 条上按钮/激活态 的配对，而非某种语言。
 */
type PickTab = 'wish' | 'do' | 'collect';
const pick = (tab: PickTab): string => `${MASK} .umm-dialog-pick[data-umm-pick="${tab}"]`;

async function pickLabel(
  page: import('@playwright/test').Page,
  tab: PickTab,
  { click }: { click: boolean },
): Promise<string> {
  const target = page.locator(pick(tab));
  const text = (await target.innerText()).trim();
  expect(text, `选项 ${tab} 在该语言下没有可见文案`).not.toBe('');
  if (click) await target.click();
  return text;
}

/** Distinct subject per case: the SW-owned store is shared across the suite. */
let subjectSeq = 0;

async function openDetail(
  extContext: import('@playwright/test').BrowserContext,
): Promise<{ page: import('@playwright/test').Page; key: string }> {
  const subjectId = `29${String(100000 + subjectSeq++).padStart(6, '0')}`;
  await installDoubanMocks(extContext, {
    movieDetailHtml: doubanMovieDetailHtml({ subjectId, title: `E2E 标记交互 ${subjectId}` }),
  });
  const page = await extContext.newPage();
  await page.goto(movieDetailUrl(subjectId), { waitUntil: 'domcontentloaded' });
  await expect(page.locator(MARK_BTN)).toBeVisible({ timeout: 60_000 });
  return { page, key: `movie::${subjectId}` };
}

async function readRecord(
  extPage: import('@playwright/test').Page,
  key: string,
): Promise<{ status?: number; rating?: number; comment?: string } | null> {
  const res = await sendRuntimeMessage(extPage, 'DB_GET', {
    storeName: DOUBAN_STORE,
    key,
  });
  return (res.record ?? null) as { status?: number; rating?: number; comment?: string } | null;
}

test('想看 tab：不提供评分行，保存后 status=1 且 rating=0', async ({ extContext, extPage }) => {
  const { page, key } = await openDetail(extContext);

  await page.locator(MARK_BTN).click();
  // 组件库消费：对话框按钮由 @umm/web-ui UiButton 渲染
  await expect(page.locator(`${MASK} .umm-dialog-save`)).toHaveAttribute('data-ui-button', '');
  await expect(page.locator(PANEL)).toBeVisible();
  const wishLabel = await pickLabel(page, 'wish', { click: true });

  // The rating row is conditional on collect/do; claiming a star here would be a
  // contract change, so its absence is the assertion.
  await expect(page.locator(`${MASK} .umm-dialog-stars`)).toHaveCount(0);
  await page.locator(`${MASK} .umm-dialog-save`).click();

  await expect(page.locator(MARK_BTN)).toContainText(wishLabel, { timeout: 15_000 });
  await expect(page.locator(`${MASK} .umm-mark-score-num`)).toHaveCount(0);
  await expect
    .poll(() => readRecord(extPage, key), { timeout: 15_000 })
    .toMatchObject({
      status: 1,
    });
});

test('状态选择是分段控件：滑块与选中段对齐，切换时移动到目标段', async ({ extContext }) => {
  const { page } = await openDetail(extContext);
  await page.locator(MARK_BTN).click();
  await expect(page.locator(PANEL)).toBeVisible();

  const thumb = page.locator(`${MASK} .umm-dialog-pick-thumb`);
  const active = page.locator(ACTIVE_PICK);
  await expect(thumb).toBeAttached();

  await pickLabel(page, 'wish', { click: true });
  await expect(active).toHaveCount(1);
  expect(
    await active.evaluate((el) => el.getAttribute('data-umm-pick')),
    '点击后选中段必须是 wish',
  ).toBe('wish');
  await expect(thumb).toHaveCSS('opacity', '1');

  /** Poll until the thumb aligns with the active segment (avoids transition/open-animation races). */
  const settled = () =>
    expect
      .poll(
        async () => {
          const [t, a] = await Promise.all([thumb.boundingBox(), active.boundingBox()]);
          return t && a ? Math.round(Math.abs(t.x - a.x) * 10) / 10 : 999;
        },
        { message: '滑块应落到选中段' },
      )
      .toBeLessThanOrEqual(2);
  await settled();

  const first = await Promise.all([thumb.boundingBox(), active.boundingBox()]);
  expect(first[0], '滑块应有可见盒子').not.toBeNull();
  expect(first[1], '选中段应有可见盒子').not.toBeNull();
  expect(Math.abs(first[0]!.width - first[1]!.width), '滑块宽度应与单段一致').toBeLessThanOrEqual(
    2,
  );

  await page.locator(pick('collect')).click();
  await expect(page.locator(pick('collect'))).toHaveClass(/umm-dialog-pick--active/);
  await expect
    .poll(async () => (await thumb.boundingBox())?.x ?? 0, { message: '滑块应向目标段移动' })
    .toBeGreaterThan(first[0]!.x + 4);
  await settled();

  const second = await Promise.all([thumb.boundingBox(), active.boundingBox()]);
  expect(second[0], '切换后滑块仍应有盒子').not.toBeNull();
  expect(second[1], '切换后选中段应有盒子').not.toBeNull();
  expect(
    await active.evaluate((el) => el.getAttribute('data-umm-pick')),
    '切换后选中段应为 collect',
  ).toBe('collect');
  /*
   * 容差 3px 而不是 2px：分段控件的滑块用 `transform: translateX(百分比)` 定位，
   * 段宽是「控件宽 / 段数」的小数（约 93.33px），浏览器按 1/64px 取整后**实测残差可达 2.5px**
   * （2026-12-01 全量跑：2.497px，同一用例单跑 17 passed）。判据仍是「对齐」，只是把
   * 亚像素取整噪声排除；若实现真的跑偏会是几十 px，不会落在 2.5 这个量级。
   */
  expect(Math.abs(second[0]!.x - second[1]!.x), '滑块左缘应与新的选中段对齐').toBeLessThanOrEqual(
    3,
  );
});

/** 解析 computed color（rgb() 或 color(srgb …)）为 0–255 三元组。 */
function parseColor(value: string): number[] | null {
  const srgb = value.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (srgb) return [Number(srgb[1]) * 255, Number(srgb[2]) * 255, Number(srgb[3]) * 255];
  const rgb = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = (channel ?? 0) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

test('暗色下保存按钮与分段控件可读：禁用态不靠降透明度，滑块相对容器可见', async ({
  extContext,
}) => {
  const { page } = await openDetail(extContext);

  // Detail overlay host is #umm-detail-mask (only the game page uses #umm-douban-overlay).
  // Flip dark before opening: the button transitions background-color, so flipping
  // afterwards would read the light-theme start value against already-flipped ink.
  await page.evaluate(() => {
    const host = document.getElementById('umm-detail-mask');
    host?.setAttribute('data-theme', 'dark');
    host?.classList.add('umm-theme--dark');
  });

  await page.locator(MARK_BTN).click();
  await expect(page.locator(PANEL)).toBeVisible();

  const read = async () => {
    const save = await page.locator(`${MASK} .umm-dialog-save`).evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        color: s.color,
        background: s.backgroundColor,
        opacity: s.opacity,
        disabled: (el as HTMLButtonElement).disabled,
      };
    });
    const row = await page.locator(`${MASK} .umm-dialog-pickrow`).evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, borderTopWidth: s.borderTopWidth };
    });
    const thumb = await page.locator(`${MASK} .umm-dialog-pick-thumb`).evaluate((el) => {
      const s = getComputedStyle(el);
      return { background: s.backgroundColor, opacity: s.opacity };
    });
    const ink = parseColor(save.color);
    const bg = parseColor(save.background);
    return {
      disabled: save.disabled,
      saveColor: save.color,
      saveBackground: save.background,
      saveOpacity: save.opacity,
      saveContrast: ink && bg ? contrast(ink, bg) : 0,
      rowBorder: row.borderTopWidth,
      rowBg: row.background,
      thumbBg: thumb.background,
      thumbOpacity: thumb.opacity,
    };
  };

  const idle = await read();
  expect(idle.disabled, '未选状态时保存应禁用').toBe(true);
  expect(idle.saveOpacity, '禁用态不得靠整体降透明度').toBe('1');
  expect(
    idle.saveContrast,
    `禁用态文字与底色对比 ≥4.5（color=${idle.saveColor} bg=${idle.saveBackground}）`,
  ).toBeGreaterThanOrEqual(4.5);
  expect(Number.parseFloat(idle.rowBorder), '分段容器应有可见描边').toBeGreaterThan(0);
  expect(idle.thumbOpacity, '未选状态滑块隐藏').toBe('0');

  await page.locator(pick('wish')).click();
  await expect(page.locator(`${MASK} .umm-dialog-save`)).toBeEnabled();
  await expect(page.locator(`${MASK} .umm-dialog-pick-thumb`)).toHaveCSS('opacity', '1');
  const active = await read();
  expect(active.disabled, '选中后保存应启用').toBe(false);
  expect(active.saveColor, '暗色启用态保存必须是白字（不是深墨）').toBe('rgb(255, 255, 255)');
  expect(active.saveContrast, '启用态文字与底色对比 ≥4.5').toBeGreaterThanOrEqual(4.5);
  expect(active.thumbOpacity, '选中后滑块出现').toBe('1');
  expect(active.thumbBg, '滑块背景必须区别于容器背景').not.toBe(active.rowBg);
});

test('评论：字数计数随输入变化，保存后落库并在重开时回显', async ({ extContext, extPage }) => {
  const { page, key } = await openDetail(extContext);
  const comment = 'E2E 评论 123';

  await page.locator(MARK_BTN).click();
  const collectLabel = await pickLabel(page, 'collect', { click: true });
  const area = page.locator(`${MASK} .umm-dialog-textarea`);
  await expect(page.locator(`${MASK} .umm-dialog-charcount`)).toHaveText('0/350');
  await area.fill(comment);
  await expect(page.locator(`${MASK} .umm-dialog-charcount`)).toHaveText(`${comment.length}/350`);
  await page.locator(`${MASK} .umm-dialog-save`).click();

  await expect
    .poll(() => readRecord(extPage, key), { timeout: 15_000 })
    .toMatchObject({
      status: 2,
      comment,
    });

  await page.locator(MARK_BTN).click();
  await expect(page.locator(`${MASK} .umm-dialog-textarea`)).toHaveValue(comment);
  // Re-opening pre-selects the stored tab: the pick row shows it as active.
  await expect(page.locator(ACTIVE_PICK)).toHaveText(collectLabel);
});

test('标签：Enter 添加进已选列表、✕ 可移除，取消不写库', async ({ extContext, extPage }) => {
  const { page, key } = await openDetail(extContext);

  await page.locator(MARK_BTN).click();
  const input = page.locator(`${MASK} .umm-tag-add .umm-dialog-input`);
  await input.fill('诺兰');
  await input.press('Enter');

  const selected = page.locator(`${MASK} .umm-tag-selected`);
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText('诺兰');
  // 组件库消费：胶囊由 @umm/web-ui UiChip 渲染（保留 .umm-tag-selected 兼容锚点）
  await expect(selected).toHaveAttribute('data-ui-chip', '');
  // The add field commits on Enter and clears itself, so the button is inert again.
  await expect(input).toHaveValue('');
  await expect(page.locator(`${MASK} .umm-tag-add-btn`)).toBeDisabled();

  await page.locator(`${MASK} .umm-tag-remove`).click();
  await expect(selected).toHaveCount(0);

  await page.locator(`${MASK} .umm-dialog-cancel`).click();
  await expect(page.locator(PANEL)).toHaveCount(0);
  expect(await readRecord(extPage, key)).toBeNull();
});

test('保存过的标签在重开时仍是已选态（提交结果回写 interest 状态）', async ({
  extContext,
  extPage,
}) => {
  const { page, key } = await openDetail(extContext);

  await page.locator(MARK_BTN).click();
  const collectLabel = await pickLabel(page, 'collect', { click: true });
  const input = page.locator(`${MASK} .umm-tag-add .umm-dialog-input`);
  await input.fill('重看');
  await page.locator(`${MASK} .umm-tag-add-btn`).click();
  await page.locator(`${MASK} .umm-dialog-save`).click();

  await expect(page.locator(MARK_BTN)).toContainText(collectLabel, { timeout: 15_000 });
  await expect
    .poll(() => readRecord(extPage, key), { timeout: 15_000 })
    .toMatchObject({
      status: 2,
    });

  await page.locator(MARK_BTN).click();
  await expect(page.locator(`${MASK} .umm-tag-selected`)).toContainText('重看');
});

test('三条关闭路径（取消 / 遮罩 / Escape）都不写库，且 Escape 后焦点归还标按钮', async ({
  extContext,
  extPage,
}) => {
  const { page, key } = await openDetail(extContext);

  await page.locator(MARK_BTN).click();
  await page.locator(pick('collect')).click();
  await page.locator(`${MASK} .umm-dialog-cancel`).click();
  await expect(page.locator(PANEL)).toHaveCount(0);

  await page.locator(MARK_BTN).click();
  await page.locator(`${MASK} .umm-dialog-overlay`).click({ position: { x: 4, y: 4 } });
  await expect(page.locator(PANEL)).toHaveCount(0);

  await page.locator(MARK_BTN).click();
  await expect(page.locator(PANEL)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator(PANEL)).toHaveCount(0);

  // Focus return is the a11y half of the Escape contract.
  const focused = await page.evaluate(() => {
    const host = document.querySelector('#umm-detail-mask');
    const shadow = host?.shadowRoot ?? null;
    const active = (shadow ? shadow.activeElement : document.activeElement) as HTMLElement | null;
    return active?.className ?? 'none';
  });
  expect(focused).toContain('umm-mark-btn');

  expect(await readRecord(extPage, key)).toBeNull();
});

test('已看 + 4 星：保存后条上显示 8/10，重开时星数与 tab 均回显', async ({
  extContext,
  extPage,
}) => {
  const { page, key } = await openDetail(extContext);

  await page.locator(MARK_BTN).click();
  const collectLabel = await pickLabel(page, 'collect', { click: true });
  const stars = page.locator(`${MASK} .umm-dialog-stars .umm-star`);
  await expect(stars).toHaveCount(5);
  await stars.nth(3).click();
  await expect(page.locator(`${MASK} .umm-star--filled`)).toHaveCount(4);
  await page.locator(`${MASK} .umm-dialog-save`).click();

  await expect(page.locator(`${MASK} .umm-mark-score-num`)).toHaveText('8', { timeout: 15_000 });
  await expect
    .poll(() => readRecord(extPage, key), { timeout: 15_000 })
    .toMatchObject({
      status: 2,
      rating: 8,
    });

  await page.locator(MARK_BTN).click();
  await expect(page.locator(`${MASK} .umm-star--filled`)).toHaveCount(4);
  await expect(page.locator(ACTIVE_PICK)).toHaveText(collectLabel);
});
