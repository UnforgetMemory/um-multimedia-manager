/**
 * 电影模块 API 客户端（ADR-031/032；线形类型全部取自 `@umm/contracts` 单一权威）。
 *
 * 与 `../api.ts`（记录镜像线只读）分开：media/marks 线是**可写**的（ADR-032 D2
 * server 编辑侧权威）——createMedia/updateMedia/setMediaMarks/marks CRUD。
 * 取数走同源相对路径（dev/preview 由 vite proxy 转发）；`createMoviesApi(base)`
 * 供测试注入。409 冲突携带服务端现值（MediaConflictResponse），由 UI 呈现。
 */
import type {
  ListMediaQuery,
  MediaCreateRequest,
  MediaEntryResponse,
  MediaListResponse,
  MediaUpdateRequest,
} from '@umm/contracts/api-media';
import { fetchWithTimeout, READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../http-timeout';
import type {
  MarkCreateRequest,
  MarkDef,
  MarkDeleteResponse,
  MarkSummary,
  MarkUpdateRequest,
  MarksResponse,
  MediaMarksResponse,
} from '@umm/contracts/api-marks';

export interface MoviesApi {
  fetchMedia(query: Partial<ListMediaQuery>): Promise<MediaListResponse>;
  fetchMediaDetail(id: string): Promise<MediaEntryResponse>;
  createMedia(input: MediaCreateRequest): Promise<MediaEntryResponse>;
  updateMedia(id: string, input: MediaUpdateRequest): Promise<MediaEntryResponse>;
  deleteMedia(id: string, expectedVersion: number): Promise<void>;
  fetchMarks(): Promise<MarksResponse>;
  createMark(input: MarkCreateRequest): Promise<{ mark: MarkDef }>;
  updateMark(id: string, input: MarkUpdateRequest): Promise<{ mark: MarkDef }>;
  deleteMark(id: string): Promise<MarkDeleteResponse>;
  setMediaMarks(id: string, markIds: readonly string[]): Promise<MediaMarksResponse>;
}

/** 非 2xx HTTP 错误（带状态码与可选 detail）；409 另见 MediaConflictError。 */
export class ApiHttpError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail = '') {
    super(`HTTP ${status}${detail}`);
    this.name = 'ApiHttpError';
    this.status = status;
    this.detail = detail;
  }
}

/** 409 冲突（CAS）：携带服务端当前条目，供前端对照/重试。 */
export class MediaConflictError extends Error {
  readonly current: MediaEntryResponse;

  constructor(current: MediaEntryResponse) {
    super('media version conflict');
    this.name = 'MediaConflictError';
    this.current = current;
  }
}

export function createMoviesApi(base = ''): MoviesApi {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    // 写请求（有 method/body）用更紧的超时预算：用户要尽快知道失败。
    const isWrite = init?.method !== undefined && init.method !== 'GET';
    const response = await fetchWithTimeout(
      `${base}${path}`,
      init ?? {},
      isWrite ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS,
    );
    if (response.status === 409) {
      const body = (await response.json()) as { current: MediaEntryResponse };
      throw new MediaConflictError(body.current);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    if (!response.ok) {
      let detail = '';
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) detail = `: ${body.error}`;
      } catch {
        /* 非 JSON 错误体——保留状态码 */
      }
      throw new ApiHttpError(response.status, detail);
    }
    return (await response.json()) as T;
  }

  const json = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    fetchMedia: (query) => {
      const params = new URLSearchParams({
        limit: String(query.limit ?? 100),
        offset: String(query.offset ?? 0),
      });
      if (query.kind) params.set('kind', query.kind);
      if (query.status !== undefined) params.set('status', String(query.status));
      if (query.q) params.set('q', query.q);
      if (query.sort) params.set('sort', query.sort);
      // 筛选一律走服务端（分页与过滤同层）：客户端过滤已加载页会漏掉未加载命中项。
      if (query.markIds && query.markIds.length > 0) params.set('markIds', query.markIds.join(','));
      if (query.genres && query.genres.length > 0) params.set('genres', query.genres.join(','));
      if (query.minRating !== undefined && query.minRating > 0) {
        params.set('minRating', String(query.minRating));
      }
      if (query.platform !== undefined) params.set('platform', query.platform);
      if (query.year !== undefined) params.set('year', String(query.year));
      if (query.decade !== undefined) params.set('decade', String(query.decade));
      return request<MediaListResponse>(`/api/media?${params.toString()}`);
    },
    fetchMediaDetail: (id) => request<MediaEntryResponse>(`/api/media/${encodeURIComponent(id)}`),
    createMedia: (input) => request<MediaEntryResponse>('/api/media', json(input)),
    updateMedia: (id, input) =>
      request<MediaEntryResponse>(`/api/media/${encodeURIComponent(id)}`, {
        ...json(input),
        method: 'PATCH',
      }),
    deleteMedia: (id, expectedVersion) =>
      request<void>(
        `/api/media/${encodeURIComponent(id)}?expectedVersion=${String(expectedVersion)}`,
        { method: 'DELETE' },
      ),
    fetchMarks: () => request<MarksResponse>('/api/marks'),
    createMark: (input) => request<{ mark: MarkDef }>('/api/marks', json(input)),
    updateMark: (id, input) =>
      request<{ mark: MarkDef }>(`/api/marks/${encodeURIComponent(id)}`, {
        ...json(input),
        method: 'PATCH',
      }),
    deleteMark: (id) =>
      request<MarkDeleteResponse>(`/api/marks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    setMediaMarks: (id, markIds) =>
      request<MediaMarksResponse>(`/api/media/${encodeURIComponent(id)}/marks`, {
        ...json({ markIds }),
        method: 'PUT',
      }),
  };
}

export type { MarkSummary };
