/**
 * 服务配置（默认只绑 loopback；plan §8.3 本地访问纪律）。
 * 未显式要求远程访问前，host 恒为 127.0.0.1——不得把无鉴权服务暴露到局域网。
 */
import { fileURLToPath } from 'node:url';
import { MARK_BODY_MAX_BYTES, MEDIA_BODY_MAX_BYTES } from './http';
import { ACCESS_LOG_MODES, type AccessLogMode } from './access-log';
import { parseIntegrityMode, type IntegrityMode } from '@umm/database/integrity';

/**
 * 构建产物默认位置：apps/web/dist（相对本模块上溯两级到 apps/）。
 * 存在时由 server 同源托管（生产形态免代理/免 CORS）；不存在则该分支 404。
 */
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface ServerConfig {
  host: string;
  port: number;
  dbPath: string;
  webDir: string;
  /** media 写接口请求体上限（默认 4MB）。 */
  mediaBodyMaxBytes: number;
  /** 标注写接口请求体上限（默认 256KB）。 */
  markBodyMaxBytes: number;
  /** media_operation 幂等登记保留天数（默认 7）。 */
  operationRetentionDays: number;
  /** 迁移前备份保留份数（默认 5；0 = 不清理）。 */
  backupKeepCount: number;
  /** 访问日志模式（默认 errors：只记 4xx/5xx 与慢请求）。 */
  accessLog: AccessLogMode;
  /** 慢请求阈值（ms，默认 1000）。 */
  slowRequestMs: number;
  /** 启动时的数据库完整性检查模式（默认 quick：页级损坏检测，毫秒级）。 */
  integrityCheck: IntegrityMode;
  /** 每分钟每 IP 请求上限（0 = 不限流，默认 0；中台底座的可插拔治理能力）。 */
  rateLimitMax: number;
  /** 写接口 service token（未配置 = 不鉴权，保持本地默认行为）。 */
  serviceToken: string | undefined;
}

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  host: '127.0.0.1',
  port: 8787,
  dbPath: 'umm-server.sqlite',
  webDir: DEFAULT_WEB_DIR,
  mediaBodyMaxBytes: MEDIA_BODY_MAX_BYTES,
  markBodyMaxBytes: MARK_BODY_MAX_BYTES,
  operationRetentionDays: 7,
  backupKeepCount: 5,
  accessLog: 'errors',
  slowRequestMs: 1000,
  integrityCheck: 'quick',
  rateLimitMax: 0,
  serviceToken: undefined,
};

function positiveInt(
  raw: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Invalid ${name}: ${raw}`);
  }
  return value;
}

/**
 * 字符串型 env：**空串视为非法**而不是「用空值」。
 *
 * 为什么：`UMM_SERVER_HOST=""` 会让服务绑到所有接口（node 把空 host 当通配）——
 * 对一个无鉴权的本地服务，这是把库暴露到局域网；`UMM_SERVER_DB=""` 会让 SQLite
 * 打开一个无名临时库（数据写完即丢）；`UMM_SERVER_WEB_DIR=""` 会让静态托管直接
 * 失效。这三种都是「env 存在但为空」这一常见部署事故，必须显式失败而不是静默降级。
 */
function envString(raw: string | undefined, name: string, fallback: string): string {
  if (raw === undefined) return fallback;
  const value = raw.trim();
  if (value === '') {
    throw new RangeError(`Invalid ${name}: empty string (leave it unset to use the default)`);
  }
  return value;
}

/** 访问日志模式解析：非法值直接抛 RangeError（不静默回退，避免「以为开了日志」）。 */
function parseAccessLog(raw: string | undefined): AccessLogMode {
  if (raw === undefined) return DEFAULT_SERVER_CONFIG.accessLog;
  if ((ACCESS_LOG_MODES as readonly string[]).includes(raw)) return raw as AccessLogMode;
  throw new RangeError(
    `Invalid UMM_SERVER_ACCESS_LOG: ${raw} (expected one of ${ACCESS_LOG_MODES.join(', ')})`,
  );
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const portRaw = env.UMM_SERVER_PORT;
  // 空串会让 Number('') = 0 → 绑到随机端口（客户端按 8787 连会全部失败）。
  // 这与「不设该变量」语义不同，必须显式拒绝。
  if (portRaw !== undefined && portRaw.trim() === '') {
    throw new RangeError(
      'Invalid UMM_SERVER_PORT: empty string (leave it unset to use the default)',
    );
  }
  const port = portRaw === undefined ? DEFAULT_SERVER_CONFIG.port : Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`Invalid UMM_SERVER_PORT: ${String(portRaw)}`);
  }
  return {
    host: envString(env.UMM_SERVER_HOST, 'UMM_SERVER_HOST', DEFAULT_SERVER_CONFIG.host),
    port,
    dbPath: envString(env.UMM_SERVER_DB, 'UMM_SERVER_DB', DEFAULT_SERVER_CONFIG.dbPath),
    webDir: envString(env.UMM_SERVER_WEB_DIR, 'UMM_SERVER_WEB_DIR', DEFAULT_SERVER_CONFIG.webDir),
    mediaBodyMaxBytes: positiveInt(
      env.UMM_SERVER_MEDIA_BODY_MAX_BYTES,
      'UMM_SERVER_MEDIA_BODY_MAX_BYTES',
      DEFAULT_SERVER_CONFIG.mediaBodyMaxBytes,
      64 * 1024,
      64 * 1024 * 1024,
    ),
    markBodyMaxBytes: positiveInt(
      env.UMM_SERVER_MARK_BODY_MAX_BYTES,
      'UMM_SERVER_MARK_BODY_MAX_BYTES',
      DEFAULT_SERVER_CONFIG.markBodyMaxBytes,
      1024,
      4 * 1024 * 1024,
    ),
    operationRetentionDays: positiveInt(
      env.UMM_SERVER_OPERATION_RETENTION_DAYS,
      'UMM_SERVER_OPERATION_RETENTION_DAYS',
      DEFAULT_SERVER_CONFIG.operationRetentionDays,
      1,
      3650,
    ),
    backupKeepCount: positiveInt(
      env.UMM_SERVER_BACKUP_KEEP,
      'UMM_SERVER_BACKUP_KEEP',
      DEFAULT_SERVER_CONFIG.backupKeepCount,
      1,
      100,
    ),
    accessLog: parseAccessLog(env.UMM_SERVER_ACCESS_LOG),
    integrityCheck: parseIntegrityMode(env.UMM_SERVER_INTEGRITY_CHECK),
    // Empty string must fail closed: Number('') === 0 would silently disable limiting.
    rateLimitMax: (() => {
      const raw = env.UMM_SERVER_RATE_LIMIT_MAX;
      if (raw === undefined) return 0;
      if (raw.trim() === '') {
        throw new RangeError(
          'Invalid UMM_SERVER_RATE_LIMIT_MAX: empty string (leave it unset to disable)',
        );
      }
      return positiveInt(raw, 'UMM_SERVER_RATE_LIMIT_MAX', 0, 0, 100_000);
    })(),
    serviceToken: envString(env.UMM_SERVER_SERVICE_TOKEN, 'UMM_SERVER_SERVICE_TOKEN', ''),
    slowRequestMs: positiveInt(
      env.UMM_SERVER_SLOW_REQUEST_MS,
      'UMM_SERVER_SLOW_REQUEST_MS',
      DEFAULT_SERVER_CONFIG.slowRequestMs,
      1,
      600_000,
    ),
  };
}
