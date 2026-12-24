/**
 * UMM MCP 服务（只读；Phase 8）——把本地 server 的只读 HTTP 面包装为 MCP 工具。
 *
 * 「构建在应用操作之上」（计划 §14 Phase 8）：所有工具经 `@umm/contracts/api`
 * 线形打 HTTP，**不触任何数据库实现**；本地权限模型 = stdio（由用户自己的 MCP
 * 客户端启动继承进程权限）+ 回环 HTTP 端点，无网络暴露面。
 * 错误语义：HTTP 非 2xx 转 `isError` 工具结果（消息带状态码与远端 error 文本）。
 */
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { GetRecordResponse, ListRecordsResponse, StoresResponse } from '@umm/contracts/api';
import type {
  MediaDetailResponse,
  MediaFacetsResponse,
  MediaListResponse,
} from '@umm/contracts/api-media';
import type { MarksResponse } from '@umm/contracts/api-marks';
import type {
  WarehouseAuditResponse,
  WarehouseEventsResponse,
  WarehouseOverviewResponse,
  WarehouseSearchResponse,
} from '@umm/contracts/api-warehouse';
import type { MediaBackupResponse } from '@umm/contracts/api-media';

export interface UmmMcpOptions {
  /** 本地 server 根地址（默认回环 8787）。 */
  baseUrl?: string;
  /** 测试注入点。 */
  fetchImpl?: typeof fetch;
}

const recordShape = z.record(z.string(), z.unknown());

