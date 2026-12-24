/**
 * 数据仓库分析/搜索面的线形契约（ADR-118「分析搜索业务」的唯一权威）。
 *
 * 与既有 api.ts / api-media.ts 同口径：zod 是边界形状的唯一权威；请求侧在
 * server 路由以 safeParse 校验，响应侧类型从 schema 反推（web 客户端只用类型）。
 * 本期只读：不引入新表/新权威源，全部查询落在既有 SQLite 表上。
 */
import { z } from 'zod';

export const warehouseOverviewQuerySchema = z.object({});

export const warehouseSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(256),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  /** 分页偏移；上限防「LIMIT/OFFSET 极端值」拖垮本地查询。 */
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  /** 来源过滤：all / 只要 media / 只要镜像记录。 */
  source: z.enum(['all', 'media', 'record']).default('all'),
});

export type WarehouseSearchQuery = z.infer<typeof warehouseSearchQuerySchema>;

export const warehouseEventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type WarehouseEventsQuery = z.infer<typeof warehouseEventsQuerySchema>;

/** 按媒体类型的切片：count=主体数，watched=已看数，average=均分（无评分 null）。 */
export const warehouseKindStatSchema = z.object({
  kind: z.string().min(1),
  count: z.number().int().nonnegative(),
  watched: z.number().int().nonnegative(),
  average: z.number().nullable(),
});

/** 通用「键 → 条数」切片（状态/平台）。 */
export const warehouseCountStatSchema = z.object({
  key: z.string(),
  count: z.number().int().nonnegative(),
});

/** 活动聚合的按日切片（UTC 日期；最早→最新，固定 7 档）。 */
export const warehouseActivityDaySchema = z.object({
  date: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export const warehouseRatingStatSchema = z.object({
  rating: z.number().int().min(0).max(10),
  count: z.number().int().nonnegative(),
});

export const warehouseYearStatSchema = z.object({
  year: z.number().int(),
  count: z.number().int().nonnegative(),
});

export const warehouseGenreStatSchema = z.object({
  genre: z.string().min(1),
  count: z.number().int().nonnegative(),
});

/** 高分榜条目（只读摘要；点击可走 `#media=<id>` 深链接）。 */
export const warehouseTopRatedSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  year: z.number().int().nullable(),
  rating: z.number().int().min(1).max(10),
  posterUrl: z.string().nullable(),
});

export const warehouseOverviewSchema = z.object({
  totalMedia: z.number().int().nonnegative(),
  totalRecords: z.number().int().nonnegative(),
  totalLinks: z.number().int().nonnegative(),
  totalMarks: z.number().int().nonnegative(),
  watched: z.number().int().nonnegative(),
  averageRating: z.number().nullable(),
  eventCount: z.number().int().nonnegative(),
  activity: z.array(warehouseActivityDaySchema).length(7),
  byRating: z.array(warehouseRatingStatSchema).length(11),
  byYear: z.array(warehouseYearStatSchema),
  topGenres: z.array(warehouseGenreStatSchema),
  topRated: z.array(warehouseTopRatedSchema).max(5),
  byKind: z.array(warehouseKindStatSchema),
  byStatus: z.array(warehouseCountStatSchema),
  byPlatform: z.array(warehouseCountStatSchema),
});

export type WarehouseOverview = z.infer<typeof warehouseOverviewSchema>;

export const warehouseOverviewResponseSchema = z.object({
  overview: warehouseOverviewSchema,
});

export type WarehouseOverviewResponse = z.infer<typeof warehouseOverviewResponseSchema>;

/**
 * 跨实体检索命中项。
 *
 * 两类来源的字段语义刻意分开：
 * - `media`：url=null（主体没有规范外链），posterUrl=海报，subtitle=原名；
 * - `record`：url=记录外链，posterUrl=null，subtitle=原始键（`movie::1292052`）。
 * UI 不得把 media 的 posterUrl 当外链渲染（旧实现曾把它塞进 url）。
 */
export const warehouseSearchHitSchema = z.object({
  source: z.enum(['media', 'record']),
  store: z.string().min(1),
  key: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().nullable(),
  kind: z.string().nullable(),
  url: z.string().nullable(),
  posterUrl: z.string().nullable(),
  status: z.number().int().min(0).max(3),
  rating: z.number().int().min(0).max(10),
  updatedAt: z.string().min(1),
});

export type WarehouseSearchHit = z.infer<typeof warehouseSearchHitSchema>;

export const warehouseSearchResponseSchema = z.object({
  hits: z.array(warehouseSearchHitSchema),
  /** 当前 offset+limit 之后是否还有命中（前端「加载更多」的唯一判据）。 */
  hasMore: z.boolean(),
});

export type WarehouseSearchResponse = z.infer<typeof warehouseSearchResponseSchema>;

/**
 * 服务流事件（进程内有界 outbox 的 demo 形态，ADR-118）。
 * payload 是事件自带形状，按类型各自解释；不在这里建联合（新增流不改本契约）。
 */
export const warehouseFlowEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  at: z.string().min(1),
  payload: z.unknown(),
});

export type WarehouseFlowEvent = z.infer<typeof warehouseFlowEventSchema>;

export const warehouseEventsResponseSchema = z.object({
  events: z.array(warehouseFlowEventSchema),
  total: z.number().int().nonnegative(),
});

export type WarehouseEventsResponse = z.infer<typeof warehouseEventsResponseSchema>;

/** `GET /api/warehouse/audit`：只读完整性审计（ADR-129）。 */
export const warehouseAuditQuerySchema = z.object({
  /** 1 = PRAGMA integrity_check；省略/0 = quick_check。 */
  deep: z.enum(['0', '1']).optional(),
});

export type WarehouseAuditQuery = z.infer<typeof warehouseAuditQuerySchema>;

export const warehouseAuditSchema = z.object({
  schemaVersion: z.number().int().nonnegative(),
  integrity: z.string().min(1),
  foreignKeys: z.object({
    checked: z.boolean(),
    violations: z.number().int().nonnegative(),
  }),
  media: z.object({
    total: z.number().int().nonnegative(),
    missingTitle: z.number().int().nonnegative(),
    missingLinks: z.number().int().nonnegative(),
    orphanLinks: z.number().int().nonnegative(),
    outOfRangeYear: z.number().int().nonnegative(),
    outOfRangeRuntime: z.number().int().nonnegative(),
  }),
  marks: z.object({
    total: z.number().int().nonnegative(),
    orphanLinks: z.number().int().nonnegative(),
  }),
  records: z.object({
    tables: z.number().int().nonnegative(),
    rows: z.number().int().nonnegative(),
    invalidStatus: z.number().int().nonnegative(),
    invalidRating: z.number().int().nonnegative(),
  }),
  events: z.object({
    total: z.number().int().nonnegative(),
    oldestAt: z.string().nullable(),
  }),
});

export type WarehouseAudit = z.infer<typeof warehouseAuditSchema>;

export const warehouseAuditResponseSchema = z.object({
  audit: warehouseAuditSchema,
});

export type WarehouseAuditResponse = z.infer<typeof warehouseAuditResponseSchema>;

/** `POST /api/warehouse/audit/cleanup`：显式确认后清理孤儿 mark_links。 */
export const warehouseAuditCleanupRequestSchema = z.object({
  confirm: z.literal(true),
});

export interface WarehouseAuditCleanupResponse {
  deletedMarkLinks: number;
  deletedProviderLinks: number;
}
