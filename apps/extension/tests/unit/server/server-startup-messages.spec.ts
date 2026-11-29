import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * 启动失败的用户可见输出。
 *
 * 纪律（`main.ts` 头注释）：端口占用、无权限、**配置无效**都必须给出可操作提示
 * 并以非零码退出——而不是抛原始 Node 栈。
 *
 * 发现路径：用探针跑非法配置启动，实际输出是
 * ```
 * C:\...\apps\server\src\config.ts:99
 *     throw new RangeError(`Invalid UMM_SERVER_PORT: ${String(portRaw)}`);
 *           ^
 * RangeError: Invalid UMM_SERVER_PORT: abc
 * ```
 * ——因为 `loadConfig()` 写在模块顶层，异常发生在模块求值阶段，绕过了
 * `failStartup()` 那套「可操作提示」。原注释只覆盖了 `listen` 失败。
 */
const repoRoot = path.resolve(process.cwd(), '..', '..');

function runServer(
  env: Record<string, string>,
  timeout = 25_000,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'apps/server/src/main.ts'],
    {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout,
    },
  );
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** 过滤 Node/tsx 自身的噪声（NO_COLOR 警告等），只看我们自己的输出。 */
function ownLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.includes('NO_COLOR') && !line.includes('trace-warnings'))
    .join('\n');
}

test.describe('启动失败的输出纪律', () => {
  test('非法 PORT：给出中文可操作提示 + 非零码，不吐源码栈', () => {
    const { status, stdout, stderr } = runServer({
      UMM_SERVER_PORT: 'abc',
      UMM_SERVER_DB: ':memory:',
    });
    expect(status, '必须非零退出').not.toBe(0);
    const output = ownLines(`${stdout}${stderr}`);
    expect(output, '提示是配置无效').toContain('配置无效');
    expect(output, '带上原始原因').toContain('Invalid UMM_SERVER_PORT');
    expect(output, '指向文档').toContain('local-stack-guide');
    // 关键：不再出现「源码行 + 插入符」形式的裸栈
    expect(output, '不得输出源码片段').not.toMatch(/config\.ts:\d+/);
    expect(output, '不得输出栈帧').not.toContain('    at ');
  });

  test('空串 HOST：同样走提示而非栈（本轮新增的守卫）', () => {
    const { status, stdout, stderr } = runServer({
      UMM_SERVER_HOST: '',
      UMM_SERVER_DB: ':memory:',
    });
    expect(status).not.toBe(0);
    const output = ownLines(`${stdout}${stderr}`);
    expect(output).toContain('配置无效');
    expect(output).toContain('UMM_SERVER_HOST');
    expect(output).toContain('empty string');
    expect(output).not.toMatch(/config\.ts:\d+/);
  });

  test('非法 ACCESS_LOG：提示列出合法值', () => {
    const { status, stdout, stderr } = runServer({
      UMM_SERVER_ACCESS_LOG: 'loud',
      UMM_SERVER_DB: ':memory:',
    });
    expect(status).not.toBe(0);
    const output = ownLines(`${stdout}${stderr}`);
    expect(output).toContain('配置无效');
    expect(output).toContain('UMM_SERVER_ACCESS_LOG');
    expect(output, '提示合法值').toContain('off');
    expect(output).not.toMatch(/config\.ts:\d+/);
  });

  test('正常配置能启动（对照，证明上面的失败不是「什么都起不来」）', async () => {
    // 用 :memory: + 端口 0（随机）启动，然后立刻杀掉
    const { spawn } = await import('node:child_process');
    const child = spawn(
      process.execPath,
      ['node_modules/tsx/dist/cli.mjs', 'apps/server/src/main.ts'],
      {
        cwd: repoRoot,
        env: { ...process.env, UMM_SERVER_PORT: '0', UMM_SERVER_DB: ':memory:' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let output = '';
    const started = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 20_000);
      const onData = (chunk: Buffer): void => {
        output += chunk.toString();
        if (output.includes('listening on')) {
          clearTimeout(timer);
          resolve(true);
        }
      };
      child.stdout?.on('data', onData);
      child.stderr?.on('data', onData);
    });
    child.kill();
    expect(started, `应在 20s 内输出 listening on（实际输出：${output.slice(-300)}）`).toBe(true);
    expect(output).toContain('listening on');
  });

  test('库文件为 0 字节：提示数据可能已丢失，而不是当成新库启动', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-zero-'));
    const dbPath = path.join(dir, 'zero.sqlite');
    fs.writeFileSync(dbPath, '');
    try {
      const { status, stdout, stderr } = runServer({
        UMM_SERVER_DB: dbPath,
        UMM_SERVER_PORT: '0',
      });
      expect(status, '必须拒绝启动').not.toBe(0);
      const output = ownLines(`${stdout}${stderr}`);
      expect(output, '点明数据可能已丢失').toContain('数据丢失');
      expect(output, '给出恢复指引').toContain('备份');
      expect(output, '不得输出源码栈').not.toMatch(/db-file-guard\.ts:\d+/);
      // 关键：文件没有被初始化成新库（SQLite 一旦打开就会写入 4096 字节头）
      expect(fs.statSync(dbPath).size, '文件保持 0 字节').toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('库页级损坏：启动失败并提示从备份恢复（不是带着坏库跑起来）', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-corrupt-'));
    const dbPath = path.join(dir, 'bad.sqlite');
    try {
      // 先用 createApp 建一个健康库，再破坏第 2 页数据（保留文件头 ⇒ 仍可打开）
      const { createApp } = await import('@umm/server/app');
      const { DEFAULT_SERVER_CONFIG } = await import('@umm/server/config');
      const healthy = createApp({ ...DEFAULT_SERVER_CONFIG, dbPath, port: 0, webDir: dir });
      healthy.close();
      for (const suffix of ['-wal', '-shm']) {
        try {
          fs.rmSync(dbPath + suffix, { force: true });
        } catch {
          /* ignore */
        }
      }
      const buffer = fs.readFileSync(dbPath);
      if (buffer.length > 8192) {
        buffer.fill(0xff, 4096, 8192);
        fs.writeFileSync(dbPath, buffer);
      }

      const { status, stdout, stderr } = runServer({ UMM_SERVER_DB: dbPath, UMM_SERVER_PORT: '0' });
      expect(status, '必须拒绝启动').not.toBe(0);
      const output = ownLines(`${stdout}${stderr}`);
      expect(output, '点明完整性检查失败').toContain('完整性检查失败');
      expect(output, '给出恢复路径').toContain('.pre-v');
      expect(output, '不得输出源码栈').not.toMatch(/integrity\.ts:\d+/);
    } finally {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    }
  });
});
