/**
 * 记录 URL 的安全绑定（href sink 前的最后一道闸）。
 *
 * 记录 url 来自扩展 ingest（历史库也可能来自更早版本）：即使服务端契约已收紧为 http(s)，
 * 旧数据/被篡改的库仍可能带 `javascript:`/`data:` 等可执行 scheme —— 直接绑进 `<a href>`
 * 就是可点击 XSS。渲染前一律过这里：非 http(s) 返回 null，调用方降级为纯文本。
 *
 * 与扩展侧 `libraries/utils/safe-url.ts` 的 safeHref 同口径（allowlist，不做黑名单）。
 */
const SAFE_PROTOCOL = /^https?:\/\//i;

/** 空白/C0 归一（URL 解析器会剔除换行与制表符，这里先对齐）。 */
function normalize(raw: string): string {
  return raw.replace(/[\n\r\t]/g, '').trim();
}

/**
 * 安全 href：http(s) 返回规范化后的绝对 URL；其余（javascript:/data:/file:/相对路径/非法）返回 null。
 */
export function safeRecordUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const candidate = normalize(raw);
  if (!SAFE_PROTOCOL.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}
