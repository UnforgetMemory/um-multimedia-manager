/**
 * 写请求的 `Content-Type` 强制（CSRF 纵深防御）。
 *
 * 背景：本地 server 无鉴权、只靠回环地址保护（ADR-028 / local-stack-guide §6）。但
 * **同机浏览器里的任意网页**都能向 `http://127.0.0.1:8787` 发跨站请求——只要它是
 * 「简单请求」就**不触发 CORS 预检**、响应被浏览器丢掉但**请求已经到达并生效**。
 *
 * 哪些是简单请求的 body 类型：`text/plain`、`application/x-www-form-urlencoded`、
 * `multipart/form-data`。也就是说恶意页面可以用 `<form enctype="text/plain">` 或
 * `fetch(..., { headers: { 'content-type': 'text/plain' }, body: '{"json":...}' })`
 * 直接改写用户的媒体库/标注（CSRF 式写入）。
 *
 * 反过来，`application/json` **不在**简单请求白名单里 ⇒ 任何跨站 JSON 请求都会先做
 * 预检，而本 server 不回 CORS 头 ⇒ 浏览器直接拦下，请求根本到不了应用层。
 *
 * 因此：**写接口只接受 `application/json`**，其它一律 415。这不是安全边界（回环仍是
 * 唯一真实边界），而是把一个「必然发不出去的跨站写」在应用层也明确拒绝。
 */

/** 允许的写请求 Content-Type（忽略 `; charset=` 等参数，大小写不敏感）。 */
export function isJsonContentType(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  // 只取媒体类型部分；`application/json; charset=utf-8` 与 `APPLICATION/JSON` 都算。
  const mediaType = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mediaType === 'application/json') return true;
  // `application/*+json`（如 application/merge-patch+json）同样是 JSON，且都不在
  // 「简单请求」白名单内 ⇒ 接受它们不会打开 CSRF 口子。
  return mediaType.startsWith('application/') && mediaType.endsWith('+json');
}

/** 415 的错误文案（含实际收到的类型，便于客户端排错）。 */
export function contentTypeRejection(raw: string | undefined): string {
  return raw === undefined
    ? 'Content-Type must be application/json'
    : `Unsupported Content-Type: ${raw} (expected application/json)`;
}
