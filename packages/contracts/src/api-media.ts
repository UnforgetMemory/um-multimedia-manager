/**
 * Media API 契约（ADR-031：内容主体表 / 海报墙 / 元数据编辑 / 双锁语义）。
 *
 * 与 `./api`（记录镜像线）分开建模：media 是**新事实源**（跨平台聚合主体视图），
 * 派生 `<provider>_<type>` 记录表仍是平台侧镜像；两者只经 `media_provider_link`
 * 单向溯源关联（ADR-031 D1/D2/D3）。
 *
 * 双锁语义（ADR-031 D7，2026-10-16 用户裁决）：
 * - 字段级：手工编辑过的字段在 `sources[field].manual = true`，采集 ingest 永不覆盖；
 * - 行级：`locked = true` 时整行字段值冻结（采集 ingest 跳过，链接仍可追加）。
 *
 * 校验分层：请求形状（zod）在本文件收口；响应形状以 TS 接口表达（与 `./api` 同法）。
 */
import { z } from 'zod';
import { MEDIA_SEASONS_MAX_BYTES } from './media-seasons-limits';
import type { MarkDef } from './api-marks';

/** 与 domain `MediaTypeId` 同口径（movie/tv/music/book/game/product）。 */
export const MEDIA_KINDS = ['movie', 'tv', 'music', 'book', 'game', 'product'] as const;
export const mediaKindSchema = z.enum(MEDIA_KINDS);
export type MediaKind = z.infer<typeof mediaKindSchema>;

/** 图片地址：仅 http(s) 或 data:image（防 javascript:/相对路径注入到 `<img>`）。 */
const imageUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((s) => /^(https?:\/\/|data:image\/)/.test(s), {
    message: 'image url must be http(s):// or data:image/...',
  });

/** 可空补丁值：字段出现 = 设值（null = 清空），缺席 = 不改动。 */
const patchText = (max: number) => z.string().max(max).nullable().optional();

export const mediaEpisodeSchema = z.object({
  number: z.number().int().min(0).max(9999),
  title: z.string().min(1).max(200).optional(),
  posterUrl: imageUrlSchema.optional(),
  /** 逐集状态 0..3（未标记/想看/看过/在看）。 */
  status: z.number().int().min(0).max(3).optional(),
});
export type MediaEpisode = z.infer<typeof mediaEpisodeSchema>;

export const mediaSeasonSchema = z.object({
  /** 0 = 特别篇；1..N = 正片季。 */
  number: z.number().int().min(0).max(999),
  title: z.string().min(1).max(120).optional(),
  episodeCount: z.number().int().min(0).max(10000),
  /** 季海报（无则前端按季号 fallback）。 */
  posterUrl: imageUrlSchema.optional(),
  /** 整季状态 0..3；也可由逐集状态派生。 */
  status: z.number().int().min(0).max(3).optional(),
  /** 分集（可缺席：只有集数时前端生成占位卡）。 */
  episodes: z.array(mediaEpisodeSchema).max(1000).optional(),
});
export type MediaSeason = z.infer<typeof mediaSeasonSchema>;

/**
 * seasons **序列化字节预算**：与 server 的 media body 上限（默认 4MB）对齐——
 * 契约允许的形状必须真的能被写接口收下，否则「契约合法但必被 413」是假契约。
 *
 * 曾的真实缺口：100 季 × 200 集 × 每集 2048 字符海报 URL 的最坏组合约 44MB，
 * 远超 4MB body 上限；带真实标题/海报的常见数据约 3.0MB，仍留有余量。
 *
 * 常量定义在 `./media-seasons-limits`（无 zod 依赖）：Web 前端只取预算数字时
 * 不应把 zod 打进浏览器包（实测打包体积预算会抓到）。
 */
export { MEDIA_SEASONS_MAX_BYTES } from './media-seasons-limits';

/** UTF-8 字节数（不依赖 Buffer：契约层同跑在浏览器与 Node）。 */
function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

/**
 * 季数组的业务不变量：季号唯一（含特别篇 0）、季内集号唯一、
 * 提供了分集明细时 episodeCount 必须覆盖明细，避免「集数 < 实际明细」写坏数据；
 * 此外整体序列化体积必须落在 media body 预算内。
 */
