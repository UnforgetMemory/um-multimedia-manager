/**
 * 组合根：配置 → SQLite（开库 + 迁移）→ repository → HTTP 服务。
 * 无框架无隐式单例；`close()` 承诺关服务与关库（测试与 CLI 共用）。
 */
import { createServer, type Server } from 'node:http';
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
import { attachAccessLog } from './access-log';
import { applyHttpTimeouts, type TimeoutOptions } from './http-timeouts';
import { HttpError, sendJson } from './http';
import { checkRequestHost } from './http-host';
import { handleRequest } from './routes';

/** 客户端中断（body 未读完 / 连接被重置）——非服务端错误，不写响应也不记 unhandled。 */
function isClientAbort(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  return (
    err.message === 'aborted' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ERR_STREAM_PREMATURE_CLOSE'
  );
}

export interface ServerApp {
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
  /**
   * 优雅关闭（进程退出用）：停止接收新连接 → 等存量连接上的在途请求完成
   * （超过 `timeoutMs` 强制断开）→ 最后关库。避免在途写请求打到已关闭的连接上。
   */
  closeGracefully: (timeoutMs?: number) => Promise<void>;
}

export function createApp(config: ServerConfig): ServerApp {
  const db = openDatabase(config.dbPath);
  /**
   * 页级完整性检查必须在**任何写入之前**（包括迁移与迁移前备份）。
   *
   * 理由（探针实测）：文件头合法但页损坏的库 `new Database()` 能正常打开、不报错，
   * 只有 `PRAGMA quick_check` 会发现。若先跑迁移，损坏会被「修复」成半成品写进备份，
   * 之后连恢复点都不可信；若先备份，备份的是一个已知损坏的库。健康库上该检查 1–2ms，
   * 因此默认开启（`UMM_SERVER_INTEGRITY_CHECK=off|quick|full` 可调）。
   */
  const integrity = assertDatabaseIntegrity(db, config.integrityCheck, config.dbPath);
  // 迁移前自动备份（就地推进 user_version 前留一份可恢复快照）。
  const versionBefore = db.pragma('user_version', { simple: true }) as number;
  const migrationBackup = backupBeforeMigration(
    db,
    config.dbPath,
    versionBefore,
    CURRENT_SCHEMA_VERSION,
  );
  migrate(db);
  /**
   * 备份保留策略**每次启动都执行**，不只在新生成备份时。
   *
   * 此前只在 `migrationBackup.created` 分支里 prune —— 而库一旦是最新版就不会再迁移，
   * 于是「上一次升级留下的旧备份」永远不会被清理，`UMM_SERVER_BACKUP_KEEP` 形同虚设
   * （用户以为只留 5 份，实际无限累积）。备份是整库快照，长期堆积会吃掉可观磁盘。
   */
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
  // 启动即清理过期幂等登记（正常写入时也会顺手清理）。
  const operationCutoff = new Date(
    Date.now() - config.operationRetentionDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  mediaRepo.pruneOperations(operationCutoff);
  markRepo.pruneOperations(operationCutoff);
  const media = new MediaApplicationService(mediaRepo, markRepo);
  const marks = new MarksApplicationService(markRepo, mediaRepo);

  const server = createServer((req, res) => {
    // 基础安全响应头（API 与静态同口径）：防 MIME 嗅探、Referer 泄漏、被 iframe 嵌套。
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    attachAccessLog(req, res, {
      mode: config.accessLog,
      slowMs: config.slowRequestMs,
    });
    /*
     * Host 白名单：同机浏览器的任意网页都能连回环服务，Content-Type 挡不住
     * DNS rebinding 的同源请求 —— 只接受本机别名/显式绑定主机，拒绝时关闭连接
     * （body 未读，keep-alive 复用会把残留字节当成下一个请求）。
     */
    const hostValues =
      req.headersDistinct?.host ?? (typeof req.headers.host === 'string' ? [req.headers.host] : []);
    const hostCheck = checkRequestHost(hostValues, {
      configuredHost: config.host,
      localAddress: req.socket.localAddress,
    });
    if (!hostCheck.allowed) {
      res.setHeader('connection', 'close');
      sendJson(res, 403, { error: `Host not allowed (${hostCheck.reason ?? 'unexpected'})` });
      return;
    }
    void handleRequest(req, res, {
      db,
      repo,
      media,
      marks,
      webDir: config.webDir,
      limits: {
        mediaBodyMaxBytes: config.mediaBodyMaxBytes,
        markBodyMaxBytes: config.markBodyMaxBytes,
      },
      serverInfo: {
        operationRetentionDays: config.operationRetentionDays,
        backupKeepCount: config.backupKeepCount,
        integrity,
      },
    }).catch((err: unknown) => {
      // 客户端提前断开（aborted / ECONNRESET）：不是服务端故障，不记 unhandled、不再写响应。
      if (isClientAbort(err) || res.writableEnded || res.destroyed) return;
      if (err instanceof HttpError) {
        // 请求体没读完就拒绝（413）：必须关闭连接，避免残留字节污染 keep-alive 连接
        // （HTTP/1.1 请求走私面；Node 会在响应结束后关闭套接字并丢弃未读数据）。
        if (err.closeConnection) res.setHeader('connection', 'close');
        sendJson(res, err.status, { error: err.message });
        return;
      }
      console.error('[umm-server] unhandled error:', err);
      sendJson(res, 500, { error: 'Internal server error' });
    });
  });

  // 连接/超时护栏：Node 默认 requestTimeout=300s，半包请求可占住连接 5 分钟（真实耗尽面）。
  // 见 http-timeouts.ts 的取值理由。
  const timeouts = applyHttpTimeouts(server);

  return {
    server,
    timeouts,
    db,
    repo,
    migrationBackup,
    media,
    marks,
    close: () => {
      server.closeAllConnections();
      server.close();
      if (db.open) db.close();
    },
    closeGracefully: (timeoutMs = 5000) =>
      new Promise<void>((resolve) => {
        // 不需要额外的「关闭中」标志：`server.close()` 停止接受新连接，而下面这行
        // `server.closeIdleConnections()` 会**立即**关掉所有空闲的 keep-alive 连接，
        // 于是新请求要么连不上、要么走不到处理函数（探针实测 0/12 命中，X150）。
        // 曾经加过一层 503 防护，但 bite check 证明它不改变任何可观测行为，遂删除。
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
          // 超时：强制断开仍在进行的连接；close 回调随后触发 → finish 关库。
          server.closeAllConnections();
        }, timeoutMs);
        timer.unref();
        if (!server.listening) {
          finish();
          return;
        }
        // keep-alive 连接在响应写完后才变成 idle，需持续清扫（否则 close 要等它们超时）。
        idleSweep = setInterval(() => server.closeIdleConnections(), 25);
        idleSweep.unref();
        // close 回调 = 存量连接全部结束（在途请求已写完响应）后关闭数据库。
        server.close(finish);
        server.closeIdleConnections();
      }),
  };
}
