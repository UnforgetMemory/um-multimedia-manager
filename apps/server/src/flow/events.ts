/**
 * 服务流事件（ADR-121：outbox 持久化到 SQLite）。
 *
 * `createApp` 传入库连接后，事件落 `flow_event` 表：进程重启仍可查询，供
 * `/api/warehouse/events` 与活动聚合使用；`prune` 在启动时清理保留窗口外的行。
 * 不传库连接时保留进程内环形缓冲——单测与轻量调用方需要无 DB 的形态。
 *
 * 注意：事件写入在业务仓储事务之外；极端崩溃可能丢事件。outbox 是观测/审计面，
 * 不是数据权威（权威仍是 media / 派生记录表），见 ADR-121「边界」。
 */
import type { SqliteDatabase } from '@umm/database/open';

export interface FlowEvent {
  readonly id: string;
  readonly type: string;
  readonly at: string;
  readonly payload: unknown;
}

/** 持久化事件的保留窗口（启动时按 at 删除更早的行）。 */
export const EVENT_RETENTION_DAYS = 30;

/** 内存形态上限（无 DB）；持久化形态由保留窗口约束，不设行数上限。 */
const MAX_MEMORY_EVENTS = 500;

/** 单次读取上限（API 的 limit 更小；这里兜住越界调用）。 */
const MAX_LIST_ENTRIES = 500;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

interface FlowEventRow {
  id: string;
  type: string;
  at: string;
  payload: string;
}

export interface EventLogOptions {
  /** 测试注入时钟：只影响新事件的 at，不改变已有行。 */
  now?: () => Date;
}

/** 解析持久化 payload；历史/手写坏行降级为原文字符串而不是让整个列表失败。 */
function parsePayload(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export class EventLog {
  private readonly memory: FlowEvent[] = [];
  private readonly db: SqliteDatabase | undefined;
  private readonly now: () => Date;
  private nextPruneAt = 0;

  constructor(db?: SqliteDatabase, options: EventLogOptions = {}) {
    this.db = db;
    this.now = options.now ?? (() => new Date());
  }

  emit(type: string, payload: unknown): FlowEvent {
    const event: FlowEvent = {
      id: globalThis.crypto.randomUUID(),
      type,
      at: this.now().toISOString(),
      payload,
    };
    if (this.db === undefined) {
      this.memory.push(event);
      if (this.memory.length > MAX_MEMORY_EVENTS) {
        this.memory.splice(0, this.memory.length - MAX_MEMORY_EVENTS);
      }
      return event;
    }
    try {
      const serialized = JSON.stringify(payload ?? null);
      this.db
        .prepare('INSERT INTO flow_event (id, type, at, payload) VALUES (?, ?, ?, ?)')
        .run(event.id, event.type, event.at, serialized);
      this.maybePrune();
    } catch (error) {
      // Audit writes must not fail the business flow; surface through the ops channel.
      console.error('[umm-server] flow event persist failed:', error);
    }
    return event;
  }

  /** 最近 limit 条，新→旧。 */
  list(limit = 50): FlowEvent[] {
    const bounded = Math.max(0, Math.min(Math.floor(limit), MAX_LIST_ENTRIES));
    // `slice(-0)` 等价 `slice(0)`（返回全部）——0 必须显式短路，见 server-flow.spec。
    if (bounded === 0) return [];
    if (this.db === undefined) return this.memory.slice(-bounded).reverse();
    const rows = this.db
      .prepare('SELECT id, type, at, payload FROM flow_event ORDER BY at DESC, seq DESC LIMIT ?')
      .all(bounded) as FlowEventRow[];
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      at: row.at,
      payload: parsePayload(row.payload),
    }));
  }

  get size(): number {
    if (this.db === undefined) return this.memory.length;
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM flow_event').get() as { n: number };
    return row.n;
  }

  /** 长时间运行的进程也要守住保留窗口：最多每小时按需清理一次。 */
  private maybePrune(): void {
    if (this.db === undefined) return;
    const nowMs = this.now().getTime();
    if (nowMs < this.nextPruneAt) return;
    this.nextPruneAt = nowMs + PRUNE_INTERVAL_MS;
    try {
      this.prune(new Date(nowMs - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString());
    } catch (error) {
      console.error('[umm-server] flow event prune failed:', error);
    }
  }

  /** 删除 at 早于 cutoff 的事件；返回删除条数（启动时调用）。 */
  prune(cutoffIso: string): number {
    if (this.db !== undefined) {
      return this.db.prepare('DELETE FROM flow_event WHERE at < ?').run(cutoffIso).changes;
    }
    const before = this.memory.length;
    for (let index = this.memory.length - 1; index >= 0; index -= 1) {
      if ((this.memory[index]?.at ?? '') < cutoffIso) this.memory.splice(index, 1);
    }
    return before - this.memory.length;
  }
}
