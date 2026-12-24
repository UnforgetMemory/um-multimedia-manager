import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import {
  MediaNotFoundError,
  MediaVersionConflictError,
  ProviderLinkConflictError,
  SqliteMediaRepository,
} from '@umm/database/media-repository';
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';

function freshMediaRepo() {
  const db = openDatabase(':memory:');
  migrate(db);
  return { db, repo: new SqliteMediaRepository(db) };
}

const baseSnapshot = (over: Partial<MediaEntitySnapshot> = {}): MediaEntitySnapshot => ({
  id: 'media-1',
  kind: 'movie',
  status: 0,
  rating: 0,
  genres: [],
  locked: false,
  updatedAt: '2026-10-16T00:00:00.000Z',
  ...over,
});

test.describe('SqliteMediaRepository（@umm/database · ADR-031 W-B；media v3 + CAS）', () => {
  test('upsert 新建 → 版本 1；findById 往返（JSON 列 / 可缺列 / 读侧 recordVersion）', () => {
    const { db, repo } = freshMediaRepo();
    const v = repo.upsert(
      baseSnapshot({
        title: '肖申克的救赎',
        originalTitle: 'The Shawshank Redemption',
        year: 1994,
        summary: '希望让人自由。',
        posterUrl: 'https://example.test/poster.jpg',
        backdropUrl: 'https://example.test/backdrop.jpg',
        genres: ['剧情', '犯罪'],
        runtime: 142,
        sources: { title: { source: 'douban', at: '2026-10-16T00:00:00.000Z' } },
        origin: 'manual',
        primaryPlatform: 'douban',
        status: 2,
        rating: 10,
        comment: 'N 刷',
        schemaVersion: 3,
        locked: true,
        lockedAt: '2026-10-16T02:00:00.000Z',
      }),
      0,
    );
    expect(v).toBe(1);

    const got = repo.findById('media-1');
    expect(got).not.toBeNull();
    expect(got?.title).toBe('肖申克的救赎');
    expect(got?.originalTitle).toBe('The Shawshank Redemption');
    expect(got?.year).toBe(1994);
    expect(got?.summary).toBe('希望让人自由。');
    expect(got?.posterUrl).toBe('https://example.test/poster.jpg');
    expect(got?.backdropUrl).toBe('https://example.test/backdrop.jpg');
    expect(got?.genres).toEqual(['剧情', '犯罪']);
    expect(got?.runtime).toBe(142);
    expect(got?.sources).toEqual({ title: { source: 'douban', at: '2026-10-16T00:00:00.000Z' } });
    expect(got?.origin).toBe('manual');
    expect(got?.primaryPlatform).toBe('douban');
    expect(got?.status).toBe(2);
    expect(got?.rating).toBe(10);
    expect(got?.comment).toBe('N 刷');
    expect(got?.schemaVersion).toBe(3);
    expect(got?.recordVersion).toBe(1); // 读侧暴露，供下次 CAS 预期
    expect(got?.locked).toBe(true); // 行级冻结锁往返（D7）
    expect(got?.lockedAt).toBe('2026-10-16T02:00:00.000Z');
    db.close();
  });

  test('最小快照往返：可缺列落 NULL/默认，genres 默认 []，locked 默认 false', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot(), 0);
    const got = repo.findById('media-1');
    expect(got?.title).toBeUndefined();
    expect(got?.year).toBeUndefined();
    expect(got?.sources).toBeUndefined();
    expect(got?.origin).toBeUndefined();
    expect(got?.genres).toEqual([]);
    expect(got?.locked).toBe(false);
    expect(got?.lockedAt).toBeUndefined();
    expect(got?.recordVersion).toBe(1);
    db.close();
  });

  test('写路径不信任调用方携带的 recordVersion（快照值被忽略，仓储独占推进）', () => {
    const { db, repo } = freshMediaRepo();
    const v = repo.upsert(baseSnapshot({ recordVersion: 99 }), 0);
    expect(v).toBe(1);
    expect(repo.findById('media-1')?.recordVersion).toBe(1);
    db.close();
  });

  test('CAS 成功：expectedVersion 命中 → 版本 +1，内容更新', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot({ title: '旧标题' }), 0);
    const v2 = repo.upsert(
      baseSnapshot({ title: '新标题', status: 2, updatedAt: '2026-10-16T01:00:00.000Z' }),
      1,
    );
    expect(v2).toBe(2);
    const got = repo.findById('media-1');
    expect(got?.title).toBe('新标题');
    expect(got?.status).toBe(2);
    expect(got?.recordVersion).toBe(2);
    db.close();
  });

  test('CAS 冲突（过期预期版本）：抛错且携带服务端当前版本；行内容与版本不变', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot({ title: '原值' }), 0);
    let caught: unknown;
    try {
      repo.upsert(baseSnapshot({ title: '抢写' }), 0); // 读到旧版本 0，服务端已是 1
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MediaVersionConflictError);
    expect((caught as MediaVersionConflictError).currentVersion).toBe(1);
    const got = repo.findById('media-1');
    expect(got?.title).toBe('原值');
    expect(got?.recordVersion).toBe(1);
    db.close();
  });

  test('CAS 冲突（行不存在而预期非零）：currentVersion = 0，不落行', () => {
    const { db, repo } = freshMediaRepo();
    expect(() => repo.upsert(baseSnapshot(), 2)).toThrow(MediaVersionConflictError);
    expect(repo.findById('media-1')).toBeNull();
    const count = db.prepare('SELECT COUNT(*) c FROM media').get() as { c: number };
    expect(count.c).toBe(0);
    db.close();
  });

  test('JSON 列容错：损坏文本视为缺席（genres → []、sources → undefined），不抛错', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot({ genres: ['剧情'] }), 0);
    db.prepare('UPDATE media SET genres = ?, sources = ? WHERE id = ?').run(
      'not-json{',
      '[broken',
      'media-1',
    );
    const got = repo.findById('media-1');
    expect(got?.genres).toEqual([]);
    expect(got?.sources).toBeUndefined();
    db.close();
  });

  test('link：建立 + linksFor（platform 序）+ findLinkByProvider + 溯源列保真', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot(), 0);
    repo.link({
      mediaId: 'media-1',
      platform: 'douban',
      providerId: '1292052',
      store: 'douban_movie',
      storeKey: 'movie::1292052',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });
    repo.link({
      mediaId: 'media-1',
      platform: 'imdb',
      providerId: 'tt0111161',
      store: 'imdb_movie',
      storeKey: 'movie::tt0111161',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });

    const links = repo.linksFor('media-1');
    expect(links.map((l) => l.platform)).toEqual(['douban', 'imdb']);
    expect(links[0]).toEqual({
      mediaId: 'media-1',
      platform: 'douban',
      providerId: '1292052',
      store: 'douban_movie',
      storeKey: 'movie::1292052',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });
    expect(repo.findLinkByProvider('imdb', 'tt0111161')?.mediaId).toBe('media-1');
    expect(repo.findLinkByProvider('tmdb', '278')).toBeNull();
    db.close();
  });

  test('link 幂等更新：同 (mediaId, platform) 重链更正 providerId 与溯源列', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot(), 0);
    repo.link({
      mediaId: 'media-1',
      platform: 'douban',
      providerId: '111',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });
    repo.link({
      mediaId: 'media-1',
      platform: 'douban',
      providerId: '1292052',
      store: 'douban_movie',
      storeKey: 'movie::1292052',
      updatedAt: '2026-10-16T01:00:00.000Z',
    });
    const links = repo.linksFor('media-1');
    expect(links).toHaveLength(1);
    expect(links[0]?.providerId).toBe('1292052');
    expect(links[0]?.storeKey).toBe('movie::1292052');
    expect(repo.findLinkByProvider('douban', '111')).toBeNull();
    db.close();
  });

  test('link 唯一守卫：(platform, providerId) 不得挂到两个主体（冲突携带已占用主体）', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot({ id: 'media-1' }), 0);
    repo.upsert(baseSnapshot({ id: 'media-2' }), 0);
    repo.link({
      mediaId: 'media-1',
      platform: 'imdb',
      providerId: 'tt0111161',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });
    let caught: unknown;
    try {
      repo.link({
        mediaId: 'media-2',
        platform: 'imdb',
        providerId: 'tt0111161',
        updatedAt: '2026-10-16T01:00:00.000Z',
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderLinkConflictError);
    expect((caught as ProviderLinkConflictError).existingMediaId).toBe('media-1');
    // 原关联未被改动。
    expect(repo.findLinkByProvider('imdb', 'tt0111161')?.mediaId).toBe('media-1');
    expect(repo.linksFor('media-2')).toEqual([]);
    db.close();
  });

  test('link 目标主体必须存在（无外键，仓储显式把关——禁止孤儿关联）', () => {
    const { db, repo } = freshMediaRepo();
    expect(() =>
      repo.link({
        mediaId: 'ghost',
        platform: 'douban',
        providerId: '1',
        updatedAt: '2026-10-16T00:00:00.000Z',
      }),
    ).toThrow(MediaNotFoundError);
    const count = db.prepare('SELECT COUNT(*) c FROM media_provider_link').get() as { c: number };
    expect(count.c).toBe(0);
    db.close();
  });

  test('unlink：按 (mediaId, platform) 寻址，返回值语义与残留一致', () => {
    const { db, repo } = freshMediaRepo();
    repo.upsert(baseSnapshot(), 0);
    repo.link({
      mediaId: 'media-1',
      platform: 'douban',
      providerId: '1292052',
      updatedAt: '2026-10-16T00:00:00.000Z',
    });
    expect(repo.unlink('media-1', 'imdb')).toBe(false);
    expect(repo.unlink('media-1', 'douban')).toBe(true);
    expect(repo.unlink('media-1', 'douban')).toBe(false);
    expect(repo.linksFor('media-1')).toEqual([]);
    expect(repo.findLinkByProvider('douban', '1292052')).toBeNull();
    db.close();
  });

  test('幂等登记保留窗口：upsert 时清理过期行，保留窗口内操作', () => {
    const { db, repo } = freshMediaRepo();
    const expired = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO media_operation (operation_id, media_id, record_version, created_at) VALUES (?, ?, ?, ?)',
    ).run('op-expired', 'media-1', 1, expired);
    repo.upsert(baseSnapshot({ updatedAt: new Date().toISOString() }), 0, 'op-fresh');
    const rows = (
      db.prepare('SELECT operation_id FROM media_operation ORDER BY operation_id').all() as Array<{
        operation_id: string;
      }>
    ).map((row) => row.operation_id);
    expect(rows).toContain('op-fresh');
    expect(rows).not.toContain('op-expired');
    db.close();
  });

  test('createWithLinks：主体/link/幂等登记同事务；link 冲突整体回滚', () => {
    const { db, repo } = freshMediaRepo();
    const at = new Date().toISOString();
    repo.upsert(baseSnapshot({ id: 'other', updatedAt: at }), 0);
    repo.link({ mediaId: 'other', platform: 'tmdb', providerId: '157336', updatedAt: at });

    expect(() =>
      repo.createWithLinks(
        baseSnapshot({ id: 'media-rollback', updatedAt: at }),
        [{ platform: 'tmdb', providerId: '157336', updatedAt: at }],
        'op-rollback',
      ),
    ).toThrow(ProviderLinkConflictError);
    expect(repo.findById('media-rollback'), '冲突时主体不落库').toBeNull();
    expect(repo.findOperation('op-rollback'), '冲突时幂等登记不落库').toBeNull();

    const version = repo.createWithLinks(
      baseSnapshot({ id: 'media-atomic', updatedAt: at }),
      [{ platform: 'imdb', providerId: 'tt0816692', updatedAt: at }],
      'op-atomic',
    );
    expect(version).toBe(1);
    expect(repo.findById('media-atomic')).not.toBeNull();
    expect(repo.linksFor('media-atomic')).toHaveLength(1);
    expect(repo.findOperation('op-atomic')?.recordVersion).toBe(1);
    db.close();
  });

  test('deleteById：CAS 版本、级联 mark_links/provider_link/media_operation、幂等不存在', () => {
    const { db, repo } = freshMediaRepo();
    const at = '2026-12-12T00:00:00.000Z';
    repo.createWithLinks(
      baseSnapshot({ updatedAt: at }),
      [{ platform: 'tmdb', providerId: '157336', updatedAt: at }],
      'op-delete',
    );
    db.prepare('INSERT INTO mark_links (mediaId, markId, createdAt) VALUES (?, ?, ?)').run(
      'media-1',
      'mark-1',
      at,
    );

    expect(() => repo.deleteById('media-1', 0)).toThrow(MediaVersionConflictError);
    expect(repo.findById('media-1'), '版本不匹配不删除').not.toBeNull();

    expect(repo.deleteById('media-1', 1)).toBe(true);
    expect(repo.findById('media-1')).toBeNull();
    expect(repo.linksFor('media-1')).toEqual([]);
    expect(repo.findOperation('op-delete'), '幂等登记随主体删除').toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM mark_links').get()).toEqual({ n: 0 });
    expect(repo.deleteById('media-1', 1), '幂等：不存在返回 false').toBe(false);
    db.close();
  });

  test('自定义保留窗口：操作超过配置天数即清理', () => {
    const db = openDatabase(':memory:');
    migrate(db);
    const repo = new SqliteMediaRepository(db, { operationRetentionDays: 1 });
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare(
      'INSERT INTO media_operation (operation_id, media_id, record_version, created_at) VALUES (?, ?, ?, ?)',
    ).run('op-custom-old', 'media-custom', 1, old);
    repo.upsert(
      baseSnapshot({ id: 'media-custom', updatedAt: new Date().toISOString() }),
      0,
      'op-custom-new',
    );
    const rows = db.prepare('SELECT operation_id FROM media_operation').all() as Array<{
      operation_id: string;
    }>;
    expect(rows.map((row) => row.operation_id)).toEqual(['op-custom-new']);
    db.close();
  });
});
