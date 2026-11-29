/**
 * 访问日志（生产可观测性）：把「哪个接口、多慢、什么状态」打到 stderr。
 *
 * 为什么默认不记录所有请求：这是**单用户本地服务**，dev 下手动点几下就刷满终端。
 * 默认策略 `errors` 只记 4xx/5xx 与慢请求（结论性事件），需要全量时用
 * `UMM_SERVER_ACCESS_LOG=all`。始终走 stderr，不污染 stdout（MCP/管道场景）。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export type AccessLogMode = 'off' | 'errors' | 'all';

export const ACCESS_LOG_MODES: readonly AccessLogMode[] = ['off', 'errors', 'all'];

export interface AccessLogOptions {
  mode: AccessLogMode;
  /** 慢请求阈值（ms）：达到即记录，即便状态是 2xx。 */
  slowMs: number;
  /** 输出通道（默认 stderr）；测试可注入收集器。 */
  write?: (line: string) => void;
}

const DEFAULT_WRITE = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

/** 路径里可能是 UUID/数字 id 的段做折叠，避免日志基数爆炸（也难以肉眼比对）。 */
export function normalizeLogPath(rawPath: string): string {
  const [pathname] = rawPath.split('?');
  return (pathname ?? '/')
    .split('/')
    .map((segment) => (/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(segment) ? ':id' : segment))
    .join('/');
}

/**
 * 挂上访问日志（`finish` 时输出一行）。返回摘除函数（幂等）。
 * 只记「结论性」事件，避免本地开发被刷屏。
 */
export function attachAccessLog(
  req: IncomingMessage,
  res: ServerResponse,
  options: AccessLogOptions,
): void {
  if (options.mode === 'off') return;
  const write = options.write ?? DEFAULT_WRITE;
  const startedAt = process.hrtime.bigint();
  res.once('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const status = res.statusCode;
    const isError = status >= 400;
    const isSlow = durationMs >= options.slowMs;
    if (options.mode === 'errors' && !isError && !isSlow) return;
    const method = req.method ?? 'UNKNOWN';
    const target = normalizeLogPath(req.url ?? '/');
    const flags = [isError ? 'error' : '', isSlow ? 'slow' : ''].filter(Boolean).join(',');
    write(
      `[umm-server] ${method} ${target} ${status} ${durationMs.toFixed(1)}ms` +
        (flags === '' ? '' : ` (${flags})`),
    );
  });
}
