import { test, expect } from '@playwright/test';
import { MediaEntity } from '@umm/domain/media/media-entity';
import { MediaId } from '@umm/domain/identity/media-id';
import { MediaType } from '@umm/domain/platform/media-type';
import { Rating } from '@umm/domain/record/rating';
import { Status } from '@umm/domain/record/status';

const AT = '2026-10-16T12:00:00.000Z';

const fullSnapshot = () => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'movie' as const,
  title: '肖申克的救赎',
  originalTitle: 'The Shawshank Redemption',
  year: 1994,
  summary: '希望让人自由。',
  posterUrl: 'https://example.test/poster.jpg',
  backdropUrl: 'https://example.test/backdrop.jpg',
  genres: ['剧情', '犯罪'],
  runtime: 142,
  status: 2,
  rating: 10,
  comment: 'N 刷',
  locked: true,
  lockedAt: AT,
  primaryPlatform: 'douban',
  sources: { title: { source: 'manual', at: AT, manual: true } },
  origin: 'manual',
  schemaVersion: 3,
  recordVersion: 7,
  updatedAt: AT,
});

test.describe('MediaEntity 聚合根（@umm/domain · ADR-031 W-C）', () => {
  test('fresh：生成 MediaId，默认值齐全（NONE/UNRATED/[]/未锁）', () => {
    const entity = MediaEntity.fresh({ kind: 'movie' });
    expect(entity.id).toBeInstanceOf(MediaId);
    expect(entity.id.value).toMatch(/^[0-9a-f-]{36}$/);
    expect(entity.kind.id).toBe('movie');
    expect(entity.status.code).toBe(0);
    expect(entity.rating.toNumber()).toBe(0);
    expect(entity.genres).toEqual([]);
    expect(entity.locked).toBe(false);
    expect(entity.lockedAt).toBeUndefined();
    expect(entity.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  test('fromSnapshot → toSnapshot 往返：全字段保真（含只读冻结）', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    expect(entity.toSnapshot()).toEqual(fullSnapshot());
    expect(Object.isFrozen(entity)).toBe(true);
    expect(Object.isFrozen(entity.genres)).toBe(true);
    // 快照是副本：改快照不动聚合根。
    const snap = entity.toSnapshot();
    snap.genres.push('越狱');
    expect(entity.genres).toEqual(['剧情', '犯罪']);
  });

  test('fromSnapshot 容错：status/rating 越界回落、platform 空值回落；kind 非法抛错', () => {
    const tolerant = MediaEntity.fromSnapshot({
      ...fullSnapshot(),
      status: 99,
      rating: 99,
      primaryPlatform: '',
    });
    expect(tolerant.status.code).toBe(0);
    expect(tolerant.rating.toNumber()).toBe(0);
    expect(tolerant.primaryPlatform).toBeUndefined();
    expect(() => MediaEntity.fromSnapshot({ ...fullSnapshot(), kind: 'adult' as never })).toThrow(
      RangeError,
    );
    expect(() => MediaEntity.fromSnapshot({ ...fullSnapshot(), id: '   ' })).toThrow(RangeError);
  });

  test('不可变：变更方法返回新实例，原实例不动', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    const next = entity.withStatus(3, '2026-10-16T13:00:00.000Z');
    expect(next).not.toBe(entity);
    expect(entity.status.code).toBe(2);
    expect(next.status.code).toBe(3);
    expect(next.updatedAt).toBe('2026-10-16T13:00:00.000Z');
  });

  test('withMetadata：设值 / null 清空 / 缺席键不动 / updatedAt 取 at', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    const next = entity.withMetadata(
      { title: '新月罚罪', year: null, summary: '换简介', runtime: 150 },
      '2026-10-16T14:00:00.000Z',
    );
    expect(next.title).toBe('新月罚罪');
    expect(next.year).toBeUndefined(); // null = 清空
    expect(next.summary).toBe('换简介');
    expect(next.runtime).toBe(150);
    expect(next.posterUrl).toBe(entity.posterUrl); // 缺席键不动
    expect(next.genres).toEqual(['剧情', '犯罪']);
    expect(next.updatedAt).toBe('2026-10-16T14:00:00.000Z');
    expect(next.toSnapshot().year).toBeUndefined();
    // genres 以数组替换（拷贝，不共享入参数组）。
    const patched = entity.withMetadata({ genres: ['剧情'] }, AT);
    expect(patched.genres).toEqual(['剧情']);
    expect(entity.genres).toEqual(['剧情', '犯罪']);
  });

  test('状态/评分/评论变更；无变化返回同一实例（引用相等）', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    expect(entity.withStatus(2, AT)).toBe(entity);
    expect(entity.updateRating(10, AT)).toBe(entity);
    expect(entity.withComment('N 刷', AT)).toBe(entity);
    expect(entity.updateRating(9, AT).rating.toNumber()).toBe(9);
    expect(entity.withComment(undefined, AT).comment).toBeUndefined();
    expect(() => entity.updateRating(11, AT)).toThrow(RangeError);
  });

  test('withLocked：置位记 lockedAt，撤销清 lockedAt，无变化原样返回', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    expect(entity.withLocked(true, AT)).toBe(entity);
    const unlocked = entity.withLocked(false, '2026-10-16T15:00:00.000Z');
    expect(unlocked.locked).toBe(false);
    expect(unlocked.lockedAt).toBeUndefined();
    const relocked = unlocked.withLocked(true, '2026-10-16T16:00:00.000Z');
    expect(relocked.lockedAt).toBe('2026-10-16T16:00:00.000Z');
    expect(entity.locked).toBe(true); // 原实例不动
  });

  test('withPrimaryPlatform：合法平台设置；空串抛错（未知平台按设计放宽——isKnown 区分）', () => {
    const entity = MediaEntity.fromSnapshot(fullSnapshot());
    expect(entity.withPrimaryPlatform('imdb', AT).primaryPlatform?.id).toBe('imdb');
    expect(entity.withPrimaryPlatform('douban', AT)).toBe(entity); // 同值无变化
    // Platform.fromString 刻意接受未知非空平台（未来平台优雅降级）；仅空串非法。
    expect(entity.withPrimaryPlatform('future-platform', AT).primaryPlatform?.isKnown).toBe(false);
    expect(() => entity.withPrimaryPlatform('', AT)).toThrow(RangeError);
  });

  test('值对象入参：Status/Rating/MediaType/MediaId 实例与 plain 等价', () => {
    const viaObjects = new MediaEntity({
      id: MediaId.fromString(fullSnapshot().id)!,
      kind: MediaType.MOVIE,
      status: Status.DONE,
      rating: Rating.require(10),
      updatedAt: AT,
    });
    const viaPlain = MediaEntity.fromSnapshot({
      ...fullSnapshot(),
      title: undefined,
      originalTitle: undefined,
      year: undefined,
      summary: undefined,
      posterUrl: undefined,
      backdropUrl: undefined,
      genres: [],
      runtime: undefined,
      comment: undefined,
      locked: false,
      lockedAt: undefined,
      primaryPlatform: undefined,
      sources: undefined,
      origin: undefined,
      schemaVersion: undefined,
      recordVersion: undefined,
    });
    expect(viaObjects.toSnapshot()).toEqual(viaPlain.toSnapshot());
  });
});
