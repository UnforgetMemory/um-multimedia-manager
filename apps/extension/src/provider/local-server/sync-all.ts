/**
 * 形态 A 镜像「全量推送」核心（ADR-028 D1；P5-3 编排的中枢，裁决无关件）。
 *
 * 职责：对给定 store 列表，逐个「读权威全集（注入的 readAll）→ 整包 sync 推送
 * （{@link pushStoreSync}）」，并汇总结果。
 *
 * 读边界口径：extension 的 DB 读路径返回**归一化快照**（`normalizeStoreRecord`
 * 产出普通对象，`@/types` 的 `StoreRecord` 别名即此形状）——readAll 直接给快照，
 * 载荷无需再映射（写侧才用领域实例）。
 *
 * **不含**触发策略、设置读取与权限（chrome.alarms / 选项页手动按钮 / URL 来源
 * 由 P5-3 编排层注入）；单 store 失败（读或推）不中断其余 store，逐个在 outcomes
 * 里标记错误，重试策略归调用方。空 store 会被推送（空集 = 清空镜像，删除传播）。
 */
import type { StoreRecordSnapshot } from '@/types';
import { pushStoreSync, type PushStoreSyncResult } from './client';

export interface MirrorSyncDeps {
  /** 要镜像的 store（物理名，如 `douban_records`；当前口径 = RECORD_STORES）。 */
  stores: readonly string[];
  /** server 根地址。 */
  baseUrl: string;
  /** SW 侧读路径注入（经 scheduler/DB 的实现由编排层提供；返回归一化快照）。 */
  readAll: (store: string) => Promise<Array<{ key: string; record: StoreRecordSnapshot }>>;
  /** 测试注入点；默认全局 fetch。 */
  fetchImpl?: typeof fetch;
}

export type MirrorSyncStoreOutcome =
  | { store: string; ok: true; entries: number; result: PushStoreSyncResult }
  | { store: string; ok: false; error: string };

export interface MirrorSyncSummary {
  stores: number;
  pushed: number;
  failed: number;
  accepted: number;
  removed: number;
  outcomes: MirrorSyncStoreOutcome[];
}

export async function runMirrorSync(deps: MirrorSyncDeps): Promise<MirrorSyncSummary> {
  const outcomes: MirrorSyncStoreOutcome[] = [];
  let pushed = 0;
  let failed = 0;
  let accepted = 0;
  let removed = 0;

  for (const store of deps.stores) {
    try {
      const entries = await deps.readAll(store);
      const result = await pushStoreSync({
        baseUrl: deps.baseUrl,
        store,
        entries,
        fetchImpl: deps.fetchImpl,
      });
      pushed += 1;
      accepted += result.accepted;
      removed += result.removed;
      outcomes.push({ store, ok: true, entries: entries.length, result });
    } catch (error) {
      failed += 1;
      outcomes.push({
        store,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { stores: deps.stores.length, pushed, failed, accepted, removed, outcomes };
}
