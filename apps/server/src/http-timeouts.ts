/**
 * HTTP 服务器的连接与超时护栏。
 *
 * 背景：`createServer()` 直接用 Node 默认值：
 * - `headersTimeout` = 60s、`requestTimeout` = 300s、`keepAliveTimeout` = 5s。
 *
 * 对本地单用户服务来说，**300 秒的 requestTimeout 是真实的资源耗尽面**：
 * 恶意或有 bug 的客户端只要发一个「声明了 Content-Length 但永不发完」的请求
 * （慢速攻击 / 半包），就能把一条连接占住 5 分钟。回环可达 + 无鉴权的前提下，
 * 同机任意进程都能这样堆连接。
 *
 * 因此把超时收紧到「本地局域网级」的值，并允许用环境变量调整：
 * - `headersTimeout` 10s：只等请求头，正常客户端毫秒级；
 * - `requestTimeout` 30s：整个请求（含 body）必须收完；
 * - `keepAliveTimeout` 5s（Node 默认）：空闲连接尽快让位；
 * - `server.timeout` 0 → 由上面两项控制（避免 body 读一半被强制断）。
 */

export interface TimeoutOptions {
  headersTimeoutMs: number;
  requestTimeoutMs: number;
  keepAliveTimeoutMs: number;
}

export const DEFAULT_TIMEOUTS: TimeoutOptions = {
  headersTimeoutMs: 10_000,
  requestTimeoutMs: 30_000,
  keepAliveTimeoutMs: 5_000,
};

/** 可设置超时的最小服务器面（便于脱离真实 http.Server 单测）。 */
export interface TimeoutTarget {
  headersTimeout: number;
  requestTimeout: number;
  keepAliveTimeout: number;
  timeout: number;
}

/** 把超时应用到 server（返回实际生效值，便于启动日志/测试断言）。 */
export function applyHttpTimeouts(
  server: TimeoutTarget,
  options: Partial<TimeoutOptions> = {},
): TimeoutOptions {
  const merged: TimeoutOptions = { ...DEFAULT_TIMEOUTS, ...options };
  // Node 要求 headersTimeout ≤ requestTimeout（否则启动即抛 RangeError）。
  const requestTimeoutMs = Math.max(merged.requestTimeoutMs, merged.headersTimeoutMs);
  server.headersTimeout = merged.headersTimeoutMs;
  server.requestTimeout = requestTimeoutMs;
  server.keepAliveTimeout = merged.keepAliveTimeoutMs;
  // 0 = 不额外限制（由 headersTimeout/requestTimeout 控制；否则 body 未读完就被掐断）
  server.timeout = 0;
  return { ...merged, requestTimeoutMs };
}
