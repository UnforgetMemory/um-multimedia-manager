/**
 * 路由（形态 A 只读查询 + 推送 ingest；ADR-028 D1）。
 *
 * ingest 两种模式：`upsert`（默认，增量合并）/ `sync`（该 store 权威全集，
 * 删缺失键——快照式镜像的删除传播）。响应：upsert `{accepted}`；sync `{accepted, removed}`。
 *
 * 存储粒度（2026-10-11 设计裁定）：**平台×媒体类型「一类型一表」**（如 `douban_movie`）。
 * 写入线沿用扩展存量形状（store=`'<provider>_records'`、键=`'{type}::{id}'`），
 * 派生于仓储层；**查询/列举面以表名寻址**（`/api/stores` 列举的即表名）。
 *
 * 边界纪律：入参一律经 @umm/contracts/api 的形状闸（zod）；SQL 全参数化
 * （表名走 `store-tables` 白名单 + 带引号标识符）；不做业务编排（持久化经
 * @umm/database 的 repository/upsert 原语）。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ingestRecordsRequestSchema, listRecordsQuerySchema } from '@umm/contracts/api';
import {
  listMediaQuerySchema,
  mediaCreateRequestSchema,
  mediaIngestRequestSchema,
  mediaSeasonsSchema,
  mediaUpdateRequestSchema,
  seasonsAuditQuerySchema,
} from '@umm/contracts/api-media';
import {
  markCreateRequestSchema,
  markUpdateRequestSchema,
  setMediaMarksRequestSchema,
} from '@umm/contracts/api-marks';
import { CURRENT_SCHEMA_VERSION } from '@umm/database/migrations';
import { fromRow, type RecordRow } from '@umm/database/record-rows';
import { isTableName, tableForEntry } from '@umm/database/store-tables';
import {
  MediaNotFoundError,
  MediaOperationConflictError,
  MediaVersionConflictError,
  ProviderLinkConflictError,
} from '@umm/database/media-repository';
import { MarkNotFoundError, UnknownMarkError } from '@umm/application/marks-ops';
import type { SqliteDatabase } from '@umm/database/open';
import type { SqliteRecordRepository } from '@umm/database/record-repository';
import type { MediaApplicationService } from '@umm/application/media-ops';
import { toMediaEntryResponse, toMediaEntrySummary } from './media-wire';
import type { MarksApplicationService } from '@umm/application/marks-ops';
import { HttpError, markHeadOnly, readJsonBody, sendJson } from './http';
import { decodeIdSegment } from './path-decode';
import { serveWebAsset } from './static';

export interface RouteDeps {
  db: SqliteDatabase;
  repo: SqliteRecordRepository;
  /** media 应用操作层（ADR-031 D6；手工 CRUD + CAS + provenance 编排）。 */
  media: MediaApplicationService;
  /** marks 应用操作层（ADR-032 D2；定义 CRUD + 打标 set）。 */
  marks: MarksApplicationService;
  /** 静态托管根（apps/web/dist）；不存在则该分支不接管。 */
  webDir: string;
  /** 写接口体积上限（config 注入；默认见 config.ts）。 */
  limits: {
    mediaBodyMaxBytes: number;
    markBodyMaxBytes: number;
  };
  /** 运维诊断配置（只读，不含凭据/路径）。 */
  serverInfo: {
    operationRetentionDays: number;
    backupKeepCount: number;
    /** 启动时完整性检查的实际结果（见 contracts 的 ServerInfoResponse.integrity）。 */
    integrity: { mode: 'off' | 'quick' | 'full'; skipped: boolean; elapsedMs: number };
  };
}

