/**
 * 组合根：配置 → SQLite（开库 + 迁移）→ 仓储/应用服务 → 服务流注册中心 → Fastify。
 *
 * 改造纪律（ADR-118）：HTTP 核心换 Fastify，但对外 wire 契约、安全/可靠性语义、
 * 以及 createApp 的同步形态（既有测试直接对 app.server.listen() 发请求）全部保持。
 * 无隐式单例；close()/closeGracefully() 同时关服务与关库（测试与 CLI 共用）。
 */
import Fastify, { type FastifyInstance } from 'fastify';
import type { Server } from 'node:http';
import { openDatabase, type SqliteDatabase } from '@umm/database/open';
import { migrate, CURRENT_SCHEMA_VERSION } from '@umm/database/migrations';
import { backupBeforeMigration, pruneBackups, type BackupResult } from '@umm/database/backup';
import { assertDatabaseIntegrity } from '@umm/database/integrity';
import { SqliteRecordRepository } from '@umm/database/record-repository';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { SqliteMarkRepository } from '@umm/database/marks-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { MarksApplicationService } from '@umm/application/marks-ops';
import type { ServerConfig } from './config';
import { applyHttpTimeouts, type TimeoutOptions } from './http-timeouts';
import { EventLog, EVENT_RETENTION_DAYS } from './flow/events';
import { FlowRegistry, type FlowContext } from './flow/registry';
import { registerBuiltinFlows } from './flow/flows';
import { registerSecurity } from './plugins/security';
import { registerObservability } from './plugins/observability';
import { registerErrorHandler } from './plugins/error-handler';
import { registerGovernance } from './plugins/governance';
import { registerTransport } from './plugins/transport';
import { registerRoutes } from './routes';
import type { RouteDeps } from './routes/deps';

/** 客户端中断（body 未读完 / 连接被重置）——Fastify 错误钩子里不再需要，保留供工具函数复用。 */
export interface ServerApp {
  /** Fastify 实例（CLI 用 app.listen 走完整 ready 生命周期）。 */
  app: FastifyInstance;
  /** 底层 node:http.Server（测试沿用 listenFetchSafe(app.server)）。 */
  server: Server;
  /** 实际生效的连接超时（headers/request/keepAlive），供启动日志与测试断言。 */
  timeouts: TimeoutOptions;
  db: SqliteDatabase;
  repo: SqliteRecordRepository;
  /** 迁移前自动备份的结果（未迁移/内存库时为 created=false）。 */
  migrationBackup: BackupResult;
  /** media 应用操作层（ADR-031 D6）。 */
  media: MediaApplicationService;
  /** marks 应用操作层（ADR-032 D2）。 */
  marks: MarksApplicationService;
  /** 立即关闭（测试用）：不等待在途请求，直接断开连接并关库。 */
  close: () => void;
  /** 优雅关闭（进程退出用）：停止接收新连接 → 等在途请求完成 → 关库。 */
  closeGracefully: (timeoutMs?: number) => Promise<void>;
  /** 服务流注册中心与持久化事件 outbox（测试/诊断可直接观察，不新增 HTTP 面）。 */
  flow: FlowRegistry;
  events: EventLog;
}

