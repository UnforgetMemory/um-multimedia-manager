/**
 * X114 — 本地镜像（P5-3 手动通道）的选项页交互，真实点击驱动。
 *
 * 前提纪律（与 X95 同源）：
 *  - **绝不指向真实 8787**——地址一律填不可达端口（127.0.0.1:9），保证
 *    任何路径都不会触碰用户真实镜像（sync 语义 = 权威全集，空库同步会清远端）。
 *  - 落盘证据走**另一条路径**复核（chrome.storage.local 直读），不采信 toast。
 *  - 同步结果断言「逐库失败如实呈现」（端口不可达/无权限都走同一 per-store 失败路径）。
 */

import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/extension-harness';

const alt = (...parts: string[]): RegExp =>
  new RegExp(parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));

const MIRROR_LABEL = alt('Local Mirror', '本地镜像', '本機鏡像');
const SYNC_NOW = alt('Sync now', '立即同步');
const SAVE_CONFIG = alt('Save Config', '保存配置', '儲存設定');
const LAST_RESULT = alt('Last sync result', '最近一次同步结果', '最近一次同步結果');

const optionsUrl = (extensionId: string, tab: string): string =>
  `chrome-extension://${extensionId}/options.html#/${tab}`;

function storedLocalServerUrl(page: Page): Promise<string | undefined> {
  return page.evaluate(async () => {
    const got = await chrome.storage.local.get('localServerUrl');
    return got['localServerUrl'] as string | undefined;
  });
}

test.describe('options 页：本地镜像手动通道（P5-3）', () => {
  test('子页可达 → URL 落盘（直读复核）→ 立即同步如实展示逐库失败', async ({
    extPage,
    extensionId,
    extContext,
  }) => {
    // 模拟「服务不可达」：为镜像 host 装 route（未装 route 的 http(s) 会命中
    // harness 的逃逸守卫并把用例判红——SW 侧请求必须走 extContext.route）。
    await extContext.route('http://127.0.0.1:9/**', (route) => route.abort('connectionrefused'));

    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'domcontentloaded' });
    await expect(extPage.getByText(alt('WebDAV')).first()).toBeVisible({ timeout: 30_000 });

    // 切到本地镜像子页（子标签文案 = mirror.title）
    await extPage.getByText(MIRROR_LABEL).first().click();
    await expect(extPage.getByText(SYNC_NOW).first()).toBeVisible({ timeout: 15_000 });

    // 填不可达地址并保存；落盘以 chrome.storage 直读为证（不是 toast）
    const urlInput = extPage.locator('input[type="text"], input:not([type])').first();
    await urlInput.fill('http://127.0.0.1:9');
    await extPage.getByRole('button', { name: SAVE_CONFIG }).first().click();
    await expect
      .poll(() => storedLocalServerUrl(extPage), {
        message: '保存后 localServerUrl 没有落进 chrome.storage',
        timeout: 10_000,
      })
      .toBe('http://127.0.0.1:9');

    // 立即同步：7 个 store 全部推不出去 ⇒ 结果卡出现且逐库失败列表非空
    await extPage.getByRole('button', { name: SYNC_NOW }).first().click();
    await expect(extPage.getByText(LAST_RESULT).first()).toBeVisible({ timeout: 60_000 });
    await expect(extPage.getByText('douban_records').first()).toBeVisible({ timeout: 10_000 });
  });

  test('地址格式守卫：非 http(s) 输入被拒且不落盘', async ({ extPage, extensionId }) => {
    await extPage.goto(optionsUrl(extensionId, 'sync'), { waitUntil: 'domcontentloaded' });
    await expect(extPage.getByText(alt('WebDAV')).first()).toBeVisible({ timeout: 30_000 });
    await extPage.getByText(MIRROR_LABEL).first().click();
    await expect(extPage.getByText(SYNC_NOW).first()).toBeVisible({ timeout: 15_000 });

    const urlInput = extPage.locator('input[type="text"], input:not([type])').first();
    await urlInput.fill('ftp://127.0.0.1:9');
    await extPage.getByRole('button', { name: SAVE_CONFIG }).first().click();
    // 拒绝路径：报错 toast（文案 = mirror.urlInvalid），存储保持前值（不落盘非法值）
    await expect
      .poll(
        () =>
          extPage.evaluate(async () =>
            String((await chrome.storage.local.get('localServerUrl')).localServerUrl ?? ''),
          ),
        { message: '非法地址不应落盘', timeout: 5_000 },
      )
      .not.toBe('ftp://127.0.0.1:9');
  });
});
