/**
 * 本地 server 推送传输层（形态 A 镜像，ADR-028 D1；扩展侧）。
 *
 * 职责单一：把「一个 store 的权威全集」按 sync 语义推给 `POST /api/ingest/records`，
 * 并归一化结果与错误。**不含**触发策略、记录读取（调用方经 dbGetAll 取数）、设置与
 * 权限——那些是 P5-3 编排层的职责（触发/权限形态待裁决）。
 *
 * 语义约束（见 `@umm/contracts/api` 的 ingestRecordsRequestSchema）：
 * sync 是**整包一次请求**（服务端删缺失键），**不可分批**——分批发会在批间互相删除。
 */
import type { StoreRecordSnapshot } from '@/types';

/** 单次 sync 推送超时（回环 + 大包体的宽裕上界；超时即抛，重试策略归编排层）。 */
const DEFAULT_TIMEOUT_MS = 10_000;

export interface PushStoreSyncOptions {
  /** server 根地址（如 `http://127.0.0.1:8787`；尾斜杠会被归一）。 */
  baseUrl: string;
  /** store 名（服务端不做归一，须与库内物理名一致，如 `douban_records`）。 */
  store: string;
  /** 该 store 的权威全集（≤ SYNC_MAX_ENTRIES，整包不拆）。 */
  entries: ReadonlyArray<{ key: string; record: StoreRecordSnapshot }>;
  /** 测试注入点；默认全局 fetch。 */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface PushStoreSyncResult {
  accepted: number;
  removed: number;
}

export async function pushStoreSync(options: PushStoreSyncOptions): Promise<PushStoreSyncResult> {
  const { baseUrl, store, entries, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const url = `${baseUrl.replace(/\/+$/, '')}/api/ingest/records`;

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ store, mode: 'sync', entries }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(
      `local-server ingest failed: HTTP ${response.status}${await errorDetail(response)}`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error('local-server ingest returned a non-JSON response body');
  }
  const result = body as { accepted?: unknown; removed?: unknown };
  if (typeof result.accepted !== 'number' || typeof result.removed !== 'number') {
    throw new Error('local-server ingest returned an unexpected response body');
  }
  return { accepted: result.accepted, removed: result.removed };
}

/** 从错误响应体里提取服务端消息（非 JSON 或结构不符时留空，不掩盖状态码）。 */
async function errorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === 'string' ? `: ${body.error}` : '';
  } catch {
    return '';
  }
}
