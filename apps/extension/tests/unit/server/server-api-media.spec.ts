import { test, expect } from '@playwright/test';
import {
  deleteMark,
  patchMark,
  patchMedia,
  postMark,
  postMedia,
  putMediaMarks,
  shutdown,
  start,
} from '../../helpers/server-api-fixtures';

/**
 * media + marks HTTP 面（ADR-031 W-E / ADR-032 MD-2）。
 *
 * 与 `server-api.spec.ts`（记录镜像线）按关注点拆分；共享夹具在
 * `../../helpers/server-api-fixtures.ts`（2026-10-16，size 门禁由起）。
 */

test.describe('@umm/server media 主体 API（ADR-031 W-E）', () => {
  async function seed(base: string): Promise<string> {
    const res = await postMedia(base, {
      kind: 'movie',
      title: '肖申克的救赎',
      year: 1994,
      posterUrl: 'https://example.test/poster.jpg',
      status: 2,
      rating: 10,
      links: [{ platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' }],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      media: { id: string };
      links: unknown[];
      marks: unknown[];
    };
    expect(body.links).toHaveLength(1);
    expect(body.marks).toEqual([]);
    return body.media.id;
  }

  test('POST /api/media：201 + 条目（manual 来源在响应体可见）；校验失败 400', async () => {
    const { app, base } = await start();
    try {
      const id = await seed(base);
      const detail = await fetch(`${base}/api/media/${id}`);
      expect(detail.status).toBe(200);
      const entry = (await detail.json()) as {
        media: {
          title: string;
          recordVersion: number;
          sources?: Record<string, { manual?: boolean }>;
        };
        links: Array<{ providerId: string }>;
        marks: unknown[];
      };
      expect(entry.media.title).toBe('肖申克的救赎');
      expect(entry.media.recordVersion).toBe(1);
      expect(entry.media.sources?.title?.manual).toBe(true);
      expect(entry.links[0]?.providerId).toBe('1292052');
      expect(entry.marks).toEqual([]);

      const tv = await postMedia(base, {
        kind: 'tv',
        title: '黑镜',
        seasons: [
          { number: 1, episodeCount: 3 },
          { number: 0, title: '特别篇', episodeCount: 1 },
        ],
      });
      expect(tv.status).toBe(201);
      const tvEntry = (await tv.json()) as {
        media: { id: string; seasons: Array<{ number: number; episodeCount: number }> };
      };
      expect(tvEntry.media.seasons).toEqual([
        { number: 1, episodeCount: 3 },
        { number: 0, title: '特别篇', episodeCount: 1 },
      ]);
      const tvPatch = await fetch(`${base}/api/media/${tvEntry.media.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: 1,
          seasons: [{ number: 1, episodeCount: 10 }],
        }),
      });
      expect(tvPatch.status).toBe(200);
      const tvAfter = (await tvPatch.json()) as {
        media: { seasons: Array<{ number: number; episodeCount: number }> };
      };
      expect(tvAfter.media.seasons).toEqual([{ number: 1, episodeCount: 10 }]);

      expect(
        (
          await postMedia(base, {
            kind: 'tv',
            seasons: [
              { number: 1, episodeCount: 1 },
              { number: 1, episodeCount: 1 },
            ],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await postMedia(base, {
            kind: 'tv',
            seasons: [{ number: 1, episodeCount: 1, episodes: [{ number: 1 }, { number: 2 }] }],
          })
        ).status,
      ).toBe(400);
      // 创建幂等：同一 operationId 第二次 POST 返回 200 + 同一条目，不重复建库
      const createPayload = {
        kind: 'movie',
        title: '幂等创建',
        operationId: 'op-create-0001',
      };
      const created = await postMedia(base, createPayload);
      expect(created.status).toBe(201);
      const createdEntry = (await created.json()) as { media: { id: string } };
      const replayCreate = await postMedia(base, createPayload);
      expect(replayCreate.status).toBe(200);
      const replayCreateEntry = (await replayCreate.json()) as { media: { id: string } };
      expect(replayCreateEntry.media.id).toBe(createdEntry.media.id);
      const createdList = (await (
        await fetch(`${base}/api/media?q=${encodeURIComponent('幂等创建')}`)
      ).json()) as { total: number };
      expect(createdList.total).toBe(1);

      // 幂等键：同一 operationId 重放返回当前值，不重复推进版本
      const seedDetail = (await (await fetch(`${base}/api/media/${id}`)).json()) as {
        media: { recordVersion: number; title: string };
      };
      const idempotentBody = {
        expectedVersion: seedDetail.media.recordVersion,
        title: '幂等标题',
        operationId: 'op-test-0001',
      };
      const firstPatch = await fetch(`${base}/api/media/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(idempotentBody),
      });
      expect(firstPatch.status).toBe(200);
      const firstEntry = (await firstPatch.json()) as {
        media: { recordVersion: number; title: string };
      };
      expect(firstEntry.media.recordVersion).toBe(seedDetail.media.recordVersion + 1);
      const replay = await fetch(`${base}/api/media/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...idempotentBody, title: '不应生效' }),
      });
      expect(replay.status).toBe(200);
      const replayEntry = (await replay.json()) as {
        media: { recordVersion: number; title: string };
      };
      expect(replayEntry.media.recordVersion).toBe(firstEntry.media.recordVersion);
      expect(replayEntry.media.title).toBe('幂等标题');

      // media 写接口专用体积上限：超大 JSON 直接 413，不进入 zod/业务层
      const huge = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'movie', title: 'x'.repeat(4 * 1024 * 1024 + 1024) }),
      });
      expect(huge.status).toBe(413);

      expect((await postMedia(base, { title: '缺 kind' })).status).toBe(400);
      expect((await postMedia(base, { kind: 'movie', posterUrl: 'javascript:x' })).status).toBe(
        400,
      );
      expect((await postMedia(base, { kind: 'movie', year: 1799 })).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('POST /api/media：link 占用（同 platform+providerId）→ 409', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      const dup = await postMedia(base, {
        kind: 'movie',
        title: '乙片',
        links: [{ platform: 'douban', providerId: '1292052' }],
      });
      expect(dup.status).toBe(409);
    } finally {
      shutdown(app);
    }
  });

  test('GET /api/media：过滤（kind/status/q）+ 分页 + total', async () => {
    const { app, base } = await start();
    try {
      await seed(base);
      await postMedia(base, { kind: 'tv', title: '绝命毒师', status: 2 });
      await postMedia(base, { kind: 'movie', title: '教父', status: 0 });

      const all = (await (await fetch(`${base}/api/media`)).json()) as {
        entries: unknown[];
        total: number;
        stats: { total: number; watched: number; average: number | null };
      };
      expect(all.total).toBe(3);
      expect(all.entries).toHaveLength(3);

      const movies = (await (await fetch(`${base}/api/media?kind=movie`)).json()) as {
        total: number;
      };
      expect(movies.total).toBe(2);
      const seen = (await (await fetch(`${base}/api/media?status=2`)).json()) as { total: number };
      expect(seen.total).toBe(2);
      const q = (await (
        await fetch(`${base}/api/media?q=${encodeURIComponent('肖申克')}`)
      ).json()) as {
        total: number;
      };
      expect(q.total).toBe(1);
      const page = (await (await fetch(`${base}/api/media?limit=2&offset=0`)).json()) as {
        entries: unknown[];
        total: number;
      };
      expect(page.entries).toHaveLength(2);
      expect(page.total).toBe(3);

      // 全库 stats：忽略 q/kind/status 过滤（hero 摘要的数据源）
      const filtered = (await (
        await fetch(`${base}/api/media?q=${encodeURIComponent('zzz-none')}`)
      ).json()) as {
        total: number;
        stats: { total: number; watched: number; average: number | null };
      };
      expect(filtered.total).toBe(0);
      expect(filtered.stats).toEqual(all.stats);
      expect(all.stats.total).toBe(3);
      expect(all.stats.watched).toBe(2);
      const moviesAgain = (await (await fetch(`${base}/api/media?kind=movie`)).json()) as {
        stats: { total: number; watched: number };
      };
      expect(moviesAgain.stats.total, 'kind 统计按类型收敛').toBe(2);
      expect(moviesAgain.stats.watched, 'kind 统计按该类型 watched').toBe(1);

      // 查询面校验：coerce 失败 / 越界 → 400
      expect((await fetch(`${base}/api/media?status=x`)).status).toBe(400);
      expect((await fetch(`${base}/api/media?limit=201`)).status).toBe(400);
      expect((await fetch(`${base}/api/media?sort=bogus`)).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('PATCH /api/media/{id}：200 更新；过期版本 409 且携带服务端现值', async () => {
    const { app, base } = await start();
    try {
      const id = await seed(base);
      const ok = await patchMedia(base, id, { expectedVersion: 1, title: '肖申克的救赎（修订）' });
      expect(ok.status).toBe(200);
      const updated = (await ok.json()) as { media: { title: string; recordVersion: number } };
      expect(updated.media.title).toBe('肖申克的救赎（修订）');
      expect(updated.media.recordVersion).toBe(2);

      // 过期预期版本（读到 1，服务端已是 2）⇒ 409 + current 现值。
      const conflict = await patchMedia(base, id, { expectedVersion: 1, title: '抢写' });
      expect(conflict.status).toBe(409);
      const body = (await conflict.json()) as {
        error: string;
        current: { media: { title: string; recordVersion: number } };
      };
      expect(body.error).toMatch(/CAS conflict/);
      expect(body.current.media.title).toBe('肖申克的救赎（修订）');
      expect(body.current.media.recordVersion).toBe(2);

      // 未知 id ⇒ 404；缺 expectedVersion ⇒ 400。
      expect((await patchMedia(base, 'ghost', { expectedVersion: 0 })).status).toBe(404);
      expect((await patchMedia(base, id, { title: '无版本' })).status).toBe(400);
      expect((await fetch(`${base}/api/media/ghost`)).status).toBe(404);
    } finally {
      shutdown(app);
    }
  });
});

test.describe('@umm/server marks API（ADR-032 MD-2）', () => {
  const markBody = (over: Record<string, unknown> = {}) => ({
    kind: 'movie',
    title: '肖申克的救赎',
    ...over,
  });

  async function seedMediaAndMark(base: string): Promise<{ mediaId: string; markId: string }> {
    const mediaRes = await postMedia(base, markBody());
    const media = (await mediaRes.json()) as { media: { id: string } };
    const markRes = await postMark(base, { name: '诺兰导演', color: '#3b82f6' });
    expect(markRes.status).toBe(201);
    const mark = (await markRes.json()) as { mark: { id: string } };
    return { mediaId: media.media.id, markId: mark.mark.id };
  }

  test('GET /api/marks：空库 → 空表；建后带 usageCount', async () => {
    const { app, base } = await start();
    try {
      const empty = (await (await fetch(`${base}/api/marks`)).json()) as { marks: unknown[] };
      expect(empty.marks).toEqual([]);

      await seedMediaAndMark(base);
      const list = (await (await fetch(`${base}/api/marks`)).json()) as {
        marks: Array<{ id: string; name: string; color?: string; usageCount: number }>;
      };
      expect(list.marks).toHaveLength(1);
      expect(list.marks[0]?.name).toBe('诺兰导演');
      expect(list.marks[0]?.color).toBe('#3b82f6');
      expect(list.marks[0]?.usageCount).toBe(0); // 尚未打标
    } finally {
      shutdown(app);
    }
  });

  test('POST /api/marks：201 + 域校验 400（空名/超长/控制字符）', async () => {
    const { app, base } = await start();
    try {
      const ok = await postMark(base, { name: '雨天适宜' });
      expect(ok.status).toBe(201);
      const body = (await ok.json()) as { mark: { name: string; color?: string } };
      expect(body.mark.name).toBe('雨天适宜');
      expect(body.mark.color).toBeUndefined();

      // 标注创建幂等：同 operationId 重放返回 200 + 同一 id
      const idemBody = { name: '幂等标注', operationId: 'mark-op-0001' };
      const idemFirst = await postMark(base, idemBody);
      expect(idemFirst.status).toBe(201);
      const idemMark = (await idemFirst.json()) as { mark: { id: string } };
      const idemReplay = await postMark(base, { ...idemBody, name: '不应生效' });
      expect(idemReplay.status).toBe(200);
      const idemReplayBody = (await idemReplay.json()) as { mark: { id: string; name: string } };
      expect(idemReplayBody.mark.id).toBe(idemMark.mark.id);
      expect(idemReplayBody.mark.name).toBe('幂等标注');

      expect((await postMark(base, { name: '' })).status).toBe(400);
      expect((await postMark(base, { name: 'x'.repeat(33) })).status).toBe(400);
      expect((await postMark(base, { name: '两\n行' })).status).toBe(400);
      expect((await postMark(base, {})).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('PATCH/DELETE /api/marks/{id}：改色清色 + 级联删除；404', async () => {
    const { app, base } = await start();
    try {
      const { mediaId, markId } = await seedMediaAndMark(base);
      await putMediaMarks(base, mediaId, [markId]);

      const renamed = await patchMark(base, markId, { name: '克里斯托弗·诺兰' });
      expect(renamed.status).toBe(200);
      expect(((await renamed.json()) as { mark: { name: string } }).mark.name).toBe(
        '克里斯托弗·诺兰',
      );
      const recolored = await patchMark(base, markId, { color: null });
      expect(((await recolored.json()) as { mark: { color?: string } }).mark.color).toBeUndefined();

      // 打标关系在删除前可见、删除后级联消失。
      const before = (await (await fetch(`${base}/api/media/${mediaId}`)).json()) as {
        marks: Array<{ id: string }>;
      };
      expect(before.marks.map((m) => m.id)).toEqual([markId]);
      expect((await deleteMark(base, markId)).status).toBe(200);
      const after = (await (await fetch(`${base}/api/media/${mediaId}`)).json()) as {
        marks: unknown[];
      };
      expect(after.marks).toEqual([]);

      expect((await patchMark(base, markId, { name: 'x' })).status).toBe(404);
      expect((await deleteMark(base, markId)).status).toBe(404);
    } finally {
      shutdown(app);
    }
  });

  test('PUT /api/media/{id}/marks：整 set + 幂等；未知 mark 400；media 404；空数组清空', async () => {
    const { app, base } = await start();
    try {
      const { mediaId, markId } = await seedMediaAndMark(base);
      const second = await postMark(base, { name: '高分经典' });
      const secondId = ((await second.json()) as { mark: { id: string } }).mark.id;

      const set1 = await putMediaMarks(base, mediaId, [markId, secondId]);
      expect(set1.status).toBe(200);
      const body = (await set1.json()) as { marks: Array<{ name: string }> };
      // BINARY 名称序：诺兰导演(U+8BFA) vs 高分经典(U+9AD8)——稳定输出。
      expect(body.marks.map((m) => m.name)).toEqual(['诺兰导演', '高分经典']);

      // 幂等重 set（顺序不同、集合相同）。
      const set2 = await putMediaMarks(base, mediaId, [secondId, markId]);
      expect(((await set2.json()) as { marks: unknown[] }).marks).toHaveLength(2);

      // 空数组 = 清空。
      const cleared = await putMediaMarks(base, mediaId, []);
      expect(((await cleared.json()) as { marks: unknown[] }).marks).toEqual([]);

      // 未知 markId → 400（携清单）；media 不存在 → 404。
      const bad = await putMediaMarks(base, mediaId, ['ghost-mark']);
      expect(bad.status).toBe(400);
      expect(await bad.text()).toMatch(/ghost-mark/);
      expect((await putMediaMarks(base, 'ghost-media', [markId])).status).toBe(404);
    } finally {
      shutdown(app);
    }
  });

  test('media 列表/详情带 marks（海报墙 chips 数据源）', async () => {
    const { app, base } = await start();
    try {
      const { mediaId, markId } = await seedMediaAndMark(base);
      await putMediaMarks(base, mediaId, [markId]);
      const list = (await (await fetch(`${base}/api/media?kind=movie`)).json()) as {
        entries: Array<{ marks: Array<{ name: string }> }>;
      };
      expect(list.entries[0]?.marks.map((m) => m.name)).toEqual(['诺兰导演']);
    } finally {
      shutdown(app);
    }
  });
});

test('GET /api/media：同分/同名记录的跨页分页稳定（不重不漏）', async () => {
  const { app, base } = await start();
  try {
    // 造 6 条同名、同分（rating=0）记录：排序键大量相等，必须有唯一 tiebreaker 才能分页稳定
    for (let i = 0; i < 6; i += 1) {
      const res = await postMedia(base, { kind: 'movie', title: '同名影片' });
      expect(res.status, `seed ${i}`).toBe(201);
    }

    const pageIds = async (sort: 'title' | 'rating'): Promise<string[]> => {
      const chunks: string[][] = [];
      for (const offset of [0, 2, 4]) {
        const body = (await (
          await fetch(`${base}/api/media?sort=${sort}&limit=2&offset=${offset}`)
        ).json()) as { entries: Array<{ media: { id: string } }> };
        chunks.push(body.entries.map((entry) => entry.media.id));
      }
      return chunks.flat();
    };

    for (const sort of ['title', 'rating'] as const) {
      const ids = await pageIds(sort);
      expect(ids, `${sort} 排序跨三页应取全 6 条`).toHaveLength(6);
      expect(new Set(ids).size, `${sort} 排序跨页不得重复`).toBe(6);
      const again = await pageIds(sort);
      expect(again, `${sort} 排序重复查询结果一致`).toEqual(ids);
    }
  } finally {
    shutdown(app);
  }
});

test('线形契约：可空字段必须显式 null（不得缺 key）', async () => {
  const { app, base } = await start();
  try {
    // 创建时不提供 year/runtime/comment 等可空字段
    const created = await postMedia(base, {
      kind: 'movie',
      title: '可空字段测试',
      status: 1,
      links: [{ platform: 'tmdb', providerId: 'nullable-1' }],
    });
    expect(created.status).toBe(201);
    const createdEntry = (await created.json()) as { media: Record<string, unknown> };
    expect(createdEntry.media).toHaveProperty('year', null);
    expect(createdEntry.media).toHaveProperty('runtime', null);
    expect(createdEntry.media).toHaveProperty('comment', null);
    expect(createdEntry.media).toHaveProperty('posterUrl', null);
    expect(createdEntry.media).toHaveProperty('genres');

    const id = createdEntry.media.id as string;
    const detail = (await (await fetch(`${base}/api/media/${id}`)).json()) as {
      media: Record<string, unknown>;
    };
    expect(detail.media).toHaveProperty('runtime', null);
    expect(detail.media).toHaveProperty('year', null);

    const list = (await (
      await fetch(`${base}/api/media?q=${encodeURIComponent('可空字段测试')}`)
    ).json()) as {
      entries: Array<{ media: Record<string, unknown> }>;
    };
    expect(list.entries[0]?.media).toHaveProperty('runtime', null);
    expect(list.entries[0]?.media).toHaveProperty('year', null);
  } finally {
    shutdown(app);
  }
});

test('POST /api/ingest/media：新建带 seasons 主体；同 link 重放走合并不重复', async () => {
  const { app, base } = await start();
  try {
    const ingest = (title: string, updatedAt: string) =>
      fetch(`${base}/api/ingest/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          origin: 'tmdb',
          entries: [
            {
              link: {
                platform: 'tmdb',
                providerId: 'tv-1399',
                storeKey: 'tv::1399',
              },
              fields: {
                title,
                seasons: [
                  {
                    number: 1,
                    title: '第一季',
                    episodeCount: 3,
                    episodes: [
                      { number: 1, title: '凛冬将至', status: 2 },
                      { number: 2, title: '国王大道', status: 0 },
                      { number: 3, title: '雪诺', status: 0 },
                    ],
                  },
                ],
              },
              updatedAt,
            },
          ],
        }),
      });
    const first = await ingest('权力的游戏', '2026-11-15T00:00:00.000Z');
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ created: 1, updated: 0 });

    const list = (await (
      await fetch(`${base}/api/media?q=${encodeURIComponent('权力的游戏')}`)
    ).json()) as {
      total: number;
      entries: Array<{ media: { title: string; seasons: Array<{ episodeCount: number }> } }>;
    };
    expect(list.total).toBe(1);
    expect(list.entries[0]?.media.seasons[0]?.episodeCount).toBe(3);

    const second = await ingest('权力的游戏（更新）', '2026-11-15T01:00:00.000Z');
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ created: 0, updated: 1 });

    const after = (await (
      await fetch(`${base}/api/media?q=${encodeURIComponent('权力的游戏')}`)
    ).json()) as { total: number; entries: Array<{ media: { title: string } }> };
    expect(after.total).toBe(1);
    expect(after.entries[0]?.media.title).toBe('权力的游戏（更新）');

    const invalid = await fetch(`${base}/api/ingest/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        origin: 'tmdb',
        entries: [
          {
            link: { platform: 'tmdb', providerId: 'tv-bad', storeKey: 'tv::bad' },
            fields: {
              seasons: [
                { number: 1, episodeCount: 1 },
                { number: 1, episodeCount: 1 },
              ],
            },
            updatedAt: '2026-11-15T00:00:00.000Z',
          },
        ],
      }),
    });
    expect(invalid.status).toBe(400);
  } finally {
    shutdown(app);
  }
});