export const mediaSeasonsSchema = z
  .array(mediaSeasonSchema)
  .max(100)
  .superRefine((seasons, ctx) => {
    const seasonNumbers = new Set<number>();
    for (const [seasonIndex, season] of seasons.entries()) {
      if (seasonNumbers.has(season.number)) {
        ctx.addIssue({
          code: 'custom',
          message: 'season numbers must be unique',
          path: [seasonIndex, 'number'],
        });
      }
      seasonNumbers.add(season.number);
      if (season.episodes === undefined) continue;
      if (season.episodes.length > season.episodeCount) {
        ctx.addIssue({
          code: 'custom',
          message: 'episodeCount must be >= episodes.length',
          path: [seasonIndex, 'episodeCount'],
        });
      }
      const episodeNumbers = new Set<number>();
      for (const [episodeIndex, episode] of season.episodes.entries()) {
        if (episodeNumbers.has(episode.number)) {
          ctx.addIssue({
            code: 'custom',
            message: 'episode numbers must be unique within a season',
            path: [seasonIndex, 'episodes', episodeIndex, 'number'],
          });
        }
        episodeNumbers.add(episode.number);
      }
    }
    const totalEpisodes = seasons.reduce((sum, item) => sum + item.episodeCount, 0);
    if (totalEpisodes > 20000) {
      ctx.addIssue({
        code: 'custom',
        message: 'total episodes per media must be <= 20000',
        path: [],
      });
    }
    // 体积预算：code unit 数的 3 倍是 UTF-8 字节上界，够小就直接放行（免去逐条编码）。
    const json = JSON.stringify(seasons);
    const upperBound = json.length * 3;
    const bytes = upperBound <= MEDIA_SEASONS_MAX_BYTES ? upperBound : utf8ByteLength(json);
    if (bytes > MEDIA_SEASONS_MAX_BYTES) {
      ctx.addIssue({
        code: 'custom',
        message: 'seasons payload exceeds the writable body budget when serialized',
        path: [],
      });
    }
  });

export const mediaFieldsSchema = z.object({
  title: z.string().min(1).max(512).optional(),
  originalTitle: z.string().min(1).max(512).optional(),
  year: z.number().int().min(1800).max(2200).optional(),
  summary: z.string().min(1).max(5000).optional(),
  posterUrl: imageUrlSchema.optional(),
  backdropUrl: imageUrlSchema.optional(),
  /** JSON 数组（存储层 TEXT；线形上是数组）。 */
  genres: z.array(z.string().min(1).max(64)).max(20).optional(),
  /** 分钟；0/缺席 = 未知。 */
  runtime: z.number().int().min(0).max(10000).optional(),
  /** 剧集季结构（number=0 特别篇）；非剧集类型应为空。 */
  seasons: mediaSeasonsSchema.optional(),
});
export type MediaFields = z.infer<typeof mediaFieldsSchema>;

export const mediaLinkInputSchema = z.object({
  /** Platform.KNOWN 成员（放宽带宽校验，归一由消费方负责）。 */
  platform: z.string().min(1).max(64),
  /** tt1375666 / 37332784 / 1292052 等平台侧标识。 */
  providerId: z.string().min(1).max(128),
  /** 溯源：派生表名（如 douban_movie）。**注意**：它不参与 kind 派生。 */
  store: z.string().min(1).max(64).optional(),
  /**
   * `'{type}::{id}'` 键（如 `movie::1292052`）。
   *
   * **必填于「新建主体」路径**：ingest 需要从它的 type 前缀派生 `kind`；缺失时若无同名
   * link 的既有主体，该条会被**静默跳过**（HTTP 仍 200，响应 `skipped` +1）。
   * 这不是错误返回而是合并语义（X153 实测踩到，先给 `store` 不给 `storeKey` 整批 skip）。
   */
  storeKey: z.string().min(1).max(256).optional(),
});
export type MediaLinkInput = z.infer<typeof mediaLinkInputSchema>;

/** 字段级来源戳（与记录线形 `sources` 同构）。 */
export const mediaSourceStampSchema = z.object({
  source: z.string().min(1),
  at: z.string().min(1),
  manual: z.boolean().optional(),
});
export type MediaSourceStamp = z.infer<typeof mediaSourceStampSchema>;

