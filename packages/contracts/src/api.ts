/**
 * HTTP API 契约（本地 server 的边界形状与校验，ADR-028 D1/D2）。
 *
 * 归属 contracts 的理由（plan §4.2：API 请求/响应形状 + 外部供给数据的校验
 * schema）。扩展不消费本模块（`./*` 子路径导出，不进扩展 bundle）；server 与
 * 未来 Web 客户端共用。
 *
 * 形态 A 推送链路：扩展 → `POST /api/ingest/records`（JSON 批）；只读查询走 GET。
 * 纪律：形状闸在边界（本文件），深度归一看数由消费方复用既有归一器负责。
 *
 * 存储粒度（2026-10-11 设计裁定）：SQLite 按「平台×媒体类型」**一类型一表**
 * （如 `douban_movie`、`imdb_tv`），而非按平台一表。**写入线保持扩展存量形状**
 * （`store: '<provider>_records'`，键 `'{type}::{providerId}'`），server 端按键前缀
 * 派生目标表；**查询/列举面以表名寻址**（`/api/stores` 列举的即表名）。
 */
import { z } from 'zod';
import type { StoreRecordSnapshot } from './data';

/** StoreRecord 快照的线上形态（legacy 字段可缺；数值范围与 app 归一器同口径）。 */
export const recordSnapshotSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  /**
   * 记录地址：只允许 http(s)（与扩展侧 safeHref 同口径）。
   * 防 `javascript:`/`data:` 等可执行 scheme 通过 ingest 落库、再被 UI 绑进 `<a href>`。
   */
  url: z
    .string()
    .trim()
    .min(1)
    .refine((value) => /^https?:\/\//i.test(value), {
      message: 'record url must be http(s)://',
    }),
  status: z.number().int().min(0).max(3),
  /** 评分：**整数 0–10**（0 = 未评分；2026-10-11 设计裁定，原 0.5 步长退役）。 */
  rating: z.number().int().min(0).max(10),
  comment: z.string().optional(),
  updatedAt: z.string().min(1),
  linkedIds: z.record(z.string(), z.string()),
  primaryPlatform: z.string().min(1).max(64).optional(),
  sources: z
    .record(
      z.string(),
      z.object({
        source: z.string().min(1),
        at: z.string().min(1),
        manual: z.boolean().optional(),
      }),
    )
    .optional(),
  schemaVersion: z.number().int().optional(),
  recordVersion: z.number().int().optional(),
});

/** upsert 单请求批上限（与推送链路的增量分批对齐）。 */
export const UPSERT_MAX_ENTRIES = 1000;
/**
 * sync 单请求上限。sync 语义 = 该 store 的权威全集，**必须一次请求发完**
 * （分批发会在批间互相删除：后批的「缺失键」恰是前批刚写入的键）；
 * 故 sync 天然不可分页 —— 50k 是「单 store 全量」的宽裕上界。
 */
export const SYNC_MAX_ENTRIES = 50_000;

/**
 * `POST /api/ingest/records` 请求体（批上限与推送链路分页对齐）。
 *
 * `mode` 两种写入语义（形态 A 镜像，ADR-028 D1）：
 * - `upsert`（默认，P5-2 语义）：逐条按显式键合并，**不删除**未出现的键——增量补写，
 *   可分批（≤{@link UPSERT_MAX_ENTRIES}）；
 * - `sync`：载荷视为该 store 的**权威全集**——事务内「删缺失键 + 合并出现的键」，
 *   内容未变的行不递增 recordVersion；空数组 = 清空该 store（删除传播）；
 *   单请求上限 {@link SYNC_MAX_ENTRIES}。
 * **多表派生（2026-10-11）**：每条 entry 按键前缀落 `<provider>_<type>` 表；sync 的
 * 「权威全集」覆盖该 provider 的**全部类型表**（本次未出现的类型表整体清空）。
 */