export function createApp(config: ServerConfig): ServerApp {
  const db = openDatabase(config.dbPath);
  const integrity = assertDatabaseIntegrity(db, config.integrityCheck, config.dbPath);
  const versionBefore = db.pragma('user_version', { simple: true }) as number;
  const migrationBackup = backupBeforeMigration(
    db,
    config.dbPath,
    versionBefore,
    CURRENT_SCHEMA_VERSION,
  );
  migrate(db);
  const prunedBackups = pruneBackups(config.dbPath, config.backupKeepCount);
  if (migrationBackup.created) {
    console.log(
      `[umm-server] migrated schema v${versionBefore} → v${CURRENT_SCHEMA_VERSION}; backup: ${migrationBackup.path}` +
        (prunedBackups > 0 ? `; pruned ${prunedBackups} old backup(s)` : ''),
    );
  } else if (
    migrationBackup.skippedReason === 'failed' ||
    migrationBackup.skippedReason === 'unverified'
  ) {
    console.error(
      `[umm-server] 迁移前备份未成功（继续迁移，无回退快照）：` +
        `${migrationBackup.path || '<未生成>'} ${migrationBackup.error ?? 'unknown'}`,
    );
  }

  const repo = new SqliteRecordRepository(db);
  const mediaRepo = new SqliteMediaRepository(db, {
    operationRetentionDays: config.operationRetentionDays,
  });
  const markRepo = new SqliteMarkRepository(db, {
    operationRetentionDays: config.operationRetentionDays,
  });
  const operationCutoff = new Date(
    Date.now() - config.operationRetentionDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  mediaRepo.pruneOperations(operationCutoff);
  markRepo.pruneOperations(operationCutoff);
  const media = new MediaApplicationService(mediaRepo, markRepo);
  const marks = new MarksApplicationService(markRepo, mediaRepo);

  const events = new EventLog(db);
  const eventCutoff = new Date(
    Date.now() - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const prunedEvents = events.prune(eventCutoff);
  if (prunedEvents > 0) {
    console.log(
      `[umm-server] pruned ${prunedEvents} flow event(s) older than ${EVENT_RETENTION_DAYS}d`,
    );
  }
  const ctx: FlowContext = { db, repo, media, marks, events };
  const flow = new FlowRegistry();
  registerBuiltinFlows(flow);

  const app = Fastify({
    // 全局上限只防极端输入；各端点精确上限在 transport 的 preValidation 中按
    // 已解析 body 检查——避免 Fastify 在 body 尚未收完时提前 413 导致客户端 ECONNRESET。
    bodyLimit: 64 * 1024 * 1024,
    exposeHeadRoutes: true,
    logger: false,
    // 畸形百分号编码在 find-my-way 层就被拒（早于 error handler），
    // 用 routerOptions.onBadUrl 保持旧端点「Malformed percent-encoding」文案。
    routerOptions: {
      onBadUrl: (_path: string, _req: unknown, res: import('node:http').ServerResponse) => {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Malformed percent-encoding in URL' }));
      },
    },
  });

  registerSecurity(app, config);
  registerObservability(app, config);
  registerGovernance(app, config);
  registerTransport(app, config);
  registerErrorHandler(app);

  const deps: RouteDeps = { ctx, flow, config, integrity };
  registerRoutes(app, deps);

  const timeouts = applyHttpTimeouts(app.server);

  /*
   * 既有测试直接对 app.server.listen() 发请求（不走 Fastify 的 async listen/ready）。
   * 这里主动预热 ready：它编译钩子与序列化器，由微任务完成；等第一个请求
   * （下一个宏任务）到达时编译已完成，兼容两种启动方式。
   */
  void Promise.resolve(app.ready()).catch((err: unknown) => {
    console.error('[umm-server] Fastify ready 失败：', err);
  });

  const closeGracefully = (timeoutMs = 5000): Promise<void> =>
    new Promise<void>((resolve) => {
      let settled = false;
      let idleSweep: ReturnType<typeof setInterval> | undefined;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (idleSweep !== undefined) clearInterval(idleSweep);
        if (db.open) db.close();
        resolve();
      };
      const timer = setTimeout(() => {
        app.server.closeAllConnections();
      }, timeoutMs);
      timer.unref();
      if (!app.server.listening) {
        finish();
        return;
      }
      // keep-alive 空闲连接在响应写完后才变 idle：持续清扫，避免拖到超时。
      idleSweep = setInterval(() => app.server.closeIdleConnections(), 25);
      idleSweep.unref();
      app.server.close(finish);
      app.server.closeIdleConnections();
    });

  return {
    app,
    server: app.server,
    timeouts,
    db,
    repo,
    migrationBackup,
    media,
    marks,
    flow,
    events,
    close: () => {
      app.server.closeAllConnections();
      app.server.close();
      if (db.open) db.close();
    },
    closeGracefully,
  };
}
