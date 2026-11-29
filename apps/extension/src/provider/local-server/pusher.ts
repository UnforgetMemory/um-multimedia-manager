/**
 * 镜像推送的 SW 侧适配（P5-3；裁决无关件——不含触发、权限与设置 UI）。
 *
 * 职责：把「经 scheduler 的读路径」（与 DB_GET_ALL 同键同 TTL 的缓存口径）组装为
 * runMirrorSync 的 readAll，并在 pushNow() 时取 baseUrl（来源由编排层注入）。
 * 触发（chrome.alarms / 手动按钮）与权限/设置项属编排层，不在本模块。
 */
import type { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import type { MediaDatabase } from '@/engine/database/models';
import { runMirrorSync, type MirrorSyncSummary } from './sync-all';

export interface MirrorPusherDeps {
  db: Pick<MediaDatabase, 'getAll'>;
  scheduler: Pick<DataScheduler, 'schedule'>;
  /** 要镜像的 store（编排层注入；口径见 `RECORD_STORES`）。 */
  stores: readonly string[];
  /** server 根地址来源（编排层从设置读取）。 */
  getBaseUrl: () => string | Promise<string>;
  /** 测试注入点；默认全局 fetch。 */
  fetchImpl?: typeof fetch;
}

export interface MirrorPusher {
  pushNow(): Promise<MirrorSyncSummary>;
}

export function createMirrorPusher(deps: MirrorPusherDeps): MirrorPusher {
  const readAll = (store: string) =>
    deps.scheduler.schedule(() => deps.db.getAll(store), {
      priority: 'MEDIUM',
      storeName: store,
      cacheKey: `all:${store}`,
      cacheTTL: 5000,
    });

  return {
    async pushNow(): Promise<MirrorSyncSummary> {
      const baseUrl = await deps.getBaseUrl();
      return runMirrorSync({
        stores: deps.stores,
        baseUrl,
        readAll,
        fetchImpl: deps.fetchImpl,
      });
    },
  };
}
