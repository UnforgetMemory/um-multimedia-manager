/**
 * X116 — Provenance P1/P2 真环境钉子（简报 provenance-wave-brief.md）：
 * 「manual 永不被采集覆盖」穿**真 Service Worker + 真消息序列化 + 真 IndexedDB** 的端到端见证。
 *
 * 为什么需要（单测已覆盖规则矩阵之外的缺口）：handler 单测用 stub ctx/DB、
 * 直调函数；本用例走 chrome.runtime 消息 → background switch → handleDbPut →
 * applyProvenance → 真库落盘 → DB_GET 读回——钉住「载荷过真线」与 SW 接线。
 *
 * 载荷形态与 RatingTab 落盘一致：手工写 = 读旧 → 内联 manual 声明（spread 保留旧
 * sources）→ 无 origin 落库；采集写 = origin=平台。末尾附**负对照**：无 origin 的
 * 旧形态写仍是原替换语义（保护只在 origin 门控下生效，分波纪律）。
 */

import { expect, test } from './fixtures/extension-harness';
import { sendRuntimeMessage, DOUBAN_STORE, makeStoreRecord } from './fixtures/extension-harness';

const URL_1 = 'https://movie.douban.com/subject/777001/';
const KEY = 'movie::777001';

interface SourcesShape {
  sources?: Record<string, { source?: string; at?: string; manual?: boolean }>;
}

test('手工评分经真 SW 落库后不被采集写覆盖；无 origin 旧形态仍为替换语义', async ({
  extContext,
  extensionId,
}) => {
  const page = await extContext.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`, {
    waitUntil: 'domcontentloaded',
  });

  // 1) 建档：采集写（origin=douban），rating=3
  const seeded = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    origin: 'douban',
    record: makeStoreRecord(URL_1, 2, 3),
  });
  expect(seeded.success).toBe(true);

  // 2) 手工形态（与 RatingTab 一致：读旧 → spread 旧 sources + 内联 manual 声明，无 origin），rating=9
  const before = await sendRuntimeMessage(page, 'DB_GET', { storeName: DOUBAN_STORE, key: KEY });
  expect(before.success).toBe(true);
  const existingSources = (before.record as unknown as SourcesShape)?.sources ?? {};
  // 与 RatingTab 保真：单一 now 同用于 updatedAt 与 manual at；空评论写 undefined（键缺省）
  const now = new Date().toISOString();
  const manualSources = {
    ...existingSources,
    rating: { source: 'manual', at: now, manual: true },
  };
  const manualRecord: Record<string, unknown> = {
    ...makeStoreRecord(URL_1, 2, 9),
    updatedAt: now,
    sources: manualSources,
  };
  delete manualRecord.comment;
  const manualWrite = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    record: manualRecord,
  });
  expect(manualWrite.success).toBe(true);

  // 3) 采集写再来一发（origin=douban，rating=3）——manual 评分必须存活
  const collect = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    origin: 'douban',
    record: makeStoreRecord(URL_1, 2, 3),
  });
  expect(collect.success).toBe(true);

  // 4) 读回：值保留 manual 评分；manual 登记原样；非 manual 字段被采集写重新盖章
  const after = await sendRuntimeMessage(page, 'DB_GET', { storeName: DOUBAN_STORE, key: KEY });
  expect(after.success).toBe(true);
  expect(after.record?.rating, 'manual 评分被采集写覆盖').toBe(9);
  const afterSources = (after.record as unknown as SourcesShape).sources;
  expect(afterSources?.rating?.manual).toBe(true);
  expect(afterSources?.rating?.source).toBe('manual');
  expect(afterSources?.status?.source).toBe('douban');

  // 5) 负对照：无 origin 的旧形态写＝原替换语义（分波纪律：保护只在 origin 门控下生效）
  const legacy = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    record: makeStoreRecord(URL_1, 2, 1),
  });
  expect(legacy.success).toBe(true);
  const afterLegacy = await sendRuntimeMessage(page, 'DB_GET', {
    storeName: DOUBAN_STORE,
    key: KEY,
  });
  expect(afterLegacy.record?.rating, '旧形态写不再替换将破坏分波兼容承诺').toBe(1);

  await page.close();
});

test('手写备注（comment 的 manual 声明）同样守得住；非 manual 字段照覆盖', async ({
  extContext,
  extensionId,
}) => {
  const page = await extContext.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`, {
    waitUntil: 'domcontentloaded',
  });

  const seeded = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    origin: 'douban',
    record: makeStoreRecord(URL_1, 2, 3),
  });
  expect(seeded.success).toBe(true);

  // 手工：写备注并声明 comment 为 manual（RatingTab 的「评论有输入才声明」分支）
  const before = await sendRuntimeMessage(page, 'DB_GET', { storeName: DOUBAN_STORE, key: KEY });
  const existingSources = (before.record as unknown as SourcesShape)?.sources ?? {};
  const now = new Date().toISOString();
  const sources = { ...existingSources, comment: { source: 'manual', at: now, manual: true } };
  const manualWrite = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    record: { ...makeStoreRecord(URL_1, 2, 3), comment: '手记', updatedAt: now, sources },
  });
  expect(manualWrite.success).toBe(true);

  // 采集写：comment 换文案、rating 变化 —— 前者必须守住，后者照盖
  const collect = await sendRuntimeMessage(page, 'DB_PUT', {
    storeName: DOUBAN_STORE,
    key: KEY,
    origin: 'douban',
    record: { ...makeStoreRecord(URL_1, 2, 5), comment: '采集文' },
  });
  expect(collect.success).toBe(true);

  const after = await sendRuntimeMessage(page, 'DB_GET', { storeName: DOUBAN_STORE, key: KEY });
  expect(
    (after.record as unknown as { comment?: string } | null)?.comment,
    'manual 备注被采集写覆盖',
  ).toBe('手记');
  const afterSources = (after.record as unknown as SourcesShape).sources;
  expect(afterSources?.comment?.manual).toBe(true);
  expect(after.record?.rating).toBe(5);

  await page.close();
});