function formatIssues(issues: Array<{ path: PropertyKey[]; message: string }>): string {
  return issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

export async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: RouteDeps,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  /**
   * HEAD 按 GET 路由，但只发头（RFC 9110）：监控探针、缓存代理、`curl -I` 都依赖它。
   * 此前路由只匹配 GET ⇒ HEAD 一律 404，连 `/health` 都探不到。
   */
  const headOnly = req.method === 'HEAD';
  /** 响应压缩协商（JSON 可达百 KB 级，见 http.ts 的 sendJson 注释）。 */
  const acceptEncoding = req.headers['accept-encoding'];
  if (headOnly) markHeadOnly(res);
  const isGet = req.method === 'GET' || headOnly;

  if (isGet && url.pathname === '/health') {
    /**
     * 健康检查**必须真的碰一下数据库**，否则库已关闭/文件级损坏时仍会报 ok
     * （X152 探针：`db.close()` 后 /health 原本返回通用 500）。
     *
     * 同时失败形态要**可读**：依赖不可用是 503（Service Unavailable）而不是 500
     * （后者语义是「服务端代码出错」），并在响应体里指出**是数据库**，附可操作建议。
     * 这样外部监控与运维不必翻服务端日志就能判断根因。
     */
    try {
      const count = (table: string): number =>
        (deps.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
      sendJson(
        res,
        200,
        {
          ok: true,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          operations: { media: count('media_operation'), marks: count('mark_operation') },
        },
        acceptEncoding,
      );
    } catch (error) {
      sendJson(
        res,
        503,
        {
          ok: false,
          db: 'error',
          error:
            '数据库不可用：' +
            (error instanceof Error ? error.message : String(error)) +
            '。请检查磁盘/权限；若库文件损坏可用 npm run db:restore 从迁移前备份恢复。',
        },
        acceptEncoding,
      );
    }
    return;
  }

  if (isGet && url.pathname === '/api/server-info') {
    sendJson(
      res,
      200,
      {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        limits: deps.limits,
        operationRetentionDays: deps.serverInfo.operationRetentionDays,
        backupKeepCount: deps.serverInfo.backupKeepCount,
        integrity: deps.serverInfo.integrity,
      },
      acceptEncoding,
    );
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/ingest/records') {
    const parsed = ingestRecordsRequestSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) {
      throw new HttpError(400, `Invalid ingest payload: ${formatIssues(parsed.error.issues)}`);
    }
    const { store, mode, entries } = parsed.data;
    // 派生闸：键必须形如 `{type}::{id}` 且目标表名合法——否则整批 400（不静默落表）。
    for (const { key } of entries) {
      if (!tableForEntry(store, key)) {
        throw new HttpError(400, `Invalid entry key (expected "{type}::{id}"): ${key}`);
      }
    }
    if (mode === 'sync') {
      const { accepted, removed } = deps.repo.syncStore(store, entries);
      sendJson(res, 200, { accepted, removed }, acceptEncoding);
      return;
    }
    let accepted = 0;
    for (const { key, record } of entries) {
      deps.repo.upsert(store, key, record);
      accepted += 1;
    }
    sendJson(res, 200, { accepted }, acceptEncoding);
    return;
  }

  if (isGet && url.pathname === '/api/stores') {
    // 列举「平台×类型」表（如 douban_movie）及行数——Web 库导航数据源。
    sendJson(res, 200, { stores: deps.repo.listTables() }, acceptEncoding);
    return;
  }

  if (isGet && url.pathname === '/api/records') {
    const parsed = listRecordsQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    const { store, status, q, limit, offset } = parsed.data;
    if (!deps.repo.hasTable(store)) {
      // 表不存在 ≡ 空库（与旧「store 无行」语义对齐，不 500）。
      sendJson(res, 200, { entries: [], total: 0 }, acceptEncoding);
      return;
    }
    const where: string[] = [];
    const params: unknown[] = [];
    if (status !== undefined) {
      where.push('status = ?');
      params.push(status);
    }
    if (q !== undefined && q !== '') {
      // 字面匹配：先转义 LIKE 元字符（% _ \），再包通配；三列任一命中即可。
      const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      where.push(
        "(key LIKE ? ESCAPE '\\' OR url LIKE ? ESCAPE '\\' OR comment LIKE ? ESCAPE '\\')",
      );
      params.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
    }
    const clause = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
    const rows = deps.db
      .prepare(`SELECT * FROM "${store}"${clause} ORDER BY key LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as RecordRow[];
    // 过滤后的总条数（不含 limit/offset）：分页与「N 条」文案的唯一依据
    const total =
      (
        deps.db.prepare(`SELECT COUNT(*) AS n FROM "${store}"${clause}`).get(...params) as
          | { n: number }
          | undefined
      )?.n ?? 0;
    sendJson(
      res,
      200,
      {
        entries: rows.map((row) => ({ key: row.key, record: fromRow(row) })),
        total,
      },
      acceptEncoding,
    );
    return;
  }

  // 单记录读取（MCP get_record / 深链详情）：/api/records/{store}/{key}
  if (isGet && url.pathname.startsWith('/api/records/')) {
    const rest = url.pathname.slice('/api/records/'.length);
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash === rest.length - 1) {
      throw new HttpError(400, 'Expected /api/records/{store}/{key}');
    }
    const decodedStore = decodeIdSegment(rest.slice(0, slash), 'store', 64);
    const decodedKey = decodeIdSegment(rest.slice(slash + 1), 'key', 256);
    if (!isTableName(decodedStore)) {
      throw new HttpError(400, 'store must be a lowercase table name like "douban_movie"');
    }
    const row = deps.repo.hasTable(decodedStore)
      ? (deps.db.prepare(`SELECT * FROM "${decodedStore}" WHERE key = ?`).get(decodedKey) as
          | RecordRow
          | undefined)
      : undefined;
    if (!row) {
      throw new HttpError(404, `Record not found: ${decodedStore}/${decodedKey}`);
    }
    sendJson(res, 200, { key: row.key, record: fromRow(row) }, acceptEncoding);
    return;
  }

  // ==================== media 主体 API（ADR-031 W-E） ====================
  // 线形契约：@umm/contracts/api-media（zod 形状闸）；业务编排：@umm/application
  // 的 MediaApplicationService（手工 CRUD + CAS 409 + provenance）。
  // 采集媒体 ingest 写入口（POST /api/ingest/media）：应用层 ingestCollected（W-D）
  // 已就绪；生产者接入后直接复用该 HTTP 端点（seasons/episodes 字段随 fields 合并）。

  if (req.method === 'POST' && url.pathname === '/api/ingest/media') {
    const parsed = mediaIngestRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.mediaBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(
        400,
        `Invalid media ingest payload: ${formatIssues(parsed.error.issues)}`,
      );
    }
    try {
      sendJson(
        res,
        200,
        deps.media.ingestCollected(parsed.data.origin, parsed.data.entries),
        acceptEncoding,
      );
    } catch (err) {
      if (err instanceof ProviderLinkConflictError) {
        throw new HttpError(409, err.message);
      }
      throw err;
    }
    return;
  }

  if (isGet && url.pathname === '/api/media/seasons-audit') {
    // 只读审计：历史行可能绕过 triggers（旧版本/外部工具），这里只报告不修复。
    // 分页扫描（默认 500 行/页，上限 2000），避免大库一次全表装载。
    const parsedQuery = seasonsAuditQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsedQuery.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsedQuery.error.issues)}`);
    }
    const { limit, offset } = parsedQuery.data;
    const totalRow = deps.db
      .prepare('SELECT COUNT(*) AS c FROM media WHERE seasons IS NOT NULL')
      .get() as { c: number };
    const total = totalRow.c;
    const rows = deps.db
      .prepare(
        'SELECT id, seasons FROM media WHERE seasons IS NOT NULL ORDER BY id LIMIT ? OFFSET ?',
      )
      .all(limit, offset) as Array<{ id: string; seasons: string }>;
    const invalid: Array<{ id: string; issue: string }> = [];
    for (const row of rows) {
      try {
        const parsedSeasons = mediaSeasonsSchema.safeParse(JSON.parse(row.seasons));
        if (!parsedSeasons.success) {
          invalid.push({
            id: row.id,
            issue: parsedSeasons.error.issues[0]?.message ?? 'invalid seasons',
          });
        }
      } catch {
        invalid.push({ id: row.id, issue: 'invalid seasons JSON' });
      }
    }
    const nextOffset = offset + rows.length < total ? offset + rows.length : null;
    sendJson(
      res,
      200,
      { total, scanned: rows.length, offset, nextOffset, invalid },
      acceptEncoding,
    );
    return;
  }

  if (isGet && url.pathname === '/api/media') {
    const parsed = listMediaQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      throw new HttpError(400, `Invalid query: ${formatIssues(parsed.error.issues)}`);
    }
    const page = deps.media.listMediaWithLinks(parsed.data);
    // Hero 统计：按当前 kind 计算（忽略 q/status 等其它筛选），保证类型页数字与墙一致。
    const statsRow = (
      parsed.data.kind
        ? deps.db
            .prepare(
              `SELECT COUNT(*) AS total,
                      COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
                      AVG(CASE WHEN rating > 0 THEN rating END) AS average
                 FROM media WHERE kind = ?`,
            )
            .get(parsed.data.kind)
        : deps.db
            .prepare(
              `SELECT COUNT(*) AS total,
                      COALESCE(SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END), 0) AS watched,
                      AVG(CASE WHEN rating > 0 THEN rating END) AS average
                 FROM media`,
            )
            .get()
    ) as { total: number; watched: number; average: number | null };
    sendJson(
      res,
      200,
      {
        // 列表瘦身：seasons 去掉逐集明细（卡片只要进度数字），详情仍全量（§116）。
        entries: page.entries.map(toMediaEntrySummary),
        total: page.total,
        stats: {
          total: statsRow.total,
          watched: statsRow.watched,
          average: statsRow.average === null ? null : Number(statsRow.average.toFixed(2)),
        },
      },
      acceptEncoding,
    );
    return;
  }

  if (isGet && url.pathname.startsWith('/api/media/')) {
    const id = decodeIdSegment(url.pathname.slice('/api/media/'.length), 'media id');
    const entry = deps.media.findMediaWithLinks(id);
    if (!entry) {
      throw new HttpError(404, `Media not found: ${id}`);
    }
    sendJson(res, 200, toMediaEntryResponse(entry), acceptEncoding);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/media') {
    const parsed = mediaCreateRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.mediaBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(400, `Invalid media payload: ${formatIssues(parsed.error.issues)}`);
    }
    if (parsed.data.operationId !== undefined) {
      const applied = deps.media.findMediaOperation(parsed.data.operationId);
      const replay = applied ? deps.media.findMediaWithLinks(applied.mediaId) : null;
      if (replay) {
        sendJson(res, 200, toMediaEntryResponse(replay), acceptEncoding);
        return;
      }
    }
    try {
      const created = deps.media.createMedia(parsed.data, new Date().toISOString());
      const entry = deps.media.findMediaWithLinks(created.id);
      if (!entry) {
        throw new HttpError(500, `Media vanished after create: ${created.id}`);
      }
      sendJson(res, 201, toMediaEntryResponse(entry), acceptEncoding);
    } catch (err) {
      // link 占用（(platform, providerId) 唯一）⇒ 409，与 CAS 冲突同语义。
      if (err instanceof ProviderLinkConflictError) {
        throw new HttpError(409, err.message);
      }
      throw err;
    }
    return;
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/media/')) {
    const id = decodeIdSegment(url.pathname.slice('/api/media/'.length), 'media id');
    const parsed = mediaUpdateRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.mediaBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(400, `Invalid media payload: ${formatIssues(parsed.error.issues)}`);
    }
    try {
      deps.media.updateMedia(id, parsed.data, new Date().toISOString());
    } catch (err) {
      if (err instanceof MediaNotFoundError) {
        throw new HttpError(404, `Media not found: ${id}`);
      }
      if (err instanceof MediaOperationConflictError) {
        throw new HttpError(409, err.message);
      }
      if (err instanceof MediaVersionConflictError) {
        // 409 携带服务端当前值，供前端对照/覆盖重试（MediaConflictResponse）。
        const current = deps.media.findMediaWithLinks(id);
        if (!current) {
          throw new HttpError(404, `Media not found: ${id}`);
        }
        sendJson(
          res,
          409,
          { error: err.message, current: toMediaEntryResponse(current) },
          acceptEncoding,
        );
        return;
      }
      throw err;
    }
    const entry = deps.media.findMediaWithLinks(id);
    if (!entry) {
      throw new HttpError(500, `Media vanished after update: ${id}`);
    }
    sendJson(res, 200, toMediaEntryResponse(entry), acceptEncoding);
    return;
  }

  // ==================== marks API（ADR-032 D2） ====================
  // 编辑侧写者 = server（Web CRUD）；采集侧 ingest 端点属 M 轨（D4，未建）。
  // 错误类来源：MarkNotFoundError/UnknownMarkError 在 application 层抛出
  // （与 media 线的 database 层错误类各随其抛出点，路由统一译状态码）。

  if (isGet && url.pathname === '/api/marks') {
    sendJson(res, 200, { marks: deps.marks.listMarks() }, acceptEncoding);
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/marks') {
    const parsed = markCreateRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.markBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(400, `Invalid mark payload: ${formatIssues(parsed.error.issues)}`);
    }
    if (parsed.data.operationId !== undefined) {
      const applied = deps.marks.findMarkOperation(parsed.data.operationId);
      const replay = applied
        ? deps.marks.listMarks().find((mark) => mark.id === applied.markId)
        : null;
      if (replay) {
        sendJson(res, 200, { mark: replay }, acceptEncoding);
        return;
      }
    }
    try {
      const mark = deps.marks.createMark(parsed.data, parsed.data.operationId);
      sendJson(res, 201, { mark }, acceptEncoding);
    } catch (err) {
      // 域 MarkDef 校验是名称/颜色规则的最终事实源——RangeError 译 400。
      if (err instanceof RangeError) {
        throw new HttpError(400, err.message);
      }
      throw err;
    }
    return;
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/marks/')) {
    const id = decodeIdSegment(url.pathname.slice('/api/marks/'.length), 'mark id');
    const parsed = markUpdateRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.markBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(400, `Invalid mark payload: ${formatIssues(parsed.error.issues)}`);
    }
    try {
      const { operationId, ...patch } = parsed.data;
      const mark = deps.marks.updateMark(id, patch, operationId);
      sendJson(res, 200, { mark }, acceptEncoding);
    } catch (err) {
      if (err instanceof MarkNotFoundError) {
        throw new HttpError(404, `Mark not found: ${id}`);
      }
      if (err instanceof RangeError) {
        throw new HttpError(400, err.message);
      }
      throw err;
    }
    return;
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/api/marks/')) {
    const id = decodeIdSegment(url.pathname.slice('/api/marks/'.length), 'mark id');
    const result = deps.marks.deleteMark(id);
    if (!result.deleted) {
      throw new HttpError(404, `Mark not found: ${id}`);
    }
    sendJson(
      res,
      200,
      { deleted: true, affectedMediaIds: result.affectedMediaIds },
      acceptEncoding,
    );
    return;
  }

  if (
    req.method === 'PUT' &&
    url.pathname.startsWith('/api/media/') &&
    url.pathname.endsWith('/marks')
  ) {
    const id = decodeIdSegment(
      url.pathname.slice('/api/media/'.length, url.pathname.length - '/marks'.length),
      'media id',
    );
    const parsed = setMediaMarksRequestSchema.safeParse(
      await readJsonBody(req, deps.limits.markBodyMaxBytes),
    );
    if (!parsed.success) {
      throw new HttpError(400, `Invalid marks payload: ${formatIssues(parsed.error.issues)}`);
    }
    try {
      const marks = deps.marks.setMediaMarks(id, parsed.data.markIds, new Date().toISOString());
      sendJson(res, 200, { marks }, acceptEncoding);
    } catch (err) {
      if (err instanceof MediaNotFoundError) {
        throw new HttpError(404, `Media not found: ${id}`);
      }
      if (err instanceof UnknownMarkError) {
        throw new HttpError(400, err.message);
      }
      throw err;
    }
    return;
  }

  // 静态托管（生产形态）：/api 与 /health 之外的 GET 交静态层；未命中由其回落 index。
  if (isGet && url.pathname !== '/health' && !url.pathname.startsWith('/api')) {
    if (
      serveWebAsset(
        deps.webDir,
        url.pathname,
        res,
        req.headers['if-none-match'],
        req.headers['accept-encoding'],
        headOnly,
        // If-Modified-Since 仅在客户端**没有**给 If-None-Match 时才参与判定
        // （RFC 9110 §13.1.3：ETag 优先）。两者都给时由 static 层忽略时间。
        req.headers['if-modified-since'],
      )
    ) {
      return;
    }
  }

  throw new HttpError(404, `Not found: ${req.method ?? 'UNKNOWN'} ${url.pathname}`);
}
