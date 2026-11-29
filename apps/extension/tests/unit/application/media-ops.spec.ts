import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import {
  MediaNotFoundError,
  MediaVersionConflictError,
  ProviderLinkConflictError,
  SqliteMediaRepository,
} from '@umm/database/media-repository';
import { MediaApplicationService } from '@umm/application/media-ops';
import { SqliteMarkRepository } from '@umm/database/marks-repository';

const T0 = '2026-10-16T12:00:00.000Z';
const T1 = '2026-10-16T13:00:00.000Z';

function fresh() {
  const db = openDatabase(':memory:');
  migrate(db);
  return {
    db,
    svc: new MediaApplicationService(new SqliteMediaRepository(db), new SqliteMarkRepository(db)),
  };
}

/**
 * CAS 重试的受控双打：首次 upsert 抛一次冲突（模拟并发抢写），随后放行。
 * 单线程单测无法确定性复现真实并发——在仓储接缝上脚本化一次冲突，
 * 被测的重试逻辑（重读 → 重合并 → 重写）是真实代码路径。
 */
class FlakyMediaRepository extends SqliteMediaRepository {
  private thrown = false;

  override upsert(
    snapshot: Parameters<SqliteMediaRepository['upsert']>[0],
    expectedVersion: number,
  ): number {
    // 只武装更新路径（expectedVersion > 0）：创建路径（首轮 ingest 的 v1 落库）
    // 不脚本化冲突——双打的目标是合并路径的并发抢写，不是新建。
    if (!this.thrown && expectedVersion > 0) {
      this.thrown = true;
      throw new MediaVersionConflictError(snapshot.id, expectedVersion, expectedVersion + 1);
    }
    return super.upsert(snapshot, expectedVersion);
  }
}

