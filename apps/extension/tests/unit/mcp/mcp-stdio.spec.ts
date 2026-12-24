import { test, expect } from '@playwright/test';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `npm run mcp` 的 stdio 入口（文档承诺的用户面命令）冒烟。
 *
 * 单测已覆盖工具面（SDK InMemory 传输），但**真实入口**从未验证：
 * - stdout 必须只走 JSON-RPC 协议（一行一条），运维日志走 stderr；
 * - initialize / tools/list 必须可用，且工具名与文档一致（list_stores/search_records/get_record）。
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
// apps/extension/tests/unit/mcp → 上 5 层到仓库根
const REPO_ROOT = path.resolve(HERE, '../../../../..');

function waitForOutput(
  read: () => string,
  predicate: (buffered: string) => boolean,
  timeoutMs = 30_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (predicate(read())) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`等待输出超时；当前输出：${read().slice(0, 800)}`));
      }
    }, 50);
  });
}

test.describe('@umm/mcp stdio 入口（npm run mcp）', () => {
  test('initialize + tools/list 可走通；stdout 只含 JSON-RPC，日志在 stderr', async () => {
    const tsx = path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
    const entry = path.join(REPO_ROOT, 'apps/mcp/src/main.ts');
    const child = spawn(process.execPath, [tsx, entry], {
      cwd: REPO_ROOT,
      env: { ...process.env, UMM_MCP_SERVER_URL: 'http://127.0.0.1:9' },
    }) as ChildProcessWithoutNullStreams;

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
    try {
      await waitForOutput(
        () => stderr,
        (value) => value.includes('[umm-mcp] connected'),
      );

      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'dsh-probe', version: '0.0.0' },
        },
      });
      await waitForOutput(
        () => stdout,
        (value) => value.includes('"id":1'),
      );
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      await waitForOutput(
        () => stdout,
        (value) => value.includes('"id":2'),
      );

      const lines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      expect(lines.length, 'stdout 有协议响应').toBeGreaterThanOrEqual(2);

      // stdout 每一行都必须是合法 JSON-RPC 消息（日志不得混入协议通道）
      for (const line of lines) {
        expect(() => JSON.parse(line), `stdout 非 JSON 行：${line.slice(0, 120)}`).not.toThrow();
      }
      const messages = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      const init = messages.find((message) => message.id === 1) as
        | { result?: { serverInfo?: { name?: string } } }
        | undefined;
      expect(init?.result?.serverInfo?.name, 'initialize 返回 serverInfo').toBe('umm-local');

      const list = messages.find((message) => message.id === 2) as
        | { result?: { tools?: Array<{ name?: string }> } }
        | undefined;
      const names = (list?.result?.tools ?? []).map((tool) => tool.name).sort();
      expect(names, '只读工具面与文档一致').toEqual([
        'export_media_backup',
        'get_media',
        'get_media_facets',
        'get_record',
        'get_warehouse_audit',
        'get_warehouse_events',
        'get_warehouse_overview',
        'list_marks',
        'list_media',
        'list_stores',
        'search_records',
        'search_warehouse',
      ]);

      // 日志路由：运维日志只能在 stderr
      expect(stderr).toContain('[umm-mcp] connected');
      expect(stdout).not.toContain('[umm-mcp]');
    } finally {
      child.kill();
      await new Promise((resolve) => {
        if (child.exitCode !== null) resolve(undefined);
        else child.once('exit', () => resolve(undefined));
        setTimeout(() => resolve(undefined), 3000);
      });
    }
  });
});
