import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { type AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * CLI 启动失败路径（§86 自省：端口冲突曾直接抛原始 EADDRINUSE 栈崩溃）。
 *
 * 断言三件事：
 * 1. 给出**可操作**的中文提示（含端口号与换端口建议），不是原始 Node 栈；
 * 2. 以非零码退出（运维/CI 能感知）；
 * 3. 已打开的 SQLite 被释放（不留 `-wal` / `-shm` 句柄文件）。
 */
const REPO_ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const TSX = path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
const ENTRY = path.join(REPO_ROOT, 'apps/server/src/main.ts');

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

async function runUntilExit(env: Record<string, string>, timeoutMs = 15_000): Promise<RunResult> {
  return new Promise<RunResult>((resolve) => {
    const child = spawn(process.execPath, [TSX, ENTRY], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: null, stdout, stderr });
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test('端口被占用：给可操作提示、非零退出、释放数据库句柄', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'umm-startup-'));
  const dbPath = path.join(dir, 'conflict.sqlite');
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const port = (blocker.address() as AddressInfo).port;
  try {
    const result = await runUntilExit({
      UMM_SERVER_PORT: String(port),
      UMM_SERVER_DB: dbPath,
    });

    expect(result.code, '启动失败必须非零退出').not.toBe(0);
    expect(result.stderr, '提示端口号').toContain(String(port));
    expect(result.stderr, '提示换端口或结束占用进程').toMatch(/UMM_SERVER_PORT|占用进程/);
    expect(result.stderr, '不得抛原始栈').not.toContain("Unhandled 'error' event");
    expect(result.stderr).not.toContain('at Server.setupListenHandle');
    expect(result.stdout, '未监听时不应打印 listening').not.toContain('listening on');

    // 数据库文件可能已被创建（createApp 先开库），但不得残留 WAL/SHM 句柄文件
    if (existsSync(dbPath)) {
      const leftovers = readdirSync(dir).filter(
        (name) => name.endsWith('-wal') || name.endsWith('-shm'),
      );
      expect(leftovers, '关闭后不应残留 WAL/SHM').toEqual([]);
    }
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  }
});

test('非法端口：配置校验失败同样非零退出且提示变量名', async () => {
  const result = await runUntilExit({ UMM_SERVER_PORT: 'not-a-port' });
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain('UMM_SERVER_PORT');
  expect(result.stdout).not.toContain('listening on');
});
test('库 schema 比程序新：给可操作提示并非零退出（不静默跑旧代码）', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'umm-downgrade-'));
  const dbPath = path.join(dir, 'newer.sqlite');
  // 先造一个「更新版本的库」：用当前 schema 建库后把 user_version 抬高
  const Database = (await import('better-sqlite3')).default;
  const raw = new Database(dbPath);
  raw.pragma('user_version = 999');
  raw.close();
  try {
    const result = await runUntilExit({ UMM_SERVER_PORT: '0', UMM_SERVER_DB: dbPath });
    expect(result.code, '降级必须非零退出').not.toBe(0);
    expect(result.stderr, '提示 schema 版本不匹配').toMatch(/schema v999|比当前程序/);
    expect(result.stderr, '给可操作建议').toMatch(/升级应用|UMM_SERVER_DB/);
    expect(result.stderr, '不得抛原始栈').not.toContain('Unhandled');
    expect(result.stdout).not.toContain('listening on');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
