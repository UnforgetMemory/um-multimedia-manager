import { expect, test } from '@playwright/test';
import { effectScope, nextTick, ref } from 'vue';
import { usePosterFailures } from '@umm/web/movies/use-poster-failures';

/**
 * 海报加载失败兜底：坏图必须回落到文字占位，而不是浏览器自带的破损图标。
 *
 * 覆盖过的地方：`PosterCard`（已有）；本轮补齐 TV 季/特别篇/分集海报与详情大海报。
 * 键用 URL（不是索引）——列表重排/换季时不会串。
 */
test('usePosterFailures：标记失败 / 查询 / 去重 / 空值不记', async () => {
  const scope = effectScope();
  const tracker = scope.run(() => usePosterFailures())!;
  await nextTick();

  expect(tracker.failed('https://x/a.jpg')).toBe(false);
  expect(tracker.count.value).toBe(0);

  tracker.markFailed('https://x/a.jpg');
  await nextTick();
  expect(tracker.failed('https://x/a.jpg')).toBe(true);
  expect(tracker.count.value).toBe(1);

  // 同一 URL 重复标记不增长
  tracker.markFailed('https://x/a.jpg');
  await nextTick();
  expect(tracker.count.value).toBe(1);

  // 另一张图互不影响
  tracker.markFailed('https://x/b.jpg');
  await nextTick();
  expect(tracker.count.value).toBe(2);
  expect(tracker.failed('https://x/a.jpg')).toBe(true);
  expect(tracker.failed('https://x/b.jpg')).toBe(true);
  expect(tracker.failed('https://x/c.jpg')).toBe(false);

  // 空值不记（无海报时不产生垃圾记录）
  tracker.markFailed(undefined);
  tracker.markFailed(null);
  tracker.markFailed('');
  await nextTick();
  expect(tracker.count.value).toBe(2);
  expect(tracker.failed(undefined)).toBe(false);
  expect(tracker.failed(null)).toBe(false);
  expect(tracker.failed('')).toBe(false);

  scope.stop();
});

test('usePosterFailures：URL 变化时不串（同一位置换海报重新尝试加载）', async () => {
  const scope = effectScope();
  const tracker = scope.run(() => usePosterFailures())!;
  await nextTick();
  tracker.markFailed('https://x/old.jpg');
  await nextTick();
  // 换了一张新海报：新 URL 未失败过 → 应当尝试加载
  expect(tracker.failed('https://x/new.jpg')).toBe(false);
  scope.stop();
});

test('usePosterFailures：入参为 ref 之外的常量也能用于模板判断', async () => {
  const scope = effectScope();
  const tracker = scope.run(() => usePosterFailures())!;
  const url = ref<string | null>('https://x/p.jpg');
  await nextTick();
  expect(tracker.failed(url.value)).toBe(false);
  tracker.markFailed(url.value);
  await nextTick();
  expect(tracker.failed(url.value)).toBe(true);
  url.value = 'https://x/q.jpg';
  await nextTick();
  expect(tracker.failed(url.value), '换 URL 后重新可加载').toBe(false);
  scope.stop();
});
