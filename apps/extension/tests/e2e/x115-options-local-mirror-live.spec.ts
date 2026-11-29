/**
 * X115 — 本地镜像「真 server」端到端（P5-3 的最终形态验证，**全环**）。
 *
 * 起**真 apps/server**（tsx + 临时 SQLite + 临时端口），选项页真点击触发同步，
 * 证据取自 **server 自己的只读 API**（跨进程落库）→ 再在浏览器里打开该 server
 * **同源直出的 Web UI**（静态托管 dist），断言刚推的记录可见（扩展→server→Web 全环）。
 * 本用例同时是「静态 host_permissions `http://127.0.0.1/*`（match pattern 不含端口
 * ⇒ 覆盖任意端口）」这一前提的实证——权限覆盖不到时，SW 的 fetch 会失败、断言必红。
 * 前置：web 构建产物需存在（battery 顺序保证；单独跑先 `npm run web:build`）。
 *
 * 纪律：只绑 127.0.0.1 + 临时端口 + 临时库；teardown 杀进程树（Windows taskkill /T）
 * 并清临时库；harness 逃逸守卫用 `route.continue()` 直通镜像 host（真请求放行、不判逃逸）。
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { fetchSafeFreePort } from '../helpers/fetch-safe-port';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import {
  expect,
  test,
  sendRuntimeMessage,
  makeStoreRecord,
  DOUBAN_STORE,
} from './fixtures/extension-harness';

const alt = (...parts: string[]): RegExp =>
  new RegExp(parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));

const MIRROR_LABEL = alt('Local Mirror', '本地镜像', '本機鏡像');
const SYNC_NOW = alt('Sync now', '立即同步');
const SAVE_CONFIG = alt('Save Config', '保存配置', '儲存設定');
const LAST_RESULT = alt('Last sync result', '最近一次同步结果', '最近一次同步結果');

const SERVER_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'server',
);

function getFreePort(): Promise<number> {
  // 端口最终会被 fetch（node 侧 waitForHealth + 扩展 SW）——必须避开 fetch 坏端口
  // 清单（本机动态端口范围被设为 1024–15000，命中概率不可忽略；见 helpers 头注）。
  return fetchSafeFreePort();
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGTERM');
  }
}

async function waitForHealth(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error(`server /health 未在 ${timeoutMs}ms 内就绪`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

interface RecordsBody {
  entries: Array<{ key: string; record: { url?: string; status?: number; rating?: number } }>;
}

async function fetchRecords(port: number, store: string): Promise<RecordsBody> {
  const r = await fetch(`http://127.0.0.1:${port}/api/records?store=${store}`);
  return (await r.json()) as RecordsBody;
}

async function openMirrorTab(page: Page, extensionId: string): Promise<void> {
  await page.goto(`chrome-extension://${extensionId}/options.html#/sync`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByText(alt('WebDAV')).first()).toBeVisible({ timeout: 30_000 });
  await page.getByText(MIRROR_LABEL).first().click();
  await expect(page.getByText(SYNC_NOW).first()).toBeVisible({ timeout: 15_000 });
}

test.describe('本地镜像：真 server 跨进程端到端（P5-3）', () => {
  test('选项页同步 → 记录落进真 server 的 SQLite → 同源 Web UI 可见（全环）', async ({
    extPage,
    extensionId,
    extContext,
  }) => {
    const port = await getFreePort();
    const dbPath = path.join(os.tmpdir(), `umm-e2e-mirror-${Date.now()}.sqlite`);
    // harness 逃逸守卫：镜像 host 直通真请求（不装桩会按逃逸判红）
    await extContext.route(`http://127.0.0.1:${port}/**`, (route) => route.continue());

    let stderr = '';
    // 直接 node + tsx CLI（不经 npx/shell —— 免 DEP0190 且参数不被 shell 拼接）
    const tsxCli = path.resolve(SERVER_DIR, '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const child = spawn(process.execPath, [tsxCli, path.join('src', 'main.ts')], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        UMM_SERVER_HOST: '127.0.0.1',
        UMM_SERVER_PORT: String(port),
        UMM_SERVER_DB: dbPath,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    try {
      await waitForHealth(port, 30_000);

      // 播种一条豆瓣记录（经 DB_PUT 真写库），同步后必须出现在真 server 里
      const put = await sendRuntimeMessage(extPage, 'DB_PUT', {
        storeName: DOUBAN_STORE,
        key: 'movie::1292052',
        record: makeStoreRecord('https://movie.douban.com/subject/1292052/', 2, 9),
      });
      expect(put.success, `DB_PUT 播种失败：${put.error ?? ''}`).toBe(true);

      await openMirrorTab(extPage, extensionId);
      const urlInput = extPage.locator('input[type="text"], input:not([type])').first();
      await urlInput.fill(`http://127.0.0.1:${port}`);
      await extPage.getByRole('button', { name: SAVE_CONFIG }).first().click();
      await extPage.getByRole('button', { name: SYNC_NOW }).first().click();
      await expect(extPage.getByText(LAST_RESULT).first()).toBeVisible({ timeout: 60_000 });

      // 跨进程证据：server 自己的只读 API 必须读到刚推上去的记录（含字段保真）
      // （查询面以「平台×类型」表寻址：movie:: → douban_movie）
      await expect
        .poll(async () => (await fetchRecords(port, 'douban_movie')).entries.map((e) => e.key), {
          message: '镜像未把记录推进真 server',
          timeout: 15_000,
        })
        .toContain('movie::1292052');
      const record = (await fetchRecords(port, 'douban_movie')).entries.find(
        (e) => e.key === 'movie::1292052',
      )?.record;
      expect(record?.url).toBe('https://movie.douban.com/subject/1292052/');
      expect(record?.status).toBe(2);
      expect(record?.rating).toBe(9);

      // 全环收口：同一 server 同源直出 Web UI（静态托管），浏览器里必须看到刚推上去的记录
      expect(
        fs.existsSync(path.resolve(SERVER_DIR, '..', 'web', 'dist', 'index.html')),
        '需要先 npm run web:build（battery 顺序保证；单独跑本条请先构建）',
      ).toBe(true);
      // schema 版本从 server 读：硬编码 vN 会随迁移轴过期（当前 v4；本测试长期未被 CI 覆盖）
      const health = (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as {
        schemaVersion?: number;
      };
      expect(health.schemaVersion, '健康检查给出 schema 版本').toBeGreaterThanOrEqual(2);
      const webPage = await extContext.newPage();
      try {
        await webPage.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
        await expect(webPage.getByText(new RegExp(`schema v${health.schemaVersion}`))).toBeVisible({
          timeout: 15_000,
        });
        // Web UI 默认视图是「我的电影」（ADR-032）；记录镜像在第二个 tab
        await webPage.locator('button[data-view="records"]').click();
        await expect(webPage.getByText('douban_movie').first()).toBeVisible();
        await expect(webPage.getByText('movie::1292052')).toBeVisible();
      } finally {
        await webPage.close();
      }
    } finally {
      killTree(child);
      for (const suffix of ['', '-wal', '-shm']) {
        fs.rmSync(`${dbPath}${suffix}`, { force: true });
      }
      if (stderr) console.warn('[x115] server stderr:', stderr.slice(0, 2000));
    }
  });
});
