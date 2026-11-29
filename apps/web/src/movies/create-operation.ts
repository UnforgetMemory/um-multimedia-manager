/** 创建表单 → 请求体 + 一次提交/重试复用的 operationId（服务端幂等）。 */
import type { MediaCreateRequest } from '@umm/contracts/api-media';
import type { MarkCreateRequest } from '@umm/contracts/api-marks';

export interface CreateFormInput {
  kind: string;
  title: string;
  platform: string;
  providerId: string;
  storeKey: string;
  posterUrl: string;
}

export function createMediaRequest(form: CreateFormInput): MediaCreateRequest {
  const storeKey = form.storeKey.trim();
  const request: MediaCreateRequest = {
    kind: form.kind as MediaCreateRequest['kind'],
    title: form.title,
    links: [
      {
        platform: form.platform.trim(),
        providerId: form.providerId,
        ...(storeKey !== '' ? { storeKey } : {}),
      },
    ],
  };
  if (form.posterUrl.trim() !== '') request.posterUrl = form.posterUrl.trim();
  return request;
}

export interface PendingCreateOperation {
  operationId: string;
  /** 请求体签名：同一份输入重试复用它，改了输入则视为新操作。 */
  signature: string;
}

/**
 * 同一请求体重试沿用 operationId；表单变化后生成新 operationId，
 * 避免「用户改完字段重试却拿回旧条目」。
 */
export function resolveCreateOperation<T>(
  pending: PendingCreateOperation | null,
  request: T,
  makeId: () => string = () => crypto.randomUUID(),
): { operationId: string; pending: PendingCreateOperation } {
  const signature = JSON.stringify(request);
  if (pending !== null && pending.signature === signature) {
    return { operationId: pending.operationId, pending };
  }
  const operationId = makeId();
  return { operationId, pending: { operationId, signature } };
}

let pendingMarkOperation: PendingCreateOperation | null = null;

/** 标注内联新建：同名称/颜色重试沿用 operationId（详情同一时刻只开一个）。 */
export function resolveMarkCreateOperation(request: MarkCreateRequest): string {
  const resolved = resolveCreateOperation(pendingMarkOperation, request);
  pendingMarkOperation = resolved.pending;
  return resolved.operationId;
}

export function resetMarkCreateOperation(): void {
  pendingMarkOperation = null;
}

let pendingMarkUpdateOperation: PendingCreateOperation | null = null;

/** 标注改名/改色：同 id+同目标值重试沿用 operationId（服务端重放不再改一次）。 */
export function resolveMarkUpdateOperation(request: {
  id: string;
  name: string;
  color: string;
}): string {
  const resolved = resolveCreateOperation(pendingMarkUpdateOperation, request);
  pendingMarkUpdateOperation = resolved.pending;
  return resolved.operationId;
}

export function resetMarkUpdateOperation(): void {
  pendingMarkUpdateOperation = null;
}
