/**
 * LOCAL_SERVER_SYNC —— 形态 A 镜像的**手动**全量同步（P5-3）。
 *
 * 只做「被调即推」：读设置里的 server 地址（缺省回环 8787）→ 经
 * `createMirrorPusher` 对 `RECORD_STORES` 逐 store 整包 sync → 回逐 store 汇总。
 * 单 store 失败（读/推）不中断其余；**总失败也回 success:true**——汇总里的
 * `failed`/`outcomes` 才是真相（UI 据此展示），协议层不把「部分失败」与
 * 「调用失败」混同。自动触发（chrome.alarms / 写扩散）与 manifest 权限形态
 * 待裁决；落地后同样经本通道。
 */
import type { MediaDatabase } from '@/engine/database/models';
import { RECORD_STORES } from '@/engine/database/models';
import type { DataScheduler } from '@/engine/data-scheduler/data-scheduler';
import { settingsItems } from '@/engine/settings/items';
import { createMirrorPusher } from '@/provider/local-server/pusher';
import { errorMessage, type SendResponse } from '@/libraries/utils/error-message';
import type { LocalServerSyncResult } from '@/types';

export interface LocalServerSyncContext {
  db: Pick<MediaDatabase, 'getAll'>;
  scheduler: Pick<DataScheduler, 'schedule'>;
}

export async function handleLocalServerSync(
  ctx: LocalServerSyncContext,
  sendResponse: SendResponse,
): Promise<void> {
  try {
    const item = settingsItems().localServerUrl;
    const configured = (await item.getValue()).trim();
    // 空串按未设处理（缺省与 item fallback 单一来源，不复制字面量）
    const baseUrl = configured || item.defaultValue;

    const pusher = createMirrorPusher({
      db: ctx.db,
      scheduler: ctx.scheduler,
      stores: RECORD_STORES,
      getBaseUrl: () => baseUrl,
    });
    const summary = await pusher.pushNow();
    const data: LocalServerSyncResult = summary;
    sendResponse({ success: true, data });
  } catch (err: unknown) {
    sendResponse({ success: false, error: errorMessage(err) });
  }
}
