/**
 * CLI 入口：`npm run start -w @umm/server`（tsx 直跑 TS）。
 *
 * 运维日志走 stdout/stderr —— console 是 server 运行时的操作者通道。
 * 启动失败纪律：端口占用/无权限等 listen 错误必须给出可操作提示、释放数据库句柄
 * 并以非零码退出（Fastify 的 listen() 返回 Promise，错误改为 catch 捕获）。
 */
import { SchemaDowngradeError } from '@umm/database/migrations';
import { CorruptDatabaseFileError, EmptyDatabaseFileError } from '@umm/database/db-file-guard';
import { DatabaseCorruptError } from '@umm/database/integrity';
import { createApp } from './app';
import { loadConfig } from './config';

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

function failStartup(err: unknown, dbPath: string): never {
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
        `请升级应用，或用 UMM_SERVER_DB 指向兼容的数据库（当前：${dbPath}）。`,
    );
    process.exit(1);
  }
  console.error(
    `[umm-server] 启动失败：无法打开数据库 ${dbPath}（${err instanceof Error ? err.message : String(err)}）`,
  );
  process.exit(1);
}

const config = loadConfigOrExit();

let app: ReturnType<typeof createApp>;
try {
  app = createApp(config);
} catch (err: unknown) {
  failStartup(err, config.dbPath);
}

app.server.on('error', (err: NodeJS.ErrnoException) => {
  if (!app.server.listening) {
    console.error(`[umm-server] 启动失败：${describeListenError(err, config.port, config.host)}`);
  } else {
    console.error(`[umm-server] 服务运行中出错（${err.code ?? 'unknown'}）：${err.message}`);
  }
  void app.closeGracefully(1000).finally(() => process.exit(1));
});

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

void app.app.listen({ port: config.port, host: config.host }).then(
  (address) => {
    console.log(`[umm-server] listening on ${address} (db: ${config.dbPath})`);
  },
  (err: NodeJS.ErrnoException) => {
    console.error(`[umm-server] 启动失败：${describeListenError(err, config.port, config.host)}`);
    void app.closeGracefully(1000).finally(() => process.exit(1));
  },
);
