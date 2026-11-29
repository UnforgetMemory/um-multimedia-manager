/**
 * 本地 server 的只读 API 客户端（线形类型全部取自 `@umm/contracts/api` 单一权威）。
 * 取数走同源相对路径——dev/preview 由 vite proxy 转发（见 vite.config.ts）；
 * 亦可用 `VITE_UMM_SERVER` 指定绝对源。`createApi(base)` 供测试注入。
 */
import type {
  HealthResponse,
  ListRecordsQuery,
  ListRecordsResponse,
  StoresResponse,
} from '@umm/contracts/api';
import { fetchWithTimeout, READ_TIMEOUT_MS } from './http-timeout';

/** vite 在构建期注入 import.meta.env；纯 Node（如单测 transform）下为 undefined。 */
function defaultBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_UMM_SERVER?.replace(/\/+$/, '') ?? '';
}

export interface UmmApi {
  fetchHealth(): Promise<HealthResponse>;
  fetchStores(): Promise<StoresResponse>;
  fetchRecords(query: ListRecordsQuery): Promise<ListRecordsResponse>;
}

export function createApi(base: string = defaultBase()): UmmApi {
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

  return {
    fetchHealth: () => getJson<HealthResponse>('/health'),
    fetchStores: () => getJson<StoresResponse>('/api/stores'),
    fetchRecords: (query) => {
      const params = new URLSearchParams({
        store: query.store,
        limit: String(query.limit),
        offset: String(query.offset),
      });
      if (query.status !== undefined) params.set('status', String(query.status));
      if (query.q !== undefined && query.q !== '') params.set('q', query.q);
      return getJson<ListRecordsResponse>(`/api/records?${params.toString()}`);
    },
  };
}

export const api = createApi();
