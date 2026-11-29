import { expect, test } from '@playwright/test';
import type { MediaEntryResponse } from '@umm/contracts/api-media';
import { hydrateEntry, needsDetailHydration } from '@umm/web/movies/detail-hydration';

/**
 * 详情按需补全的判据。
 *
 * §116 首版靠「tv 且有季声明集数却没 episodes」**猜**形状——会对「只有 episodeCount、
 * 本来就没有逐集明细」的剧集多发一次必然相同的请求。现在改由服务端显式标记
 * `seasonsOmitted`（列表接口置 true），启发式仅作老服务端兜底。
 */
function entry(over: {
  id?: string;
  kind?: string;
  seasons?: unknown[];
  seasonsOmitted?: boolean;
}): MediaEntryResponse {
  return {
    media: {
      id: over.id ?? 'm1',
      kind: over.kind ?? 'tv',
      seasons: over.seasons ?? [],
      ...(over.seasonsOmitted === undefined ? {} : { seasonsOmitted: over.seasonsOmitted }),
    },
    links: [],
    marks: [],
  } as unknown as MediaEntryResponse;
}

test.describe('needsDetailHydration', () => {
  test('显式标记优先：seasonsOmitted=true 一律需要补全', () => {
    // 即使 seasons 空（异常组合），标记也算数——服务端说摘要就是摘要
    expect(needsDetailHydration(entry({ seasonsOmitted: true }))).toBe(true);
    expect(
      needsDetailHydration(
        entry({ seasonsOmitted: true, seasons: [{ number: 1, episodeCount: 5 }] }),
      ),
    ).toBe(true);
  });

  test('显式标记 false：即使形状像摘要也不补全（消除误判）', () => {
    // 只有 episodeCount、真的没有逐集明细的剧集：旧实现会误判为摘要
    const noEpisodes = entry({
      seasonsOmitted: false,
      seasons: [{ number: 1, episodeCount: 12 }],
    });
    expect(needsDetailHydration(noEpisodes), '不再因形状误判').toBe(false);
  });

  test('非 tv 一律不补全（电影/音乐/书/游戏/商品没有季结构）', () => {
    for (const kind of ['movie', 'music', 'book', 'game', 'product']) {
      expect(needsDetailHydration(entry({ kind, seasonsOmitted: true })), kind).toBe(false);
    }
  });

  test('兜底启发式（老服务端无标记）：有季声明集数却没 episodes → 补全', () => {
    expect(needsDetailHydration(entry({ seasons: [{ number: 1, episodeCount: 8 }] }))).toBe(true);
    // 有 episodes 明细 → 不需要
    expect(
      needsDetailHydration(
        entry({ seasons: [{ number: 1, episodeCount: 2, episodes: [{ number: 1 }] }] }),
      ),
    ).toBe(false);
    // 空 seasons → 不需要
    expect(needsDetailHydration(entry({ seasons: [] }))).toBe(false);
    // 只有特别篇且 episodeCount=0 → 不需要
    expect(needsDetailHydration(entry({ seasons: [{ number: 0, episodeCount: 0 }] }))).toBe(false);
  });
});

test.describe('hydrateEntry', () => {
  test('需要时拉详情并回调；不需要时不发请求', async () => {
    const calls: string[] = [];
    const hydrated: MediaEntryResponse[] = [];
    const deps = {
      fetchDetail: async (id: string) => {
        calls.push(id);
        return entry({ id, seasonsOmitted: false });
      },
      selected: () => full,
      onHydrated: (next: MediaEntryResponse) => hydrated.push(next),
    };
    const full = entry({ id: 'm1', seasonsOmitted: false });

    expect(await hydrateEntry(deps, full), '不需要补全 → 不发请求').toBe(false);
    expect(calls).toEqual([]);

    const summary = entry({ id: 'm1', seasonsOmitted: true });
    expect(await hydrateEntry(deps, summary)).toBe(true);
    expect(calls).toEqual(['m1']);
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.media.seasonsOmitted).toBe(false);
  });

  test('期间用户切走：不写回（避免覆盖新选中的条目）', async () => {
    const hydrated: MediaEntryResponse[] = [];
    let current: MediaEntryResponse | null = entry({ id: 'm1', seasonsOmitted: true });
    const deps = {
      fetchDetail: async (id: string) => {
        // 模拟：请求发出后用户切到别的条目
        current = entry({ id: 'other', seasonsOmitted: false });
        return entry({ id, seasonsOmitted: false });
      },
      selected: () => current,
      onHydrated: (next: MediaEntryResponse) => hydrated.push(next),
    };
    expect(await hydrateEntry(deps, current)).toBe(true);
    expect(hydrated, '用户已切走 → 不写回').toEqual([]);
  });

  test('拉取失败：回调 onError 且不抛（详情退化为摘要视图）', async () => {
    const errors: unknown[] = [];
    const deps = {
      fetchDetail: async () => {
        throw new Error('HTTP 500');
      },
      selected: () => summary,
      onHydrated: () => {
        throw new Error('不该被调用');
      },
      onError: (error: unknown) => errors.push(error),
    };
    const summary = entry({ seasonsOmitted: true });
    await expect(hydrateEntry(deps, summary)).resolves.toBe(true);
    expect(errors).toHaveLength(1);
  });

  test('entry 为 null：不动作', async () => {
    let called = false;
    const deps = {
      fetchDetail: async () => {
        called = true;
        return entry({});
      },
      selected: () => null,
      onHydrated: () => {},
    };
    expect(await hydrateEntry(deps, null)).toBe(false);
    expect(called).toBe(false);
  });
});
