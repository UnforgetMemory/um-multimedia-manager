/**
 * Web 侧 HTTP 请求超时（`AbortSignal.timeout`）。
 *
 * 为什么必须有：`fetch` 默认**没有超时**。server 卡住（SQLite 被锁、优雅关闭卡在
 * drain、TCP 黑洞）时请求会永久挂起——界面停在「加载中」永不结束，用户既看不到
 * 错误也没有重试入口。扩展侧的 local-server 客户端早就有 10s 超时，Web/MCP 侧此前缺失。
 *
 * 取值：读请求宽松（本地回环也可能在迁移/大切页时慢），写请求稍紧（用户要尽快知道失败）。
 */

/** 读请求超时（列表/详情/健康检查）。 */
export const READ_TIMEOUT_MS = 15_000;

/** 写请求超时（创建/PATCH/打标）。大剧集 PATCH 可能数 MB，留足余量。 */
export const WRITE_TIMEOUT_MS = 30_000;

/** 超时错误：与网络错误区分（超时说明 server 在但没响应）。 */
export class RequestTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`request timed out after ${timeoutMs}ms`);
    this.name = 'RequestTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/**
 * 给 fetch 请求加上超时；超时抛 `RequestTimeoutError`（不是裸 DOMException）。
 * 调用方已有 signal 时不覆盖（尊重调用方的取消语义）。
 */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs: number = READ_TIMEOUT_MS,
): Promise<Response> {
  if (init.signal !== undefined && init.signal !== null) return fetch(input, init);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    // AbortError = 我们自己的超时（调用方未传 signal 时不会有别的取消来源）
    if (err instanceof Error && err.name === 'AbortError') {
      throw new RequestTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
