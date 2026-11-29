import { test, expect } from '@playwright/test';
import { StoreRecord } from '@umm/domain/record/store-record';
import type { StoreRecordSnapshot } from '@umm/domain/record/store-record';
import { MediaId } from '@umm/domain/identity/media-id';

test.describe('StoreRecord aggregate', () => {
  test('fresh creates a record with NONE status and unrated', () => {
    const r = StoreRecord.fresh('https://movie.douban.com/subject/1292052/');
    expect(r.url).toBe('https://movie.douban.com/subject/1292052/');
    expect(r.status.toNumber()).toBe(0);
    expect(r.rating.isUnrated).toBe(true);
    expect(r.comment).toBeUndefined();
    expect(r.linkedIds).toEqual({});
  });

  test('fresh with linkedIds', () => {
    const r = StoreRecord.fresh('https://imdb.com/title/tt1375666/', { douban: 'movie::1292052' });
    expect(r.linkedIds).toEqual({ douban: 'movie::1292052' });
  });

  test('markAsWatched sets status to DONE', () => {
    const r = StoreRecord.fresh('https://example.com/');
    const watched = r.markAsWatched();
    expect(watched.status.isDone).toBe(true);
    expect(r.status.isNone).toBe(true); // original unchanged
  });

  test('markAsWishlisted sets status to WISHLIST', () => {
    const r = StoreRecord.fresh('https://example.com/');
    const wishlisted = r.markAsWishlisted();
    expect(wishlisted.status.isWishlist).toBe(true);
  });

  test('clearStatus resets to NONE', () => {
    const r = StoreRecord.fresh('https://example.com/').markAsWatched();
    const cleared = r.clearStatus();
    expect(cleared.status.isNone).toBe(true);
  });

  test('immutability: markAsWatched creates new instance', () => {
    const original = StoreRecord.fresh('https://example.com/');
    const watched = original.markAsWatched();
    expect(original).not.toBe(watched);
    expect(original.status.toNumber()).toBe(0);
    expect(watched.status.toNumber()).toBe(2);
  });

  test('toSnapshot produces serializable plain object', () => {
    const r = StoreRecord.fresh('https://example.com/', { imdb: 'movie::tt1375666' });
    const snapshot = r.toSnapshot();
    expect(snapshot.url).toBe('https://example.com/');
    expect(snapshot.status).toBe(0);
    expect(snapshot.rating).toBe(0);
    expect(snapshot.linkedIds).toEqual({ imdb: 'movie::tt1375666' });
    // No class-specific methods
    const bag = snapshot as unknown as Record<string, unknown>;
    expect(typeof bag.markAsWatched).toBe('undefined');
  });

  test('fromSnapshot reconstructs domain object', () => {
    const snapshot: StoreRecordSnapshot = {
      url: 'https://movie.douban.com/subject/1292052/',
      status: 2,
      rating: 7,
      comment: 'Great movie',
      updatedAt: '2026-07-19T00:00:00.000Z',
      linkedIds: { imdb: 'movie::tt1375666' },
      recordVersion: 3,
    };
    const r = StoreRecord.fromSnapshot(snapshot);
    expect(r.url).toBe(snapshot.url);
    expect(r.status.toNumber()).toBe(2);
    expect(r.rating.toNumber()).toBe(7);
    expect(r.comment).toBe('Great movie');
    expect(r.linkedIds).toEqual({ imdb: 'movie::tt1375666' });
    expect(r.recordVersion).toBe(3);
  });

  test('fromSnapshot handles missing optional fields', () => {
    const snapshot: StoreRecordSnapshot = {
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-07-19T00:00:00.000Z',
      linkedIds: {},
    };
    const r = StoreRecord.fromSnapshot(snapshot);
    expect(r.comment).toBeUndefined();
    expect(r.schemaVersion).toBeUndefined();
    expect(r.recordVersion).toBeUndefined();
  });

  test('isWatched returns true only for status DONE', () => {
    const none = StoreRecord.fresh('https://example.com/');
    expect(none.isWatched).toBe(false);
    expect(none.markAsWatched().isWatched).toBe(true);
    expect(none.markAsWishlisted().isWatched).toBe(false);
  });

  test('isRated delegates to Rating', () => {
    const r = StoreRecord.fresh('https://example.com/');
    expect(r.isRated).toBe(false);
  });

  test('P4-2a：fresh 携带内部稳定 id，快照往返保真', () => {
    const r = StoreRecord.fresh('https://example.com/');
    expect(r.id).toBeDefined();
    const back = StoreRecord.fromSnapshot(r.toSnapshot());
    expect(back.id?.toString()).toBe(r.id?.toString());
  });

  test('P4-2a：状态/评分/链接变更全程保留 id', () => {
    const r = StoreRecord.fresh('https://example.com/');
    const id = r.id?.toString();
    const changed = r.markAsWatched().updateRating(8).addLink('imdb', 'movie::tt1');
    expect(changed.id?.toString()).toBe(id);
    expect(changed.toSnapshot().id).toBe(id);
  });

  test('P4-2a：遗留行（无 id）合法缺席；withId 补戳且不触碰 updatedAt', () => {
    const snapshot: StoreRecordSnapshot = {
      url: 'https://example.com/legacy',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
    };
    const r = StoreRecord.fromSnapshot(snapshot);
    expect(r.id).toBeUndefined();
    const stamped = r.withId(MediaId.generate());
    expect(stamped.id).toBeDefined();
    // 身份补戳非用户编辑：不得改写 updatedAt（防污染 WebDAV 较新者胜语义）
    expect(stamped.updatedAt).toBe(snapshot.updatedAt);
    expect(r.id).toBeUndefined(); // 原实例不动
  });

  test('P4-2a：fromSnapshot 不采信非法 id（视为缺席）', () => {
    const r = StoreRecord.fromSnapshot({
      id: 'has space',
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
    });
    expect(r.id).toBeUndefined();
  });

  test('P4-2b：primaryPlatform 往返 + withPrimaryPlatform（用户编辑触碰 updatedAt；同值幂等）', () => {
    // 预置旧时间戳做基准：断言「时间前进」不能拿同一毫秒内的两次即时取时比较（会相等）。
    const r = StoreRecord.fromSnapshot({
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
    });
    expect(r.primaryPlatform).toBeUndefined();
    const set = r.withPrimaryPlatform('imdb');
    expect(set.primaryPlatform?.toString()).toBe('imdb');
    // 用户编辑（非身份补戳）→ updatedAt 前进
    expect(set.updatedAt).not.toBe(r.updatedAt);
    expect(Date.parse(set.updatedAt)).toBeGreaterThan(Date.parse(r.updatedAt));
    expect(set.withPrimaryPlatform('imdb')).toBe(set);
    expect(StoreRecord.fromSnapshot(set.toSnapshot()).primaryPlatform?.toString()).toBe('imdb');
    expect(() => r.withPrimaryPlatform('')).toThrow(RangeError);
  });

  test('P4-2b：sources 快照往返（浅拷贝冻结）且变更路径不丢', () => {
    const rec = StoreRecord.fromSnapshot({
      url: 'https://example.com/',
      status: 0,
      rating: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedIds: {},
      sources: { title: { source: 'douban', at: '2026-01-01T00:00:00.000Z' } },
    });
    expect(rec.sources?.title?.source).toBe('douban');
    expect(Object.isFrozen(rec.sources)).toBe(true);
    const changed = rec.markAsWatched();
    expect(changed.toSnapshot().sources?.title?.source).toBe('douban');
  });
});