export function createUmmMcpServer(options: UmmMcpOptions = {}): McpServer {
  const baseUrl = (options.baseUrl ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function getJson<T>(path: string): Promise<T> {
    // 只读工具也要有超时：server 卡住时 MCP 调用不能永久挂起（客户端会一直等）。
    const response = await fetchImpl(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(15_000),
    });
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

  const server = new McpServer({ name: 'umm-local', version: '0.1.0' });

  server.registerTool(
    'list_stores',
    {
      title: 'List stores',
      description: '列出本地镜像中的所有「平台×类型」库（store 形如 douban_movie）及其记录数',
      inputSchema: z.object({}),
      outputSchema: z.object({
        stores: z.array(z.object({ store: z.string(), count: z.number() })),
      }),
    },
    async () => {
      const data = await getJson<StoresResponse>('/api/stores');
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'search_records',
    {
      title: 'Search records',
      description:
        '按「平台×类型」表查询记录（store 形如 douban_movie；可选状态过滤与 key/url/comment 子串搜索，分页；limit ≤ 500）',
      inputSchema: z.object({
        store: z.string().min(1).max(64),
        status: z.number().int().min(0).max(3).optional(),
        q: z.string().max(256).optional(),
        limit: z.number().int().min(1).max(500).default(100),
        offset: z.number().int().min(0).default(0),
      }),
      outputSchema: z.object({
        entries: z.array(z.object({ key: z.string(), record: recordShape })),
        /** 当前查询条件下的总条数（含 status/q 过滤）：MCP 消费方据此判断是否还有下一页。 */
        total: z.number(),
      }),
    },
    async ({ store, status, q, limit, offset }) => {
      const params = new URLSearchParams({
        store,
        limit: String(limit),
        offset: String(offset),
      });
      if (status !== undefined) params.set('status', String(status));
      if (q !== undefined && q !== '') params.set('q', q);
      const data = await getJson<ListRecordsResponse>(`/api/records?${params.toString()}`);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_record',
    {
      title: 'Get record',
      description: '按表名与记录键读取单条记录（store 形如 douban_movie，键如 movie::1292052）',
      inputSchema: z.object({
        store: z.string().min(1).max(64),
        key: z.string().min(1).max(256),
      }),
      outputSchema: z.object({ key: z.string(), record: recordShape }),
    },
    async ({ store, key }) => {
      const data = await getJson<GetRecordResponse>(
        `/api/records/${encodeURIComponent(store)}/${encodeURIComponent(key)}`,
      );
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'list_media',
    {
      title: 'List media',
      description:
        '查询本地媒体库（ADR-031 主体面：电影/剧集/音乐/书/游戏/商品；可按类型、状态、标题、标注、题材/评分过滤，分页）。' +
        '**注意：剧集的 seasons 是摘要形状**（每季只给 number/episodeCount/totalEpisodes/watchedEpisodes，' +
        '不含逐集明细，且 media.seasonsOmitted=true）——需要分集明细请用 get_media，不要基于 list_media 判断单集。',
      inputSchema: z.object({
        kind: z
          .enum(['movie', 'tv', 'music', 'book', 'game', 'product'])
          .optional()
          .describe('媒体类型；缺省 = 全部类型'),
        status: z.number().int().min(0).max(3).optional(),
        q: z.string().max(256).optional().describe('title / originalTitle 子串'),
        markIds: z
          .array(z.string().min(1).max(64))
          .max(64)
          .optional()
          .describe('标注 id 过滤（OR：命中任一标注即保留）'),
        genres: z
          .array(z.string().min(1).max(64))
          .max(20)
          .optional()
          .describe('题材/流派/分类过滤（OR）'),
        minRating: z
          .number()
          .int()
          .min(0)
          .max(10)
          .optional()
          .describe('评分下限（含）；0/缺省 = 不限'),
        platform: z.string().min(1).max(64).optional().describe('provider 平台过滤'),
        year: z.number().int().min(1800).max(2200).optional().describe('精确年份'),
        decade: z
          .number()
          .int()
          .min(1800)
          .max(2200)
          .refine((value) => value % 10 === 0)
          .optional()
          .describe('十年区间起点，例如 2010'),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      outputSchema: z.object({
        entries: z.array(
          z.object({
            media: recordShape,
            links: z.array(recordShape),
            marks: z.array(recordShape),
          }),
        ),
        total: z.number(),
        /** 全库统计（忽略筛选）：消费方可据此判断媒体库规模。 */
        stats: recordShape,
      }),
    },
    async ({
      kind,
      status,
      q,
      markIds,
      genres,
      minRating,
      platform,
      year,
      decade,
      limit,
      offset,
    }) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (kind !== undefined) params.set('kind', kind);
      if (status !== undefined) params.set('status', String(status));
      if (q !== undefined && q !== '') params.set('q', q);
      // 与服务端筛选参数同口径（逗号分隔）；空数组视为不过滤。
      if (markIds !== undefined && markIds.length > 0) params.set('markIds', markIds.join(','));
      if (genres !== undefined && genres.length > 0) params.set('genres', genres.join(','));
      if (minRating !== undefined && minRating > 0) params.set('minRating', String(minRating));
      if (platform !== undefined) params.set('platform', platform);
      if (year !== undefined) params.set('year', String(year));
      if (decade !== undefined) params.set('decade', String(decade));
      const data = await getJson<MediaListResponse>(`/api/media?${params.toString()}`);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_media_facets',
    {
      title: 'Get media facets',
      description:
        '读取媒体筛选 facets（题材/年份/provider 平台及计数），可按媒体类型收窄；全库聚合，不返回媒体明细。',
      inputSchema: z.object({
        kind: z
          .enum(['movie', 'tv', 'music', 'book', 'game', 'product'])
          .optional()
          .describe('媒体类型；缺省 = 全部类型'),
      }),
      outputSchema: z.object({
        genres: z.array(recordShape),
        years: z.array(recordShape),
        platforms: z.array(recordShape),
      }),
    },
    async ({ kind }) => {
      const query = kind === undefined ? '' : `?kind=${encodeURIComponent(kind)}`;
      const data = await getJson<MediaFacetsResponse>(`/api/media/facets${query}`);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_media',
    {
      title: 'Get media',
      description: '按 id 读取单条媒体详情（含 provider 链接与标注）',
      inputSchema: z.object({ id: z.string().min(1).max(64) }),
      outputSchema: z.object({
        media: recordShape,
        links: z.array(recordShape),
        marks: z.array(recordShape),
      }),
    },
    async ({ id }) => {
      const data = await getJson<MediaDetailResponse>(`/api/media/${encodeURIComponent(id)}`);
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'list_marks',
    {
      title: 'List marks',
      description:
        '列出全部标注定义（名称/颜色/使用次数）。配合 list_media 的 markIds 过滤使用——先取 id 再筛选。',
      inputSchema: z.object({}),
      outputSchema: z.object({
        marks: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            color: z.string().optional(),
            createdAt: z.string(),
            usageCount: z.number(),
          }),
        ),
      }),
    },
    async () => {
      const data = await getJson<MarksResponse>('/api/marks');
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_warehouse_overview',
    {
      title: 'Get warehouse overview',
      description:
        '读取数据仓库概览（规模、类型/状态/平台/评分/年份/题材分布、活动、高分榜）；只读聚合，不返回明细。',
      inputSchema: z.object({}),
      outputSchema: z.object({ overview: recordShape }),
    },
    async () => {
      const data = await getJson<WarehouseOverviewResponse>('/api/warehouse/overview');
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'search_warehouse',
    {
      title: 'Search warehouse',
      description:
        '跨媒体主体与全部记录镜像表做字面搜索（q 必填；limit ≤100、offset ≤10000、source=all|media|record）。',
      inputSchema: z.object({
        q: z.string().min(1).max(256),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(10000).default(0),
        source: z.enum(['all', 'media', 'record']).default('all'),
      }),
      outputSchema: z.object({
        hits: z.array(recordShape),
        hasMore: z.boolean(),
      }),
    },
    async ({ q, limit, offset, source }) => {
      const params = new URLSearchParams({
        q,
        limit: String(limit),
        offset: String(offset),
        source,
      });
      const data = await getJson<WarehouseSearchResponse>(
        `/api/warehouse/search?${params.toString()}`,
      );
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_warehouse_audit',
    {
      title: 'Get warehouse audit',
      description:
        '运行只读完整性审计（SQLite quick_check/schema、media 缺标题/缺链接/元数据越界、mark 孤儿、记录表越界、事件规模）。不修复数据。',
      inputSchema: z.object({
        deep: z.boolean().default(false).describe('使用 SQLite integrity_check；默认 quick_check'),
      }),
      outputSchema: z.object({ audit: recordShape }),
    },
    async ({ deep }) => {
      const data = await getJson<WarehouseAuditResponse>(
        `/api/warehouse/audit${deep ? '?deep=1' : ''}`,
      );
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'get_warehouse_events',
    {
      title: 'Get warehouse events',
      description: '读取持久化服务流事件（新→旧；limit ≤50），用于诊断写入/同步链路。',
      inputSchema: z.object({ limit: z.number().int().min(1).max(50).default(8) }),
      outputSchema: z.object({ events: z.array(recordShape), total: z.number() }),
    },
    async ({ limit }) => {
      const data = await getJson<WarehouseEventsResponse>(
        `/api/warehouse/events?limit=${String(limit)}`,
      );
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  server.registerTool(
    'export_media_backup',
    {
      title: 'Export media backup',
      description:
        '读取媒体库备份（marks 定义 + media/links/markIds；formatVersion 1）。只读；导入/恢复由 Web 端完成。',
      inputSchema: z.object({}),
      outputSchema: z.object({
        formatVersion: z.number(),
        exportedAt: z.string(),
        marks: z.array(recordShape),
        media: z.array(recordShape),
      }),
    },
    async () => {
      const data = await getJson<MediaBackupResponse>('/api/media/backup');
      return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
    },
  );

  return server;
}
