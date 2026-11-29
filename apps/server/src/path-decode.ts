/**
 * URL 路径参数解码的安全封装。
 *
 * 缺陷背景：`decodeURIComponent()` 在遇到畸形百分号编码（`%zz`、截断的
 * `%E0%A4%A` 之类）时抛 `URIError`。路由里直接裸调用 → 冒到顶层错误处理
 * → **500 Internal Server Error**。但这不是服务端故障，是**客户端发了个坏请求**，
 * 应该是 400。500 还会触发 access log 的 error 标记，把「客户端乱来」污染成
 * 「服务端有问题」，排障时误导方向。
 */
import { HttpError } from './http';

/**
 * 解码单个路径段。
 *
 * @param raw 未解码的路径片段（来自 `url.pathname`，已由 URL 解析器归一过一层）
 * @param label 字段名（用于错误文案，如 'media id'）
 * @throws HttpError(400) 畸形编码
 */
export function decodePathSegment(raw: string, label: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, `Malformed percent-encoding in ${label}`);
  }
}

/**
 * 解码路径段并做长度护栏。
 *
 * 顺带修正一处文案 bug：`/api/media/`（尾斜杠、空 id）此前会报
 * 「media id exceeds length bound」——空值不是超长，文案应区分「缺失」与「超长」。
 *
 * @throws HttpError(400) 畸形编码 / 空值 / 超长
 */
export function decodeIdSegment(raw: string, label: string, maxLength = 64): string {
  const decoded = decodePathSegment(raw, label);
  if (decoded === '') throw new HttpError(400, `${label} must not be empty`);
  if (decoded.length > maxLength) {
    throw new HttpError(400, `${label} exceeds length bound (${maxLength})`);
  }
  return decoded;
}
