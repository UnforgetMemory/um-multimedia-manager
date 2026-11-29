import { expect, test } from '@playwright/test';
import { effectScope, nextTick, reactive, ref } from 'vue';
import { useMediaServerFilters } from '@umm/web/movies/use-media-server-filters';
import type { MediaFilters } from '@umm/web/movies/use-media-filters';

/**
 * 服务端筛选联动：标注/题材/评分变化 → 重新取数；相同筛选面不重复请求。
 * 过滤本身在 SQL（见 database/media-list-filters.spec.ts），这里只钉「触发时机」。
 */
function makeFilters(): MediaFilters {
  return reactive({
    q: '',
    status: '' as MediaFilters['status'],
    kind: 'movie' as MediaFilters['kind'],
    sort: 'updated' as MediaFilters['sort'],
    markIds: new Set<string>(),
    genres: new Set<string>(),
    minRating: '' as MediaFilters['minRating'],
  });
}

async function flush(): Promise<void> {
  await nextTick();
  await nextTick();
}

test('标注/题材/评分变化 → 触发重取；相同筛选面不重复', async () => {
  const filters = makeFilters();
  const calls = ref(0);
  const scope = effectScope();
  let api: ReturnType<typeof useMediaServerFilters> | undefined;
  scope.run(() => {
    api = useMediaServerFilters({ filters, reload: () => void (calls.value += 1) });
  });
  await flush();
  expect(calls.value, '初始不主动取数（由视图首屏负责）').toBe(0);

  // 首次加载完成后记录签名
  api?.markLoaded();
  await flush();

  filters.markIds = new Set(['mark-a']);
  await flush();
  expect(calls.value, '标注变化触发重取').toBe(1);
  api?.markLoaded();

  // 顺序不同的同一集合：签名排序后相同 → 不重取
  filters.markIds = new Set(['mark-a']);
  await flush();
  expect(calls.value).toBe(1);

  filters.genres = new Set(['科幻']);
  await flush();
  expect(calls.value, '题材变化触发重取').toBe(2);
  api?.markLoaded();

  filters.minRating = '8';
  await flush();
  expect(calls.value, '评分门槛变化触发重取').toBe(3);
  api?.markLoaded();

  filters.minRating = '';
  await flush();
  expect(calls.value).toBe(4);

  // q / status / sort 变化不由此 composable 触发（各自已有重取路径）
  filters.q = '星际';
  filters.status = '2';
  filters.sort = 'title';
  await flush();
  expect(calls.value, '服务端基础筛选不由本 composable 触发').toBe(4);

  scope.stop();
});

test('签名：多值排序无关；空筛选面稳定', async () => {
  const filters = makeFilters();
  const scope = effectScope();
  let api: ReturnType<typeof useMediaServerFilters> | undefined;
  scope.run(() => {
    api = useMediaServerFilters({ filters, reload: () => {} });
  });
  await flush();
  expect(api?.signature.value).toBe('||');

  filters.markIds = new Set(['b', 'a']);
  await flush();
  expect(api?.signature.value).toBe('a,b||');

  filters.genres = new Set(['2', '1']);
  await flush();
  expect(api?.signature.value).toBe('a,b|1,2|');

  filters.minRating = '7';
  await flush();
  expect(api?.signature.value).toBe('a,b|1,2|7');
  scope.stop();
});
