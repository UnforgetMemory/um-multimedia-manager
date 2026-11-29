/**
 * Web e2e 共享 harness（server/web 进程编排 + fetch-safe 端口 + 种子）。
 *
 * 单一事实来源：`web-records.spec.ts`（记录镜像线）与 `web-movies.spec.ts`
 * （电影模块线，ADR-032）共用。纪律：只绑 127.0.0.1 + 临时端口 + 临时库；
 * teardown 杀进程树（Windows taskkill /T）并清临时库。
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fetchSafeFreePort } from './fetch-safe-port';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REPO = path.resolve(WEB_DIR, '..', '..');
const SERVER_DIR = path.join(REPO, 'apps', 'server');
const TSX_CLI = path.join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs');
export const VITE_CLI = path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js');
export { WEB_DIR };

/**
 * 断言前端构建产物存在。
 *
 * web e2e **不自带前端**：`boot()` 只起 server，页面由 server 同源托管 `apps/web/dist`。
 * dist 缺失时页面会 404（表现成一堆「元素找不到」的迷惑失败），而不是提示「你忘了构建」。
 * 更隐蔽的是 dist **过期**——源码改了没重建，测试跑的是旧 bundle，改动完全不生效
 * （X143 实测踩到：破坏源码做 bite check 却没重建，差点得出错误结论）。
 * 过期检测交给根 `web:e2e`（它现在先 build 再跑）；这里只挡住「根本没有产物」。
 */
export function assertWebDistReady(): void {
  const index = path.join(WEB_DIR, 'dist', 'index.html');
  if (fs.existsSync(index)) return;
  throw new Error(
    `缺少前端构建产物：${index}。\n` +
      'web e2e 不自带前端（页面由 server 托管 apps/web/dist）。\n' +
      '请用根命令 `npm run web:e2e`（会先构建），或先手动 `npm run web:build`。',
  );
}

export function freePort(): Promise<number> {
  // 端口最终会被 fetch（node waitHttp / 浏览器 page）——必须避开 fetch 坏端口清单
  // （本机动态端口范围被设为 1024–15000；见 fetch-safe-port.ts 头注）。
  return fetchSafeFreePort();
}

export function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGTERM');
  }
}

export async function waitHttp(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      /* retry */
    }
    if (Date.now() > deadline) throw new Error(`timeout waiting ${url}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function startServer(serverPort: number, dbPath: string): ChildProcess {
  return spawn(process.execPath, [TSX_CLI, path.join('src', 'main.ts')], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      UMM_SERVER_HOST: '127.0.0.1',
      UMM_SERVER_PORT: String(serverPort),
      UMM_SERVER_DB: dbPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * 清临时 sqlite（含 WAL/SHM 边车文件）。
 *
 * Windows 上 `taskkill /T` 返回后，SQLite 句柄可能仍被释放中的进程短暂占用，
 * 直接 unlink 会偶发 `EPERM/EBUSY`（实测在「语言切换」用例的 teardown 偶发一次）。
 * `fs.rmSync` 的 `maxRetries` 只对 EBUSY/EPERM/ENOTEMPTY 生效，正好覆盖这个场景。
 */
export function cleanupDb(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true, maxRetries: 8, retryDelay: 60 });
  }
}