// ==================== 请求形状 ====================

/** `POST /api/media`（手工创建，全部字段登记 manual 来源）。 */
export const mediaCreateRequestSchema = mediaFieldsSchema.extend({
  kind: mediaKindSchema,
  /** 客户端幂等键：同一 operationId 重放返回已创建条目（HTTP 200）。 */
  operationId: z.string().min(8).max(128).optional(),
  status: z.number().int().min(0).max(3).optional(),
  rating: z.number().int().min(0).max(10).optional(),
  comment: z.string().max(5000).optional(),
  links: z.array(mediaLinkInputSchema).max(16).optional(),
});
export type MediaCreateRequest = z.infer<typeof mediaCreateRequestSchema>;

/**
 * `PATCH /api/media/{id}`（手工编辑；CAS 乐观锁）。
 * `expectedVersion` 不匹配 → 409（响应体含 `current` 供前端呈现冲突）。
 * 可清空字段（title/originalTitle/summary/posterUrl/backdropUrl/genres/year/runtime）
 * 以 `null` 表达；`status/rating` 以 0 表达「未设置」（与记录线同口径）。
 */
export const mediaUpdateRequestSchema = mediaFieldsSchema.extend({
  expectedVersion: z.number().int().min(0),
  /** 客户端幂等键：同一 operationId 重放不重复推进版本（服务端持久登记）。 */
  operationId: z.string().min(8).max(128).optional(),
  seasons: mediaSeasonsSchema.nullable().optional(),
  title: patchText(512),
  originalTitle: patchText(512),
  summary: patchText(5000),
  posterUrl: imageUrlSchema.nullable().optional(),
  backdropUrl: imageUrlSchema.nullable().optional(),
  genres: z.array(z.string().min(1).max(64)).max(20).nullable().optional(),
  year: z.number().int().min(1800).max(2200).nullable().optional(),
  runtime: z.number().int().min(0).max(10000).nullable().optional(),
  status: z.number().int().min(0).max(3).optional(),
  rating: z.number().int().min(0).max(10).optional(),
  comment: patchText(5000),
  locked: z.boolean().optional(),
});
export type MediaUpdateRequest = z.infer<typeof mediaUpdateRequestSchema>;

/** 逗号分隔的字符串清单（query string 无数组语法；空项被丢弃）。 */
function commaList(max: number) {
  return z
    .string()
    .max(2048)
    .optional()
    .transform((raw) =>
      raw === undefined
        ? undefined
        : raw
            .split(',')
            .map((part) => part.trim())
            .filter((part) => part !== ''),
    )
    .pipe(z.array(z.string().min(1).max(64)).max(max).optional());
}

/**
 * `GET /api/media` 查询参数（coerce：query string 全是字符串）。
 *
 * **筛选一律在服务端完成**：曾把标注/题材/评分放在客户端对「已加载页」过滤，
 * 库超过单页时会谎报「没有匹配」（命中项还在未加载页里）——用户永远找不到。
 */
