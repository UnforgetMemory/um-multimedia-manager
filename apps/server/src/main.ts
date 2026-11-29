/**
 * CLI 入口：`npm run start -w @umm/server`（tsx 运行时——解析无扩展名的仓库
 * 导入风格与工作区符号链接；本包仍遵守 erasableSyntaxOnly）。
 * 运维日志走 stdout/stderr —— console 是 server 运行时的操作者通道（与扩展的
 * 诊断出口纪律不同源；该纪律由 console:check 以扩展 src/packages 为范围承载）。
 *
 * 启动失败纪律：端口占用/无权限等 `listen` 错误**必须**给出可操作提示、释放已打开的
 * 数据库句柄并以非零码退出——而不是抛原始 Node 栈（曾实测 `EADDRINUSE` 直接崩，
 * 且 SQLite 已打开留下文件句柄）。
 */
import { SchemaDowngradeError } from '@umm/database/migrations';
import { CorruptDatabaseFileError, EmptyDatabaseFileError } from '@umm/database/db-file-guard';
import { DatabaseCorruptError } from '@umm/database/integrity';
import { createApp } from './app';
import { loadConfig } from './config';

/** `listen` 常见失败原因 → 可操作提示。 */
function describeListenError(err: NodeJS.ErrnoException, port: number, host: string): string {
  if (err.code === 'EADDRINUSE') {
    return (
      `端口 ${port} 已被占用（${host}）。` +
      '可能是上一个 umm-server 未退出：先结束占用进程，或用 UMM_SERVER_PORT 换端口。'
    );
  }
  if (err.code === 'EACCES') {
    return `没有权限绑定 ${host}:${port}（1024 以下端口需要特权，请改用 1024 以上端口）。`;
  }
  if (err.code === 'EADDRNOTAVAIL') {
    return `地址不可用：${host} 不属于本机网卡（默认只应绑定 127.0.0.1）。`;
  }
  return `监听 ${host}:${port} 失败（${err.code ?? 'unknown'}）：${err.message}`;
}

/**
 * 配置解析失败同样要给「可操作提示」而不是裸 Node 栈。
 *
 * 此前 `loadConfig()` 直接写在模块顶层：非法 env 会抛到模块求值阶段，用户看到的是
 * `config.ts:99  throw new RangeError(...)` 这样的源码片段 + 栈——正是本文件头注释
 * 明确要避免的那种输出（原注释只覆盖了 `listen` 失败，配置失败漏了）。
 */
function loadConfigOrExit(): ReturnType<typeof loadConfig> {
  try {
    return loadConfig();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[umm-server] 启动失败：配置无效（${message}）`);
    console.error(
      '可查看 docs/local-stack-guide.md 的环境变量表；若不确定，取消对应 UMM_SERVER_* 变量即回到默认值。',
    );
    process.exit(1);
  }
}

const config = loadConfigOrExit();

/** 开库/迁移失败：给出可操作提示（降级 = 换库或升级应用），不抛原始栈。 */
function failStartup(err: unknown): never {
  // 库文件体检失败（0 字节 / 明显损坏）：这不是「新库」，是数据可能已丢——给出恢复指引。
  if (err instanceof EmptyDatabaseFileError) {
    console.error(`[umm-server] 启动失败：${err.message}`);
    process.exit(1);
  }
  if (err instanceof DatabaseCorruptError) {
    console.error(`[umm-server] 启动失败：${err.message}`);
    process.exit(1);
  }
  if (err instanceof CorruptDatabaseFileError) {
    console.error(`[umm-server] 启动失败：${err.message}（症状：${err.state}）`);
    process.exit(1);
  }
  if (err instanceof SchemaDowngradeError) {
    console.error(
      `[umm-server] 启动失败：数据库 schema v${err.databaseVersion} 比当前程序（v${err.codeVersion}）新。` +
        `请升级应用，或用 UMM_SERVER_DB 指向兼容的数据库（当前：${config.dbPath}）。`,
    );
    process.exit(1);
  }
  console.error(
    `[umm-server] 启动失败：无法打开数据库 ${config.dbPath}（${err instanceof Error ? err.message : String(err)}）`,
  );
  process.exit(1);
}

let app: ReturnType<typeof createApp>;
try {
  app = createApp(config);
} catch (err: unknown) {
  failStartup(err);
}

app.server.on('error', (err: NodeJS.ErrnoException) => {
  if (!app.server.listening) {
    console.error(`[umm-server] 启动失败：${describeListenError(err, config.port, config.host)}`);
  } else {
    console.error(`[umm-server] 服务运行中出错（${err.code ?? 'unknown'}）：${err.message}`);
  }
  // 释放已打开的数据库（createApp 在 listen 之前就开库了）。
  void app.closeGracefully(1000).finally(() => process.exit(1));
});

app.server.listen(config.port, config.host, () => {
  console.log(
    `[umm-server] listening on http://${config.host}:${config.port} (db: ${config.dbPath})`,
  );
});

/** 优雅退出：等在途请求结束（上限 5s）再关库；重复信号直接强退。 */
let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shuttingDown) {
      console.log(`[umm-server] ${signal} again, forcing exit`);
      process.exit(1);
    }
    shuttingDown = true;
    console.log(`[umm-server] ${signal} received, draining connections…`);
    void app.closeGracefully().then(() => {
      console.log('[umm-server] closed');
      process.exit(0);
    });
  });
}
