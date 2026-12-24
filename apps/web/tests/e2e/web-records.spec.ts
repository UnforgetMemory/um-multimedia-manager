/**
 * Web 端到端（无扩展依赖）。两条链路都做同一套浏览流断言：
 *  1) dev 形态：vite preview 服务 dist + 同源代理打 server；
 *  2) **生产形态**：server 直出 dist（UMM_SERVER_WEB_DIR 默认解析到 apps/web/dist）。
 *
 * 纪律：只绑 127.0.0.1 + 临时端口 + 临时库；teardown 杀进程树（Windows taskkill /T）
 * 并清临时库；服务端断言一律走 server 自己的 API（跨进程落库），不采信 UI 文案。
 * 2026-10-16 起：默认视图为「我的媒体库」（ADR-032 demo 中心），本 spec 全程先切
 * 「记录镜像」nav（data-view="records"）再断言。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { WEB_DIR, VITE_CLI, cleanupDb, freePort, killTree, startServer, waitHttp } from './harness';
import { choosePickerOption, setLocale, setTheme, closeMediaFilters } from './ui-probe-helpers';
import { spawn } from 'node:child_process';

/** 切到记录镜像视图（默认视图为电影；nav 用 data-view 稳定选择器）。 */
async function openRecordsView(page: Page): Promise<void> {
  await page.locator('button[data-view="records"]').click();
  await expect(page.getByText('douban_movie').first()).toBeVisible({ timeout: 15_000 });
}

/**
 * UiSelect 是自绘 combobox（原生弹层不可主题化）：点触发器展开 → 点选项。
 * 末尾断言弹层已关闭，避免下一条断言拿到残留面板。
 */
async function chooseSelect(page: Page, scope: string, optionLabel: string): Promise<void> {
  await page.locator(`${scope} [role="combobox"]`).click();
  await page.getByRole('option', { name: optionLabel, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function seedRecords(serverPort: number): Promise<void> {
  const seeded = await fetch(`http://127.0.0.1:${serverPort}/api/ingest/records`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      store: 'douban_records',
      entries: [
        {
          key: 'movie::1292052',
          record: {
            url: 'https://movie.douban.com/subject/1292052/',
            status: 2,
            rating: 9,
            comment: '',
            updatedAt: '2026-10-09T00:00:00.000Z',
            linkedIds: { imdb: 'movie::tt0111161' },
          },
        },
        {
          key: 'movie::1291546',
          record: {
            url: 'https://movie.douban.com/subject/1291546/',
            status: 1,
            rating: 0,
            updatedAt: '2026-10-08T00:00:00.000Z',
            linkedIds: {},
          },
        },
      ],
    }),
  });
  expect(seeded.status).toBe(200);
}