export const listMediaQuerySchema = z.object({
  kind: mediaKindSchema.optional(),
  status: z.coerce.number().int().min(0).max(3).optional(),
  /** 子串搜索：title / originalTitle 两列 LIKE（% _ \ 转义后按字面匹配）。 */
  q: z.string().max(256).optional(),
  /** 标注过滤（OR 语义：命中任一标注即保留）；上限与 setMediaMarks 同口径。 */
  markIds: commaList(64),
  /** 题材/流派/分类过滤（OR 语义）。 */
  genres: commaList(20),
  /** 评分下限（含）；0/缺席 = 不限。 */
  minRating: z.coerce.number().int().min(0).max(10).optional(),
  /** provider 平台过滤（命中任一 provider link）。 */
  platform: z.string().min(1).max(64).optional(),
  /** 精确年份筛选（含）；缺席 = 不限。 */
  year: z.coerce.number().int().min(1800).max(2200).optional(),
  /** 年代起点（如 2010）；筛选 [decade, decade+10)。 */
  decade: z.coerce
    .number()
    .int()
    .min(1800)
    .max(2200)
    .refine((value) => value % 10 === 0, { message: 'decade must be a multiple of 10' })
    .optional(),
  sort: z.enum(['updated', 'title', 'rating', 'year']).default('updated'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListMediaQuery = z.infer<typeof listMediaQuerySchema>;

/** `GET /api/media/facets?kind=`：筛选面板的题材/年份计数。 */
export const mediaFacetsQuerySchema = z.object({
  kind: mediaKindSchema.optional(),
});

export interface MediaGenreFacet {
  genre: string;
  count: number;
}

export interface MediaYearFacet {
  year: number;
  count: number;
}

export interface MediaPlatformFacet {
  platform: string;
  count: number;
}

export interface MediaFacetsResponse {
  genres: MediaGenreFacet[];
  years: MediaYearFacet[];
  platforms: MediaPlatformFacet[];
}

/**
 * `DELETE /api/media/{id}` 的查询参数。
 * CAS：客户端提交读到的 recordVersion，服务端不匹配时 409（返回 current 供重试）。
 */
export const deleteMediaQuerySchema = z.object({
  expectedVersion: z.coerce.number().int().min(0),
});

export type DeleteMediaQuery = z.infer<typeof deleteMediaQuerySchema>;

/**
 * `POST /api/ingest/media`（采集线，扩展侧生产者下一波接入）。
 * 按 `origin` 登记字段来源；manual 字段与 locked 行不被覆盖（ADR-031 D3/D7）。
 */
export const mediaIngestRequestSchema = z.object({
  origin: z.string().min(1).max(64),
  entries: z
    .array(
      z.object({
        link: mediaLinkInputSchema,
        fields: mediaFieldsSchema,
        /** 采集时间戳（ISO 8601）；参与「采集间新盖旧」判定。 */
        updatedAt: z.string().min(1),
      }),
    )
    .min(1)
    .max(5000),
});
export type MediaIngestRequest = z.infer<typeof mediaIngestRequestSchema>;

// ==================== 响应形状 ====================

export interface MediaLink {
  platform: string;
  providerId: string;
  store: string | null;
  storeKey: string | null;
  updatedAt: string;
}

export interface MediaSnapshot {
  id: string;
  kind: MediaKind;
  title: string | null;
  originalTitle: string | null;
  year: number | null;
  summary: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  genres: string[];
  runtime: number | null;
  /** 剧集季结构（number=0 特别篇）；非剧集类型为空数组。 */
  seasons: MediaSeason[];
  /**
   * 该响应的 `seasons` 是**摘要形状**（去掉了逐集 `episodes`，只留季级信息）。
   *
   * 只有列表接口（`GET /api/media`）会置 true——列表页 200 条 × 完整分集明细实测
   * 可达数 MB，而卡片只需要进度数字。详情接口（`GET /api/media/{id}`）恒为 false/缺席，
   * 且是唯一可用于渲染季/集海报墙的数据源。
   *
   * 消费方（如 web 详情抽屉）看到 true 时必须先按 id 拉一次详情再渲染集级 UI。
   */
  seasonsOmitted?: boolean;
  status: number;
  rating: number;
  comment: string | null;
  locked: boolean;
  lockedAt: string | null;
  primaryPlatform: string | null;
  sources: Record<string, MediaSourceStamp> | null;
  schemaVersion: number | null;
  /** 真 CAS 乐观锁版本（media 表专属；派生表仍是 last-write-wins）。 */
  recordVersion: number;
  updatedAt: string;
}

/** 列表/详情共用条目：快照 + provider 关联 + marks 标注（按名称序）。 */
export interface MediaEntryResponse {
  media: MediaSnapshot;
  links: MediaLink[];
  marks: MarkDef[];
}

/**
 * `GET /api/media/backup`（ADR-125）：媒体库完整备份（marks 定义 + 主体/links/markIds）。
 * 只读快照；不含派生记录表与操作日志。
 */
export interface MediaBackupEntry {
  media: MediaSnapshot;
  links: MediaLink[];
  markIds: string[];
}

export interface MediaBackupResponse {
  /** 格式版本；未来不兼容变更时递增，导入端按版本拒绝。 */
  formatVersion: 1;
  /** 服务端生成时间（ISO 8601）。 */
  exportedAt: string;
  marks: MarkDef[];
  media: MediaBackupEntry[];
}

/** `POST /api/media/backup/import`：原子增量导入结果（冲突条目不写入）。 */
export interface MediaBackupImportResult {
  total: number;
  created: number;
  skipped: number;
  marksCreated: number;
}

const mediaBackupSourceStampSchema = z.object({
  source: z.string().min(1),
  at: z.string().min(1),
  manual: z.boolean().optional(),
});

const mediaBackupSnapshotSchema = z.object({
  id: z.string().min(1),
  kind: mediaKindSchema,
  title: z.string().nullable().optional(),
  originalTitle: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  summary: z.string().nullable().optional(),
  posterUrl: z.string().nullable().optional(),
  backdropUrl: z.string().nullable().optional(),
  genres: z.array(z.string()).optional(),
  runtime: z.number().int().nullable().optional(),
  seasons: mediaSeasonsSchema.optional(),
  seasonsOmitted: z.boolean().optional(),
  status: z.number().int().min(0).max(3),
  rating: z.number().int().min(0).max(10),
  comment: z.string().nullable().optional(),
  locked: z.boolean(),
  lockedAt: z.string().nullable().optional(),
  primaryPlatform: z.string().nullable().optional(),
  sources: z.record(z.string(), mediaBackupSourceStampSchema).nullable().optional(),
  schemaVersion: z.number().int().nullable().optional(),
  recordVersion: z.number().int().min(0),
  updatedAt: z.string().min(1),
});

const mediaBackupMarkSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  color: z.string().optional(),
  createdAt: z.string().min(1),
});

const mediaBackupLinkSchema = z.object({
  platform: z.string().min(1),
  providerId: z.string().min(1),
  store: z.string().nullable().optional(),
  storeKey: z.string().nullable().optional(),
  updatedAt: z.string().min(1),
});

/** 备份文件校验（导入前必须 `safeParse`；未知 formatVersion 直接拒绝）。 */
export const mediaBackupResponseSchema = z.object({
  formatVersion: z.literal(1),
  exportedAt: z.string().min(1),
  marks: z.array(mediaBackupMarkSchema),
  media: z.array(
    z.object({
      media: mediaBackupSnapshotSchema,
      links: z.array(mediaBackupLinkSchema),
      markIds: z.array(z.string()),
    }),
  ),
});

/**
 * 媒体库总量统计（**忽略任何筛选条件**：q / status / kind / marks）。
 * 电影墙 hero 摘要用它 —— 搜索「不存在」时不应该显示成「0 部影片」（那不是库的真实规模）。
 */
export interface MediaLibraryStats {
  /** 全库媒体数。 */
  total: number;
  /** 已看过（status=2）的媒体数。 */
  watched: number;
  /** 有评分媒体的平均分（无评分 → null）。 */
  average: number | null;
}

export interface MediaListResponse {
  entries: MediaEntryResponse[];
  /** 过滤后的总行数（分页与统计用）。 */
  total: number;
  /** 全库统计（不受筛选影响；hero 摘要用）。 */
  stats: MediaLibraryStats;
}

export type MediaDetailResponse = MediaEntryResponse;

/** PATCH 409 冲突响应：携带服务端当前值供前端对照/覆盖重试。 */
export interface MediaConflictResponse {
  error: string;
  current: MediaEntryResponse;
}

/** `GET /api/media/seasons-audit` 查询参数：分页扫描（`limit` 默认 500，上限 2000）。 */
export const seasonsAuditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(2000).default(500),
  offset: z.coerce.number().int().min(0).default(0),
});

/** `GET /api/media/seasons-audit`：历史 seasons 只读审计（不自动修复）。 */
export interface MediaSeasonsAuditResponse {
  /** seasons 非空的总行数（全库，用于判断是否还有下一页）。 */
  total: number;
  /** 本次扫描的行数（受 limit 限制）。 */
  scanned: number;
  /** 本次扫描的起始偏移。 */
  offset: number;
  /** 下一页偏移；`null` 表示已到末尾。 */
  nextOffset: number | null;
  invalid: Array<{ id: string; issue: string }>;
}
