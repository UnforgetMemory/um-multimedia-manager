/**
 * 数据仓库客户端（ADR-118「分析搜索业务」的 web 消费面）。
 *
 * 线形类型全部取自 `@umm/contracts/api-warehouse`（zod 单一权威）；
 * 取数走同源相对路径（dev/preview 由 vite proxy 转发，生产由 server 同源托管）。
 * `createWarehouseApi(base)` 供测试注入。
 */
import type { MediaBackupImportResult, MediaBackupResponse } from '@umm/contracts/api-media';
import type {
  WarehouseAuditCleanupResponse,
  WarehouseAuditResponse,
  WarehouseEventsResponse,
  WarehouseOverviewResponse,
  WarehouseSearchResponse,
} from '@umm/contracts/api-warehouse';
import { fetchWithTimeout, READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../http-timeout';

function defaultBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_UMM_SERVER?.replace(/\/+$/, '') ?? '';
}

export interface WarehouseApi {
  fetchOverview(): Promise<WarehouseOverviewResponse>;
  search(query: string, options?: WarehouseSearchOptions): Promise<WarehouseSearchResponse>;
  fetchEvents(limit?: number): Promise<WarehouseEventsResponse>;
  fetchAudit(options?: { deep?: boolean }): Promise<WarehouseAuditResponse>;
  importBackup(backup: MediaBackupResponse): Promise<MediaBackupImportResult>;
  cleanupAuditOrphans(): Promise<WarehouseAuditCleanupResponse>;
  exportBackup(): Promise<MediaBackupResponse>;
}

export interface WarehouseSearchOptions {
  limit?: number;
  offset?: number;
  source?: 'all' | 'media' | 'record';
}

export function createWarehouseApi(base: string = defaultBase()): WarehouseApi {
  async function getJson<T>(path: string): Promise<T> {
    const response = await fetchWithTimeout(`${base}${path}`, {}, READ_TIMEOUT_MS);
    if (!response.ok) {
      let detail = '';
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) detail = `: ${body.error}`;
      } catch {
        /* 非 JSON 错误体——保留状态码 */
      }
      throw new Error(`HTTP ${response.status}${detail}`);
    }
    return (await response.json()) as T;
  }

  async function postJson<T>(path: string, body: unknown): Promise<T> {
    const response = await fetchWithTimeout(
      `${base}${path}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      WRITE_TIMEOUT_MS,
    );
    if (!response.ok) {
      let detail = '';
      try {
        const errorBody = (await response.json()) as { error?: string };
        if (errorBody.error) detail = `: ${errorBody.error}`;
      } catch {
        /* 非 JSON 错误体——保留状态码 */
      }
      throw new Error(`HTTP ${response.status}${detail}`);
    }
    return (await response.json()) as T;
  }

  return {
    fetchOverview: () => getJson<WarehouseOverviewResponse>('/api/warehouse/overview'),
    search: (query, options = {}) => {
      const limit = options.limit ?? 30;
      const params = new URLSearchParams({ q: query });
      if (limit !== 30) params.set('limit', String(limit));
      if (options.offset !== undefined && options.offset > 0) {
        params.set('offset', String(options.offset));
      }
      if (options.source !== undefined && options.source !== 'all') {
        params.set('source', options.source);
      }
      return getJson<WarehouseSearchResponse>(`/api/warehouse/search?${params.toString()}`);
    },
    fetchEvents: (limit = 8) => {
      const params = new URLSearchParams({ limit: String(limit) });
      return getJson<WarehouseEventsResponse>(`/api/warehouse/events?${params.toString()}`);
    },
    fetchAudit: (options = {}) =>
      getJson<WarehouseAuditResponse>(`/api/warehouse/audit${options.deep ? '?deep=1' : ''}`),
    importBackup: (backup) => postJson<MediaBackupImportResult>('/api/media/backup/import', backup),
    cleanupAuditOrphans: () =>
      postJson<WarehouseAuditCleanupResponse>('/api/warehouse/audit/cleanup', { confirm: true }),
    exportBackup: () => getJson<MediaBackupResponse>('/api/media/backup'),
  };
}

export const warehouseApi = createWarehouseApi();
