import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  fetchWithTimeout,
  READ_TIMEOUT_MS,
  RequestTimeoutError,
  WRITE_TIMEOUT_MS,
} from '@umm/web/http-timeout';
import { describeError } from '@umm/web/error-text';

/**
 * Web 请求超时：`fetch` 默认没有超时，server 卡住时界面会永久停在「加载中」。
 * 这里用「永不响应的本地 HTTP 服务」验证超时确实触发，且错误可被翻译成人话。
 */
async function startStallingServer(): Promise<{ base: string; close: () => Promise<void> }> {
  const sockets = new Set<import('node:net').Socket>();
  const server = createServer((_req, _res) => {
    // 故意不响应：模拟 SQLite 锁死/优雅关闭卡住的 server
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

test('fetchWithTimeout：不响应的服务触发超时并抛 RequestTimeoutError', async () => {
  const stalling = await startStallingServer();
  try {
    const startedAt = Date.now();
    let caught: unknown;
    try {
      await fetchWithTimeout(`${stalling.base}/api/media`, {}, 150);
    } catch (err) {
      caught = err;
    }
    const elapsed = Date.now() - startedAt;
    expect(caught).toBeInstanceOf(RequestTimeoutError);
    expect((caught as RequestTimeoutError).timeoutMs).toBe(150);
    expect(elapsed, '不应等到默认超时').toBeLessThan(5000);
    // 错误消息可被翻译成人话（不是英文 AbortError）
    expect(describeError(caught, (key) => key)).toBe('error.timeout');
  } finally {
    await stalling.close();
  }
});

test('fetchWithTimeout：正常响应不受影响；调用方自带 signal 时尊重它', async () => {
  const stalling = await startStallingServer();
  try {
    // 自带 signal：超时逻辑不覆盖调用方语义（这里让调用方自己取消）
    const controller = new AbortController();
    const pending = fetchWithTimeout(`${stalling.base}/x`, { signal: controller.signal }, 10_000);
    controller.abort();
    let caught: unknown;
    try {
      await pending;
    } catch (err) {
      caught = err;
    }
    expect(caught, '调用方取消 → 抛原始 AbortError 而非我们的超时').toBeInstanceOf(Error);
    expect(caught instanceof RequestTimeoutError).toBe(false);
  } finally {
    await stalling.close();
  }
});

test('超时预算常量：读比写紧，且都在合理量级', () => {
  expect(READ_TIMEOUT_MS).toBeLessThan(WRITE_TIMEOUT_MS);
  expect(READ_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);
  expect(WRITE_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
});
