/**
 * 用户导出（只读链路，客户端组装）：整库分页拉取 → 无损 JSON 载荷。
 *
 * 为什么全量而非「当前过滤结果」：导出语义 = 数据备份/迁移，过滤视图导出会
 * 悄悄丢行；过滤态另有 UI 展示，不在此文件决策。
 * 与镜像协议的关系：entries 即 `GET /api/records` 线形（键 + 归一化快照），
 * 可直接反向喂给 `POST /api/ingest/records`（`ingestStore` 字段 + upsert/sync 模式）做等价重放：
 * 记录镜像按物理表名寻址（`douban_movie`），而 ingest 收写入线形态（`douban_records`），
 * 两者不能直接互换 —— 载荷同时给出两者，复放不再需要人工换算。
 */
import type { ListRecordsResponse } from '@umm/contracts/api';

export interface StoreExport {
  /** 物理表名（导出/文件名/查询寻址用；如 `douban_movie`）。 */
  store: string;
  /** 写入线 store（`POST /api/ingest/records` 直接可用；如 `douban_records`）。 */
  ingestStore: string;
  exportedAt: string;
  count: number;
  entries: ListRecordsResponse['entries'];
}

export const EXPORT_PAGE_SIZE = 500;

/** 逐页拉全库；页不满即停（与推送分页同一上界 500）。 */
export async function collectStoreExport(
  store: string,
  fetchPage: (offset: number) => Promise<ListRecordsResponse['entries']>,
  now: () => Date = () => new Date(),
): Promise<StoreExport> {
  const entries: ListRecordsResponse['entries'] = [];
  for (let offset = 0; ; offset += EXPORT_PAGE_SIZE) {
    const page = await fetchPage(offset);
    entries.push(...page);
    if (page.length < EXPORT_PAGE_SIZE) break;
  }
  return {
    store,
    ingestStore: replayStoreOf(store),
    exportedAt: now().toISOString(),
    count: entries.length,
    entries,
  };
}

/** 物理表名 → 写入线 store（`douban_movie` → `douban_records`）；非类型表原样返回。 */
export function replayStoreOf(store: string): string {
  return store.replace(/_(movie|tv|music|book|game)$/, '_records');
}

/** `umm-<store>-<YYYY-MM-DD>.json`（store 名做文件名安全化）。 */
export function exportFileName(store: string, isoDate: string): string {
  const safeStore = store.replace(/[^a-zA-Z0-9._-]+/g, '_');
  return `umm-${safeStore}-${isoDate.slice(0, 10)}.json`;
}