/** 同一套浏览流：壳/导航/表体 → 状态过滤 → 搜索 → 详情开合（断言全在此）。 */
async function runBrowseAssertions(page: Page, baseUrl: string): Promise<void> {
  // ADR-112: after first paint the app idle-prefetches the records chunk, so the
  // first tab switch should not be the request that discovers it.
  const prefetched = page.waitForResponse(
    (response) => /\/RecordsView-[^/]+\.js$/.test(new URL(response.url()).pathname),
    { timeout: 20_000 },
  );
  await page.goto(baseUrl, { waitUntil: 'networkidle' });

  await expect(page.getByText(/schema v16/)).toBeVisible({ timeout: 15_000 });
  expect((await prefetched).ok(), '记录 chunk 在切 tab 前已空闲预取').toBe(true);
  await openRecordsView(page);
  await expect(page.getByText('movie::1292052')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(2);

  // 状态过滤：看过 → 1 行；复位 → 2 行（注意选择器需限定 .filters——页面另有语言下拉）
  await chooseSelect(page, '.filters', '看过');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await chooseSelect(page, '.filters', '全部');
  await expect(page.locator('tbody tr')).toHaveCount(2);

  // 搜索：1292052 → 1 行；用「清空」按钮（UiInput clearable）复位 → 2 行
  const search = page.locator('input[type="search"]');
  const clearButton = page.locator('.filters').getByRole('button', { name: '清除' });
  await expect(clearButton, '空搜索时无清空按钮').toHaveCount(0);
  await search.fill('1292052');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(clearButton, '有值时出现清空按钮').toBeVisible();
  await clearButton.click();
  await expect(search, '清空后输入框为空').toHaveValue('');
  await expect(page.locator('tbody tr'), '清空后恢复全量').toHaveCount(2);
  await expect(clearButton, '清空后按钮消失').toHaveCount(0);

  // 详情：点含 imdb 关联的那行 → 面板（内部 id / 关联逐项）→ 关闭消失
  await page.getByText('movie::1292052').click();
  await expect(page.getByText('内部 id')).toBeVisible();
  await expect(page.getByText(/imdb → movie::tt0111161/)).toBeVisible();
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(page.getByText('内部 id')).toBeHidden();
}

test('dev 形态：vite preview + 同源代理 → 浏览流', async ({ page }) => {
  const serverPort = await freePort();
  const webPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-${Date.now()}.sqlite`);

  const server = startServer(serverPort, dbPath);
  const web = spawn(
    process.execPath,
    [VITE_CLI, 'preview', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
    {
      cwd: WEB_DIR,
      env: { ...process.env, UMM_SERVER_ORIGIN: `http://127.0.0.1:${serverPort}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await seedRecords(serverPort);
    await waitHttp(`http://127.0.0.1:${webPort}/`, 30_000);
    await runBrowseAssertions(page, `http://127.0.0.1:${webPort}/`);
  } finally {
    killTree(web);
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('语言切换：切 English 文案变化且刷新后保持（localStorage 持久）', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-i18n-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await seedRecords(serverPort);
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'networkidle' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    await openRecordsView(page);

    await setLocale(page, 'en');
    await expect(page.getByText('UMM Local Library')).toBeVisible();
    // 徽章与表头随语言切换（Watched 只在 en 出现）
    await expect(page.locator('tbody').getByText('Watched', { exact: true }).first()).toBeVisible();
    await expect(page.locator('thead').getByText('Rating', { exact: true })).toBeVisible();
    // 读屏用哪种语音由 <html lang> 决定：切英文后必须同步，否则英文界面会被中文语音朗读
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // 该用例此刻在「记录镜像」视图：标题 = 视图名 · 应用名
    await expect(page).toHaveTitle(/Records Mirror · UMM Local Library/);

    // 刷新后仍为英文（偏好落 localStorage）
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('UMM Local Library')).toBeVisible();
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('生产形态：server 同源直出 dist → 同一浏览流', async ({ page }) => {
  const distIndex = path.join(WEB_DIR, 'dist', 'index.html');
  expect(fs.existsSync(distIndex), '需要先 npm run web:build（battery/CI 已按序保证）').toBe(true);

  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-served-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await seedRecords(serverPort);
    await runBrowseAssertions(page, `http://127.0.0.1:${serverPort}/`);
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('导出：整库 JSON（下载内容现场解析核对）', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-export-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await seedRecords(serverPort);
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'networkidle' });
    await expect(page.getByText(/schema v16/)).toBeVisible({ timeout: 15_000 });
    await openRecordsView(page);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出本库' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^umm-douban_movie-\d{4}-\d{2}-\d{2}\.json$/);

    const stream = await download.createReadStream();
    expect(stream).not.toBeNull();
    const chunks: Buffer[] = [];
    for await (const chunk of stream as NodeJS.ReadableStream) {
      chunks.push(chunk as Buffer);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      store: string;
      count: number;
      entries: Array<{ key: string }>;
    };
    expect(payload.store).toBe('douban_movie');
    expect(payload.count).toBe(2);
    expect(payload.entries.map((e) => e.key).sort()).toEqual(['movie::1291546', 'movie::1292052']);
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('主题切换：深色落根 dataset、刷新保持、auto 跟随系统（emulateMedia）', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-theme-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);
  const themeAttr = () => page.evaluate(() => document.documentElement.dataset.theme);

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    // 初始 auto + 系统 light ⇒ light
    expect(await themeAttr()).toBe('light');

    // 手动切深色
    await setTheme(page, 'dark');
    await expect.poll(themeAttr).toBe('dark');

    // 刷新后保持（localStorage 偏好）
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible();
    expect(await themeAttr()).toBe('dark');

    // 切回跟随系统 ⇒ 立即按当前系统 light；伪造系统转 dark ⇒ 自动跟随
    await choosePickerOption(page, 'theme', 0);
    await expect.poll(themeAttr).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(themeAttr).toBe('dark');
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('失败路径：server 不可达 → 离线徽章与错误横幅如实上报，且不谎报「镜像为空」', async ({
  page,
}) => {
  const deadPort = await freePort(); // 只取空闲端口号，不启服务
  const webPort = await freePort();

  const web = spawn(
    process.execPath,
    [VITE_CLI, 'preview', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
    {
      cwd: WEB_DIR,
      env: { ...process.env, UMM_SERVER_ORIGIN: `http://127.0.0.1:${deadPort}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  try {
    await waitHttp(`http://127.0.0.1:${webPort}/`, 30_000);
    await page.goto(`http://127.0.0.1:${webPort}/`, { waitUntil: 'domcontentloaded' });

    // 壳照常渲染，失败如实上报（横幅非空 + 离线徽章）——先切到记录镜像视图
    // （错误横幅在记录视图内；电影视图有自己的错误呈现）。
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.topbar-health')).toHaveText('server 离线', { timeout: 15_000 });
    await page.locator('button[data-view="records"]').click();
    const banner = page.locator('[role="alert"]').first();
    await expect(banner).toBeVisible({ timeout: 15_000 });
    const bannerText = ((await banner.textContent()) ?? '').trim();
    expect(bannerText.length, '错误横幅非空').toBeGreaterThan(0);
    // 网络层异常必须在展示前本地化：不能把英文 TypeError('Failed to fetch') 原样抛给用户
    expect(bannerText, '横幅文案已本地化').toMatch(/[\u4e00-\u9fa5]/);
    expect(bannerText, '不泄漏原始英文异常').not.toMatch(
      /Failed to fetch|networkerror|load failed/i,
    );

    // 取数失败 ⇒ 不得显示「镜像为空」空态（那是『确知为空』才成立的文案）
    await expect(page.locator('nav.stores')).not.toContainText('镜像为空');
  } finally {
    killTree(web);
  }
});

test('已连接但空库：空态提示如实显示（与失败路径成对，防门控退化）', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-empty-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);

  try {
    await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
    await page.goto(`http://127.0.0.1:${serverPort}/`, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('.topbar-health')).toBeVisible({ timeout: 15_000 });
    await page.locator('button[data-view="records"]').click();
    await expect(page.locator('nav.stores')).toContainText('镜像为空', { timeout: 15_000 });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('视图偏好持久化：记录视图刷新后仍停留，脏值回落电影视图', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-view-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);
  const base = `http://127.0.0.1:${serverPort}/`;
  const viewOf = (name: 'movies' | 'records') =>
    page.locator(`button[data-view="${name}"]`).getAttribute('aria-current');

  try {
    await waitHttp(`${base}health`, 30_000);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    // 空库也能判断视图：nav 的 aria-current 是单一事实源
    expect(await viewOf('movies'), '默认电影视图').toBe('page');

    // 切记录视图 → 刷新仍停留
    await page.locator('button[data-view="records"]').click();
    expect(await viewOf('records')).toBe('page');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    expect(await viewOf('records'), '刷新后仍在记录视图').toBe('page');
    await expect(page).toHaveTitle(/记录镜像/);
    // 与电影视图同层级：记录镜像也有可见视图标题（此前只有 sr-only）
    await expect(page.locator('.records .records-title'), '记录视图有可见标题').toHaveText(
      '记录镜像',
    );
    await expect(page.locator('.records .records-lead')).not.toBeEmpty();

    // 切回电影视图 → 刷新仍停留
    await page.locator('button[data-view="movies"]').click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    expect(await viewOf('movies'), '刷新后仍在电影视图').toBe('page');

    // 脏值（开发用 gallery / 未知值）→ 回落电影视图，不失联
    await page.evaluate(() => localStorage.setItem('umm:web-view', 'gallery'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    expect(await viewOf('movies'), 'gallery 不被记忆').toBe('page');
    await page.evaluate(() => localStorage.setItem('umm:web-view', 'not-a-view'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });
    expect(await viewOf('movies'), '未知值回落电影视图').toBe('page');
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});

test('键盘 /：记录视图聚焦搜索框；键入中让位；电影视图不受影响', async ({ page }) => {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-e2e-slash-${Date.now()}.sqlite`);
  const server = startServer(serverPort, dbPath);
  const base = `http://127.0.0.1:${serverPort}/`;
  try {
    await waitHttp(`${base}health`, 30_000);
    await seedRecords(serverPort);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('UMM 本地库')).toBeVisible({ timeout: 15_000 });

    await page.locator('button[data-view="records"]').click();
    const search = page.locator('.filters input[type="search"]');
    await expect(search).toBeVisible({ timeout: 15_000 });
    await expect(search, '声明 / 快捷键').toHaveAttribute('aria-keyshortcuts', '/');
    await page.keyboard.press('/');
    await expect(search, '空白处按 / 聚焦记录搜索').toBeFocused();

    // 输入中按 / 应作为字符键入，不抢焦点
    await search.fill('abc');
    await page.keyboard.press('/');
    await expect(search, '输入中 / 作为字符').toHaveValue('abc/');

    // 电影视图：/ 归电影搜索（记录视图 handler 不越权）
    await page.locator('button[data-view="movies"]').click();
    await page.waitForTimeout(300);
    await page.keyboard.press('/');
    await expect(
      page.locator('.mv-filter-dialog input[type="search"]'),
      '电影视图 / 打开搜索/筛选 Modal 并聚焦搜索',
    ).toBeFocused();
    await closeMediaFilters(page);
  } finally {
    killTree(server);
    cleanupDb(dbPath);
  }
});
