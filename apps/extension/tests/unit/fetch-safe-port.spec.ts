import { test, expect } from '@playwright/test';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import {
  FETCH_BLOCKED_PORTS,
  fetchSafeFreePort,
  listenFetchSafe,
} from '../helpers/fetch-safe-port';

/**
 * fetch-safe 端口助手自检（2026-10-10，run73 单测 bad-port 红的根因修复件）。
 * 强断言：**真 listen + 真 fetch**——单纯「端口不在清单」是弱证据；能 fetch 通
 * 才是这件事要的语义。另备种子断言防清单被误清空（6000 为经典成员）。
 */

test('坏端口清单种子：经典成员在册（防清空退化）', () => {
  expect(FETCH_BLOCKED_PORTS.has(6000)).toBe(true);
  expect(FETCH_BLOCKED_PORTS.has(6697)).toBe(true);
  expect(FETCH_BLOCKED_PORTS.has(10080)).toBe(true);
});

test('listenFetchSafe：真 server 落在 fetch 可用的端口上（端到端可达）', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200).end('ok');
  });
  const port = await listenFetchSafe(server);
  try {
    expect(FETCH_BLOCKED_PORTS.has(port), `分配到了坏端口 ${String(port)}`).toBe(false);
    const res = await fetch(`http://127.0.0.1:${String(port)}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

test('fetchSafeFreePort：多次分配均不在坏端口清单', async () => {
  for (let i = 0; i < 5; i++) {
    const port = await fetchSafeFreePort();
    expect(FETCH_BLOCKED_PORTS.has(port), `第 ${String(i)} 次分配到坏端口 ${String(port)}`).toBe(
      false,
    );
    expect(port).toBeGreaterThan(1023);
  }
});

/** 注入判定：前 `n` 次分配都报「命中」，之后放行——强制走重试路径。 */
function blockFirst(n: number, drawn: number[]): { has(port: number): boolean } {
  return {
    has(port: number): boolean {
      drawn.push(port);
      return drawn.length <= n;
    },
  };
}

test('listenFetchSafe 重试路径：前两次命中 → 关旧监听后第三次成交且真可达', async () => {
  const drawn: number[] = [];
  const server = http.createServer((_req, res) => {
    res.writeHead(200).end('ok');
  });
  const port = await listenFetchSafe(server, '127.0.0.1', blockFirst(2, drawn));
  try {
    // 恰三次分配：两次被关、第三次放行。「先关再听」若坏，第二次 listen 会以
    // ERR_SERVER_ALREADY_LISTEN 拒绝——用例当场红；成功穿过即无泄漏的见证。
    expect(drawn).toHaveLength(3);
    expect(port).toBe(drawn[2]);
    expect((server.address() as AddressInfo).port).toBe(port);
    const res = await fetch(`http://127.0.0.1:${String(port)}/`);
    expect(res.status).toBe(200);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

test('listenFetchSafe 上界：判定恒真时恰 20 次分配后拒绝，且不残留监听', async () => {
  let draws = 0;
  const alwaysBlocked = {
    has(): boolean {
      draws++;
      return true;
    },
  };
  const server = net.createServer();
  await expect(listenFetchSafe(server, '127.0.0.1', alwaysBlocked)).rejects.toThrow(
    'no fetch-safe port after 20 attempts',
  );
  expect(draws).toBe(20);
  // 20 次命中全部被关掉后才抛——此刻该 server 必不在监听。
  expect(server.address()).toBeNull();
});

test('fetchSafeFreePort 重试路径：前两次命中 → 每次先关临时监听，第三次成交', async () => {
  const drawn: number[] = [];
  const port = await fetchSafeFreePort('127.0.0.1', blockFirst(2, drawn));
  expect(drawn).toHaveLength(3);
  expect(port).toBe(drawn[2]);
});