export const ingestRecordsRequestSchema = z
  .object({
    /**
     * 写入线沿用扩展存量形状：`'<provider>_records'`（如 `douban_records`）。
     * server 端按键前缀 `'{type}::…'` 派生目标表 `<provider>_<type>`（如
     * `douban_movie`）；查询/列举面才是表名（见 listRecordsQuerySchema）。
     */
    store: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9_]+_records$/, 'ingest store must look like "<provider>_records"'),
    mode: z.enum(['upsert', 'sync']).default('upsert'),
    entries: z
      .array(z.object({ key: z.string().min(1).max(256), record: recordSnapshotSchema }))
      .max(SYNC_MAX_ENTRIES),
  })
  .superRefine((value, ctx) => {
    if (value.mode !== 'upsert') return;
    if (value.entries.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'entries must contain at least 1 item unless mode is "sync"',
      });
    }
    if (value.entries.length > UPSERT_MAX_ENTRIES) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message:
          `upsert batches are limited to ${UPSERT_MAX_ENTRIES} entries; ` +
          'use mode "sync" to push a full-store snapshot',
      });
    }
  });

export type IngestRecordsRequest = z.infer<typeof ingestRecordsRequestSchema>;

/** `GET /api/records` 查询参数（coerce：query string 全是字符串）。 */
export const listRecordsQuerySchema = z.object({
  /** 平台×类型表名（如 `douban_movie`）——查询面以表寻址。 */
  store: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_]+$/, 'store must be a lowercase table name like "douban_movie"'),
  status: z.coerce.number().int().min(0).max(3).optional(),
  /** 子串搜索：对 key / url / comment 三者做 LIKE（% _ \ 转义后按字面匹配）。 */
  q: z.string().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListRecordsQuery = z.infer<typeof listRecordsQuerySchema>;

// ==================== 响应形状（Web/MCP 消费的线形单一权威） ====================

/** `GET /health` 响应。 */
export interface HealthResponse {
  ok: boolean;
  schemaVersion: number;
  /** 幂等登记表行数（观测保留窗口清理是否生效；不含业务数据）。 */
  operations: {
    media: number;
    marks: number;
  };
}

/** `GET /api/server-info` 响应：只读运行时配置（本地诊断用）。 */
export interface ServerInfoResponse {
  schemaVersion: number;
  limits: {
    mediaBodyMaxBytes: number;
    markBodyMaxBytes: number;
  };
  operationRetentionDays: number;
  /** 迁移前备份保留份数（0/缺席表示不清理）。 */
  backupKeepCount: number;
  /**
   * 启动时数据库完整性检查的**实际结果**（不只暴露配置项）。
   *
   * 为什么不只是「配置模式」：配置写着 `full` 不代表真的跑过——库可能是 `:memory:`、
   * 或将来某条早退路径跳过了它。运维/诊断需要知道「这次启动到底验没验、花了多久」。
   */
  integrity: {
    mode: 'off' | 'quick' | 'full';
    /** true = 本次启动没有执行检查（:memory: 库或 mode=off）。 */
    skipped: boolean;
    /** 检查耗时（ms）；skipped 时为 0。 */
    elapsedMs: number;
  };
}

/** `GET /api/stores` 单项：镜像中某 store 的行数。 */
export interface StoreSummary {
  store: string;
  count: number;
}

/** `GET /api/stores` 响应（Web 的库导航数据源）。 */
export interface StoresResponse {
  stores: StoreSummary[];
}

/** `GET /api/records` 响应（record 为归一化快照）。 */
export interface ListRecordsResponse {
  entries: Array<{ key: string; record: StoreRecordSnapshot }>;
  /**
   * 当前查询条件下的**总条数**（含 status/q 过滤，不含 limit/offset）。
   * 分页与「N 条」文案以它为准 —— 只用 entries.length 会把「本页 50 条」误当成总数。
   * 旧 server 不返回时消费方回退 entries.length。
   */
  total: number;
}

/** `GET /api/records/{store}/{key}` 响应（key 为 URL 路径参数，已解码）。 */
export interface GetRecordResponse {
  key: string;
  record: StoreRecordSnapshot;
}
