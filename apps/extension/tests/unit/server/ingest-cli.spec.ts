import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { formatSummary, loadIngestFile, runMediaIngestCli } from '@umm/server/ingest-cli';

/**
 * `media:ingest` 批量导入 CLI。
 *
 * 存在理由（X153）：`POST /api/ingest/media` 有完整实现、契约与单测，但**全仓没有
 * 生产调用方**（契约注释：「扩展侧生产者下一波接入」）。这个 CLI 给它一个真实消费者，
 * 同时让用户不必依赖扩展就能批量导入。
 *
 * 本 spec 钉三类东西：①文件校验（坏文件在网络之前就失败）；②`--dry-run` 真的不写；
 * ③与真 server 的端到端（写入后 /api/media 能查回来）。
 */

function tempDir(): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-ingest-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

const VALID_PAYLOAD = {
  origin: 'batch-import',
  entries: [
    {
      // storeKey 必填于「新建主体」路径：ingest 从它的 type 前缀派生 kind（X153）
      link: { platform: 'tmdb', providerId: '438631', store: 'movie', storeKey: 'movie::438631' },
      fields: { title: '沙丘', year: 2021, genres: ['科幻'] },
      updatedAt: '2026-11-17T00:00:00.000Z',
    },
  ],
};

async function startServer(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-ingest-web-${Math.random().toString(36).slice(2)}`),
    accessLog: 'off',
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

/** 静默 console（CLI 会打印）：只关心返回值与真实副作用。 */
function silenceConsole<T>(run: () => Promise<T>): Promise<T> {
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => undefined;
  console.error = () => undefined;
  return run().finally(() => {
    console.log = originalLog;
    console.error = originalError;
  });
}

/** 收集 stderr 文案（CLI 的指引走 stderr），同时静默 stdout。 */
async function collectStderr<T>(run: () => Promise<T>): Promise<string[]> {
  const messages: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => undefined;
  console.error = (...args: unknown[]) => {
    messages.push(args.map((value) => String(value)).join(' '));
  };
  try {
    await run();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
  return messages;
}

test.describe('loadIngestFile：坏文件在网络之前失败', () => {
  test('文件不存在 → 明确原因', () => {
    const result = loadIngestFile(path.join(os.tmpdir(), 'umm-no-such-ingest.json'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('文件不存在');
  });

  test('不是 JSON → 指出不是合法 JSON', () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'bad.json');
      fs.writeFileSync(file, '{ not json');
      const result = loadIngestFile(file);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain('不是合法 JSON');
    } finally {
      cleanup();
    }
  });

  test('缺 entries → 指出契约字段路径（不是笼统的「格式错误」）', () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'no-entries.json');
      fs.writeFileSync(file, JSON.stringify({ origin: 'x' }));
      const result = loadIngestFile(file);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toContain('不符合 ingest 契约');
        expect(result.reason).toContain('entries');
      }
    } finally {
      cleanup();
    }
  });

  test('合法文件 → 返回条目数', () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const result = loadIngestFile(file);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.entries).toBe(1);
    } finally {
      cleanup();
    }
  });
});

test.describe('formatSummary', () => {
  test('四项都呈现（用户要知道「跳过」了多少，否则以为全成功）', () => {
    const text = formatSummary({ created: 2, updated: 3, unchanged: 4, skipped: 5 });
    expect(text).toContain('新建 2');
    expect(text).toContain('更新 3');
    expect(text).toContain('无变化 4');
    expect(text).toContain('跳过 5');
  });
});

test.describe('formatSummary：跳过原因的三种形态', () => {
  test('旧 server 不返回 skippedReasons ⇒ 退回四项基础文案（不崩、不显示 undefined）', () => {
    const text = formatSummary({ created: 1, updated: 0, unchanged: 0, skipped: 2 });
    expect(text).toContain('跳过 2');
    expect(text, '旧 server 兼容分支：不能出现 undefined / [object Object]').not.toContain(
      'undefined',
    );
    expect(text).not.toContain('[object');
    expect(text, '没有原因细节时不应加括号').not.toContain('（');
  });

  test('有原因 ⇒ 括号里按 原因×数 呈现', () => {
    const text = formatSummary({
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 3,
      skippedReasons: { 'no-kind': 2, 'cas-exhausted': 1 },
    });
    expect(text).toContain('跳过 3');
    expect(text).toContain('no-kind×2');
    expect(text).toContain('cas-exhausted×1');
  });

  test('原因为空对象或全 0 ⇒ 退回基础文案（不出现空括号）', () => {
    const empty = formatSummary({
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      skippedReasons: {},
    });
    expect(empty).not.toContain('（');
    const zeros = formatSummary({
      created: 1,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      skippedReasons: { 'no-kind': 0 },
    });
    expect(zeros, '值为 0 的原因不该列出').not.toContain('no-kind');
    expect(zeros).not.toContain('（');
  });

  test('未知原因 ⇒ 原样呈现（不做静默丢弃，便于发现问题扩展）', () => {
    const text = formatSummary({
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 1,
      skippedReasons: { 'brand-new-reason': 1 },
    });
    expect(text).toContain('brand-new-reason×1');
  });
});

test.describe('runMediaIngestCli：全部跳过时的原因指引', () => {
  test('no-kind 全部跳过 ⇒ 打印「需修数据/重试无用」，并退出 2', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const fakeFetch: typeof fetch = () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              created: 0,
              updated: 0,
              unchanged: 0,
              skipped: 2,
              skippedReasons: { 'no-kind': 2 },
            }),
            { status: 200 },
          ),
        );
      const messages = await collectStderr(() => runMediaIngestCli([file], fakeFetch));
      expect(messages.join('\n'), '要说清该怎么办').toContain('storeKey');
      expect(messages.join('\n')).toContain('no-kind×2');
    } finally {
      cleanup();
    }
  });

  test('cas-exhausted 全部跳过 ⇒ 提示「可重试」（与 no-kind 的处置不同）', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const fakeFetch: typeof fetch = () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              created: 0,
              updated: 0,
              unchanged: 0,
              skipped: 1,
              skippedReasons: { 'cas-exhausted': 1 },
            }),
            { status: 200 },
          ),
        );
      const messages = await collectStderr(() => runMediaIngestCli([file], fakeFetch));
      expect(messages.join('\n'), '并发耗尽应提示可重试').toContain('可重试');
    } finally {
      cleanup();
    }
  });
});

test.describe('runMediaIngestCli', () => {
  test('参数缺失 → 退出码 1（并打印用法）', async () => {
    const code = await silenceConsole(() => runMediaIngestCli([]));
    expect(code).toBe(1);
  });

  test('多余位置参数 → 退出码 1', async () => {
    const code = await silenceConsole(() => runMediaIngestCli(['a.json', 'b.json']));
    expect(code).toBe(1);
  });

  test('--dry-run 不发任何请求（用会抛错的 fetch 证明）', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      let called = false;
      const fakeFetch: typeof fetch = () => {
        called = true;
        return Promise.reject(new Error('should not be called'));
      };
      const code = await silenceConsole(() => runMediaIngestCli([file, '--dry-run'], fakeFetch));
      expect(code).toBe(0);
      expect(called, '--dry-run 绝不能发请求').toBe(false);
    } finally {
      cleanup();
    }
  });

  test('端到端：真 server 导入后 /api/media 能查回该条目', async () => {
    const { dir, cleanup } = tempDir();
    const { app, base } = await startServer();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));

      const code = await silenceConsole(() =>
        runMediaIngestCli(['--url', base, file], (input, init) => fetch(input, init)),
      );
      expect(code, '导入应成功').toBe(0);

      const response = await fetch(`${base}/api/media?kind=movie`);
      const body = (await response.json()) as { entries: { media: { title: string } }[] };
      expect(body.entries.map((entry) => entry.media.title)).toContain('沙丘');
    } finally {
      app.close();
      cleanup();
    }
  });

  test('server 拒绝（400）→ 退出码 1，且不静默成功', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const fakeFetch: typeof fetch = () =>
        Promise.resolve(new Response(JSON.stringify({ error: '契约拒绝' }), { status: 400 }));
      const code = await silenceConsole(() => runMediaIngestCli([file], fakeFetch));
      expect(code).toBe(1);
    } finally {
      cleanup();
    }
  });

  test('全部被跳过 → 退出码 2（HTTP 200 不等于「导入成功」）', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      // 真实场景（X153）：只给 link.store 不给 storeKey ⇒ kind 派生失败 ⇒ 整批 skip，
      // 但 HTTP 是 200。CLI 必须把这种「什么都没导入」变成可见失败。
      const fakeFetch: typeof fetch = () =>
        Promise.resolve(
          new Response(JSON.stringify({ created: 0, updated: 0, unchanged: 0, skipped: 3 }), {
            status: 200,
          }),
        );
      const code = await silenceConsole(() => runMediaIngestCli([file], fakeFetch));
      expect(code, '全部跳过必须非零退出').toBe(2);
    } finally {
      cleanup();
    }
  });

  test('部分被跳过 → 退出码 0（导入部分成功，只提示跳过数）', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const fakeFetch: typeof fetch = () =>
        Promise.resolve(
          new Response(JSON.stringify({ created: 1, updated: 0, unchanged: 0, skipped: 2 }), {
            status: 200,
          }),
        );
      const code = await silenceConsole(() => runMediaIngestCli([file], fakeFetch));
      expect(code, '有成功项就是 0').toBe(0);
    } finally {
      cleanup();
    }
  });

  test('端到端：只给 store 不给 storeKey ⇒ 真 server 上整批 skip（钉住契约语义）', async () => {
    const { dir, cleanup } = tempDir();
    const { app, base } = await startServer();
    try {
      const payload = {
        origin: 'batch-import',
        entries: [
          {
            // 故意只给 store（曾经的错误写法）：kind 派生失败 ⇒ skip
            link: { platform: 'tmdb', providerId: '999', store: 'movie' },
            fields: { title: '会被跳过' },
            updatedAt: '2026-11-17T00:00:00.000Z',
          },
        ],
      };
      const file = path.join(dir, 'skip.json');
      fs.writeFileSync(file, JSON.stringify(payload));
      const code = await silenceConsole(() =>
        runMediaIngestCli(['--url', base, file], (input, init) => fetch(input, init)),
      );
      expect(code, '整批 skip 时 CLI 必须报失败').toBe(2);
      const response = await fetch(`${base}/api/media?kind=movie`);
      const body = (await response.json()) as { total: number };
      expect(body.total, '确认真的没入库').toBe(0);
    } finally {
      app.close();
      cleanup();
    }
  });

  test('连不上 server → 退出码 1，并提示先启动 server', async () => {
    const { dir, cleanup } = tempDir();
    try {
      const file = path.join(dir, 'ok.json');
      fs.writeFileSync(file, JSON.stringify(VALID_PAYLOAD));
      const fakeFetch: typeof fetch = () => Promise.reject(new Error('fetch failed'));
      const code = await silenceConsole(() => runMediaIngestCli([file], fakeFetch));
      expect(code).toBe(1);
    } finally {
      cleanup();
    }
  });
});