test.describe('MediaApplicationService（@umm/application · ADR-031 W-D）', () => {
  test('createMedia：落库 + 触碰字段登记 manual + links 建立；未提供字段不盖章', () => {
    const { db, svc } = fresh();
    const created = svc.createMedia(
      {
        kind: 'movie',
        title: '肖申克的救赎',
        year: 1994,
        status: 2,
        links: [
          {
            platform: 'douban',
            providerId: '1292052',
            store: 'douban_movie',
            storeKey: 'movie::1292052',
          },
        ],
      },
      T0,
    );
    expect(created.recordVersion).toBe(1);
    expect(created.origin).toBe('manual');
    expect(created.sources?.title).toEqual({ source: 'manual', at: T0, manual: true });
    expect(created.sources?.year).toEqual({ source: 'manual', at: T0, manual: true });
    expect(created.sources?.status).toEqual({ source: 'manual', at: T0, manual: true });
    // 未提供的字段（genres/runtime/summary…）无登记——采集侧可填充。
    expect(created.sources?.genres).toBeUndefined();
    expect(created.sources?.runtime).toBeUndefined();

    const read = svc.findMediaWithLinks(created.id);
    expect(read?.media.title).toBe('肖申克的救赎');
    expect(read?.links).toHaveLength(1);
    expect(read?.links[0]?.providerId).toBe('1292052');
    db.close();
  });

  test('createMedia：link 占用预检先于落库（冲突即整体失败，不留孤儿主体）', () => {
    const { db, svc } = fresh();
    svc.createMedia(
      {
        kind: 'movie',
        title: '甲',
        links: [{ platform: 'douban', providerId: '1292052' }],
      },
      T0,
    );
    let caught: unknown;
    try {
      svc.createMedia(
        {
          kind: 'movie',
          title: '乙',
          links: [{ platform: 'douban', providerId: '1292052' }],
        },
        T1,
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderLinkConflictError);
    const count = db.prepare('SELECT COUNT(*) c FROM media').get() as { c: number };
    expect(count.c).toBe(1); // 乙未落库
    db.close();
  });

  test('updateMedia：补丁生效 + manual 盖章 + CAS 成功推进版本', () => {
    const { db, svc } = fresh();
    const created = svc.createMedia({ kind: 'movie', title: '旧', genres: ['剧情'] }, T0);
    const updated = svc.updateMedia(
      created.id,
      { expectedVersion: 1, title: '新', summary: null, runtime: 142 },
      T1,
    );
    expect(updated.title).toBe('新');
    expect(updated.runtime).toBe(142);
    expect(updated.summary).toBeUndefined(); // null = 清空
    expect(updated.genres).toEqual(['剧情']); // 缺席键不动
    expect(updated.recordVersion).toBe(2);
    expect(updated.sources?.title).toEqual({ source: 'manual', at: T1, manual: true });
    expect(updated.sources?.runtime).toEqual({ source: 'manual', at: T1, manual: true });
    // genres 创建时已盖章（T0）——本次更新未触碰，旧戳原样保留。
    expect(updated.sources?.genres).toEqual({ source: 'manual', at: T0, manual: true });
    db.close();
  });

  test('updateMedia：过期 expectedVersion → CAS 冲突抛错，行内容与版本不变', () => {
    const { db, svc } = fresh();
    const created = svc.createMedia({ kind: 'movie', title: '原值' }, T0);
    let caught: unknown;
    try {
      svc.updateMedia(created.id, { expectedVersion: 0, title: '抢写' }, T1);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MediaVersionConflictError);
    const row = svc.findMediaWithLinks(created.id);
    expect(row?.media.title).toBe('原值');
    expect(row?.media.recordVersion).toBe(1);
    db.close();
  });

  test('updateMedia：主体不存在 → MediaNotFoundError（路由层译 404）', () => {
    const { svc } = fresh();
    expect(() => svc.updateMedia('ghost-id', { expectedVersion: 0 }, T0)).toThrow(
      MediaNotFoundError,
    );
  });

  test('updateMedia：locked 切换不记 sources（D7 结构性字段）', () => {
    const { db, svc } = fresh();
    const created = svc.createMedia({ kind: 'movie', title: '甲' }, T0);
    const locked = svc.updateMedia(created.id, { expectedVersion: 1, locked: true }, T1);
    expect(locked.locked).toBe(true);
    expect(locked.lockedAt).toBe(T1);
    expect(locked.sources?.locked).toBeUndefined();
    const unlocked = svc.updateMedia(created.id, { expectedVersion: 2, locked: false }, T1);
    expect(unlocked.locked).toBe(false);
    expect(unlocked.lockedAt).toBeUndefined();
    db.close();
  });

  test('ingestCollected：新主体——kind 自 storeKey 派生、origin  stamps、link 建立', () => {
    const { db, svc } = fresh();
    const result = svc.ingestCollected('douban', [
      {
        link: {
          platform: 'douban',
          providerId: '1292052',
          store: 'douban_movie',
          storeKey: 'movie::1292052',
        },
        fields: { title: '肖申克的救赎', year: 1994 },
        updatedAt: T0,
      },
    ]);
    expect(result).toEqual({ created: 1, updated: 0, unchanged: 0, skipped: 0 });
    const entry = svc.findMediaWithLinks(
      (db.prepare('SELECT id FROM media').get() as { id: string }).id,
    );
    expect(entry?.media.kind).toBe('movie');
    expect(entry?.media.origin).toBe('douban');
    expect(entry?.media.title).toBe('肖申克的救赎');
    // 采集来源登记（非 manual）——后续手工编辑可覆盖。
    expect(entry?.media.sources?.title).toEqual({ source: 'douban', at: T0 });
    expect(entry?.links[0]?.providerId).toBe('1292052');
    db.close();
  });

  test('ingestCollected：manual 字段不被采集覆盖；未保护字段同类晚者胜', () => {
    const { db, svc } = fresh();
    svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '豆瓣题', summary: '豆瓣简介' },
        updatedAt: T0,
      },
    ]);
    const id = (db.prepare('SELECT id FROM media').get() as { id: string }).id;
    // 用户手工改标题（manual 盖章）。
    svc.updateMedia(id, { expectedVersion: 1, title: '用户改的题' }, T1);
    // 同 link 晚到采集：标题撞 manual（不动），简介 collected 晚者胜。
    const result = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '采集新题', summary: '采集新简介' },
        updatedAt: T1,
      },
    ]);
    expect(result).toEqual({ created: 0, updated: 1, unchanged: 0, skipped: 0 });
    const after = svc.findMediaWithLinks(id);
    expect(after?.media.title).toBe('用户改的题');
    expect(after?.media.summary).toBe('采集新简介');
    expect(after?.media.sources?.title).toEqual({ source: 'manual', at: T1, manual: true });
    expect(after?.media.sources?.summary).toEqual({ source: 'douban', at: T1 });
    db.close();
  });

  test('ingestCollected：同 provider 晚到采集覆盖旧采集值（D4 同类晚者胜）', () => {
    const { db, svc } = fresh();
    svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '旧题', summary: '旧简介' },
        updatedAt: T0,
      },
    ]);
    const id = (db.prepare('SELECT id FROM media').get() as { id: string }).id;
    const result = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '新题', summary: '新简介' },
        updatedAt: T1,
      },
    ]);
    expect(result).toEqual({ created: 0, updated: 1, unchanged: 0, skipped: 0 });
    const after = svc.findMediaWithLinks(id);
    expect(after?.media.title).toBe('新题');
    expect(after?.media.summary).toBe('新简介');
    expect(after?.media.recordVersion).toBe(2);
    expect(after?.media.sources?.title).toEqual({ source: 'douban', at: T1 });
    db.close();
  });

  test('ingestCollected：手工创建行（origin=manual，D1）与 locked 行（D7）跳过字段写入', () => {
    const { db, svc } = fresh();
    // ① 手工创建行：link 解析到该行 ⇒ 采集跳过（origin=manual）。
    const manual = svc.createMedia(
      { kind: 'movie', title: '手工行', links: [{ platform: 'imdb', providerId: 'tt-manual' }] },
      T0,
    );
    const r1 = svc.ingestCollected('imdb', [
      {
        link: { platform: 'imdb', providerId: 'tt-manual' },
        fields: { title: '采集想改名' },
        updatedAt: T1,
      },
    ]);
    expect(r1).toEqual({ created: 0, updated: 0, unchanged: 1, skipped: 0 });
    expect(svc.findMediaWithLinks(manual.id)?.media.title).toBe('手工行');

    // ② 采集行被用户锁定：link 解析 ⇒ 采集跳过（locked；与 origin 无关——
    //    该行 origin='imdb'，豁免只可能来自行锁）。
    svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: 'd-locked', storeKey: 'movie::d-locked' },
        fields: { title: '采集行' },
        updatedAt: T0,
      },
    ]);
    const lockedId = (
      db
        .prepare(
          `SELECT m.id AS id FROM media m
           JOIN media_provider_link l ON l.mediaId = m.id
           WHERE l.platform = ? AND l.providerId = ?`,
        )
        .get('douban', 'd-locked') as { id: string }
    ).id;
    svc.updateMedia(lockedId, { expectedVersion: 1, locked: true }, T1);
    const r2 = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: 'd-locked' },
        fields: { title: '采集改名' },
        updatedAt: T1,
      },
    ]);
    expect(r2).toEqual({ created: 0, updated: 0, unchanged: 1, skipped: 0 });
    expect(svc.findMediaWithLinks(lockedId)?.media.title).toBe('采集行');
    db.close();
  });

  test('ingestCollected：值相同的迟到写入 ⇒ unchanged（不推版本）', () => {
    const { db, svc } = fresh();
    svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '同值' },
        updatedAt: T0,
      },
    ]);
    const id = (db.prepare('SELECT id FROM media').get() as { id: string }).id;
    const result = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '同值' },
        updatedAt: T1,
      },
    ]);
    expect(result).toEqual({ created: 0, updated: 0, unchanged: 1, skipped: 0 });
    expect(svc.findMediaWithLinks(id)?.media.recordVersion).toBe(1);
    db.close();
  });

  test('ingestCollected：无既存 link 且 kind 不可派生（无 storeKey）⇒ skipped', () => {
    const { db, svc } = fresh();
    const result = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: 'no-key' },
        fields: { title: '无键' },
        updatedAt: T0,
      },
    ]);
    // X154：跳过必须带原因（no-kind = 缺 storeKey，重试无用，需修数据）
    expect(result).toEqual({
      created: 0,
      updated: 0,
      unchanged: 0,
      skipped: 1,
      skippedReasons: { 'no-kind': 1 },
    });
    const count = db.prepare('SELECT COUNT(*) c FROM media').get() as { c: number };
    expect(count.c).toBe(0);
    db.close();
  });

  test('ingestCollected：CAS 冲突自动重读重合并重试（受控双打一次冲突）', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    const repo = new FlakyMediaRepository(db);
    const svc = new MediaApplicationService(repo, new SqliteMarkRepository(db));
    // 先建主体（v1）——双打尚未武装。
    svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '旧题' },
        updatedAt: T0,
      },
    ]);
    // 第二轮采集触发一次脚本化冲突 → 重试后成功（v2）。
    const result = svc.ingestCollected('douban', [
      {
        link: { platform: 'douban', providerId: '1292052', storeKey: 'movie::1292052' },
        fields: { title: '新题' },
        updatedAt: T1,
      },
    ]);
    expect(result).toEqual({ created: 0, updated: 1, unchanged: 0, skipped: 0 });
    const id = (db.prepare('SELECT id FROM media').get() as { id: string }).id;
    const after = svc.findMediaWithLinks(id);
    expect(after?.media.title).toBe('新题');
    expect(after?.media.recordVersion).toBe(2);
    db.close();
  });

  test('listMediaWithLinks：kind/status/q 过滤 + 排序 + 分页 + total', () => {
    const { db, svc } = fresh();
    svc.createMedia({ kind: 'movie', title: '肖申克的救赎', status: 2, rating: 10 }, T0);
    svc.createMedia({ kind: 'movie', title: '教父', status: 0, rating: 9 }, T0);
    svc.createMedia({ kind: 'tv', title: '绝命毒师', status: 2, rating: 10 }, T1);

    expect(svc.listMediaWithLinks({ limit: 50, offset: 0 }).total).toBe(3);
    expect(svc.listMediaWithLinks({ kind: 'movie', limit: 50, offset: 0 }).total).toBe(2);
    expect(svc.listMediaWithLinks({ status: 2, limit: 50, offset: 0 }).total).toBe(2);
    expect(svc.listMediaWithLinks({ q: '肖申克', limit: 50, offset: 0 }).total).toBe(1);
    // LIKE 元字符按字面（% 不充当通配）。
    expect(svc.listMediaWithLinks({ q: '%', limit: 50, offset: 0 }).total).toBe(0);
    // sort=title：字典序（SQLite 默认 BINARY = UTF-8 字节序；拼音排序属 W-F 议题）。
    const byTitle = svc.listMediaWithLinks({ sort: 'title', limit: 50, offset: 0 });
    expect(byTitle.entries.map((e) => e.media.title)).toEqual(['教父', '绝命毒师', '肖申克的救赎']);
    // sort=rating：同分按 updatedAt 降序（tv 的 T1 晚于 movie 的 T0）。
    const byRating = svc.listMediaWithLinks({ sort: 'rating', limit: 50, offset: 0 });
    expect(byRating.entries.map((e) => e.media.kind)).toEqual(['tv', 'movie', 'movie']);
    // 分页。
    const page = svc.listMediaWithLinks({ limit: 2, offset: 0 });
    expect(page.entries).toHaveLength(2);
    expect(page.total).toBe(3);
    expect(page.entries[0]?.links).toEqual([]);
    db.close();
  });

  test('linkMedia / unlinkMedia：委托仓储原语（(platform,providerId) 唯一 + 删除语义）', () => {
    const { db, svc } = fresh();
    const created = svc.createMedia({ kind: 'movie', title: '甲' }, T0);
    const other = svc.createMedia({ kind: 'movie', title: '乙' }, T0);
    svc.linkMedia({
      mediaId: created.id,
      platform: 'douban',
      providerId: '1292052',
      storeKey: 'movie::1292052',
      updatedAt: T0,
    });
    expect(svc.findMediaWithLinks(created.id)?.links).toHaveLength(1);
    // 同一 (platform, providerId) 挂到另一主体 ⇒ 唯一索引守卫（不同平台同 id 不撞）。
    expect(() =>
      svc.linkMedia({
        mediaId: other.id,
        platform: 'douban',
        providerId: '1292052',
        updatedAt: T0,
      }),
    ).toThrow(ProviderLinkConflictError);
    svc.linkMedia({ mediaId: created.id, platform: 'imdb', providerId: '1292052', updatedAt: T0 });
    expect(svc.findMediaWithLinks(created.id)?.links).toHaveLength(2);
    expect(svc.unlinkMedia(created.id, 'tmdb')).toBe(false);
    expect(svc.unlinkMedia(created.id, 'douban')).toBe(true);
    db.close();
  });
});
