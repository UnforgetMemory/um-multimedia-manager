/**
 * 把未知异常转成「可以给用户看」的文案。
 *
 * 背景：`fetch` 在网络层失败时抛 `TypeError: Failed to fetch`（英文、无上下文），
 * 反向代理/Vite proxy 失败会抛裸 `HTTP 502`，直接渲染到界面就是「中文界面里冒出英文/状态码」。
 * 服务端返回的业务错误已经是人话（中文），只裁掉 `HTTP <code>: ` 前缀后透出。
 */
type Translate = (key: string, named?: Record<string, string | number>) => string;

/** 裸状态码：`HTTP 502`（无错误体时由 api 客户端抛出）。 */
const BARE_HTTP_RE = /^HTTP (\d{3})$/;
/** 带服务端错误体的状态码：`HTTP 500: 数据库被锁定` —— 前缀对用户无意义，只留正文。 */
const HTTP_WITH_DETAIL_RE = /^HTTP \d{3}:\s*(.+)$/;

const NETWORK_ERROR_RE =
  /failed to fetch|networkerror|load failed|fetch failed|err_connection|err_network|err_internet/i;

/** 请求超时（server 在但没响应）：与「连不上」分开提示。 */
const TIMEOUT_RE = /request timed out after \d+ms/i;

/** 判断是否为网络层异常（用于统一文案与提示「server 是否在跑」）。 */
export function isNetworkError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  return NETWORK_ERROR_RE.test(raw);
}

/**
 * 展示文案，按三类分流：
 * 1) 网络层异常（fetch 抛 TypeError）→ `error.network`；
 * 2) 裸 HTTP 状态（代理 502、无 JSON 错误体）→ `error.http`（带状态码插值）；
 * 3) 服务端给了错误体 → 去掉 `HTTP <code>: ` 前缀，只留服务端写的人话；
 * 其余原样透出。
 */
export function describeError(error: unknown, t: Translate): string {
  if (TIMEOUT_RE.test(error instanceof Error ? error.message : String(error))) {
    return t('error.timeout');
  }
  if (isNetworkError(error)) return t('error.network');
  const raw = error instanceof Error ? error.message : String(error);

  const bareStatus = raw.match(BARE_HTTP_RE)?.[1];
  if (bareStatus) return t('error.http', { status: bareStatus });

  const detail = raw.match(HTTP_WITH_DETAIL_RE)?.[1];
  if (detail) return detail.trim();

  return raw;
}
