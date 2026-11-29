import { test, expect } from '@playwright/test';
import {
  MEDIA_MERGE_FIELDS,
  mergeMediaEntity,
  resolveMediaField,
} from '@umm/domain/media/media-merge';
import { MediaEntity } from '@umm/domain/media/media-entity';
import type { MetadataSource } from '@umm/domain/record/metadata-sources';

const T0 = '2026-10-16T12:00:00.000Z';
const T1 = '2026-10-16T13:00:00.000Z'; // 晚于 T0
const T2 = '2026-10-16T11:00:00.000Z'; // 早于 T0

const registration = (source: string, at: string, manual?: true): MetadataSource =>
  manual ? { source, at, manual } : { source, at };

const entityWith = (
  fields: Partial<Parameters<typeof MediaEntity.fromSnapshot>[0]> = {},
): MediaEntity =>
  MediaEntity.fromSnapshot({
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'movie',
    status: 0,
    rating: 0,
    genres: [],
    locked: false,
    updatedAt: T0,
    ...fields,
  });

test.describe('media 字段级冲突合并（@umm/domain · ADR-031 D4 规则表）', () => {
  test('字段集：元数据 9 + 追踪 3；kind/id/锁定/来源不在合并轴', () => {
    expect(MEDIA_MERGE_FIELDS).toEqual([
      'title',
      'originalTitle',
      'year',
      'summary',
      'posterUrl',
      'backdropUrl',
      'genres',
      'runtime',
      'seasons',
      'status',
      'rating',
      'comment',
    ]);
  });

  test('absent ⊕ X：任一侧缺席，另一侧原样胜出（无碰撞无决胜）', () => {
    // 当前缺席 +  incoming 到达 ⇒ incoming 胜（changed）。
    const fresh = resolveMediaField(undefined, { value: 'v', source: 'douban', at: T0 });
    expect(fresh).toEqual({ value: 'v', registration: registration('douban', T0), changed: true });
    // incoming 不碰该字段 ⇒ 现值原样（changed = false）。
    const keep = resolveMediaField(
      { value: 'v', registration: registration('douban', T0) },
      undefined,
    );
    expect(keep).toEqual({ value: 'v', registration: registration('douban', T0), changed: false });
    // 两侧皆缺席 ⇒ undefined。
    expect(resolveMediaField(undefined, undefined)).toBeUndefined();
  });

  test('manual ⊕ collected：manual 胜（无论时间先后——用户观点不被机器覆盖）', () => {
    const current = { value: 'user-edit', registration: registration('manual', T2, true) };
    // 采集方时间更晚也不行。
    const late = resolveMediaField(current, { value: 'collected', source: 'douban', at: T1 });
    expect(late).toEqual({
      value: 'user-edit',
      registration: registration('manual', T2, true),
      changed: false,
    });
    // 采集方时间更早同样不行。
    const early = resolveMediaField(current, { value: 'collected', source: 'douban', at: T2 });
    expect(early?.value).toBe('user-edit');
    expect(early?.changed).toBe(false);
  });

  test('collected ⊕ manual：manual 胜（晚到的手工编辑覆盖采集值）', () => {
    const out = resolveMediaField(
      { value: 'collected', registration: registration('douban', T1) },
      { value: 'user-edit', source: 'manual', at: T2 }, // 手工时间更早也胜——异类相撞 manual 优先
    );
    expect(out).toEqual({
      value: 'user-edit',
      registration: registration('manual', T2, true),
      changed: true,
    });
  });

  test('collected ⊕ collected：at 晚者胜；同时刻不换手', () => {
    const current = { value: 'old', registration: registration('douban', T0) };
    const later = resolveMediaField(current, { value: 'new', source: 'imdb', at: T1 });
    expect(later).toEqual({ value: 'new', registration: registration('imdb', T1), changed: true });
    const earlier = resolveMediaField(current, { value: 'new', source: 'imdb', at: T2 });
    expect(earlier).toEqual({
      value: 'old',
      registration: registration('douban', T0),
      changed: false,
    });
    const tie = resolveMediaField(current, { value: 'new', source: 'imdb', at: T0 });
    expect(tie?.changed).toBe(false);
    expect(tie?.value).toBe('old');
  });

  test('manual ⊕ manual：at 晚者胜；同时刻不换手', () => {
    const current = { value: 'old-manual', registration: registration('manual', T0, true) };
    const later = resolveMediaField(current, { value: 'new-manual', source: 'manual', at: T1 });
    expect(later).toEqual({
      value: 'new-manual',
      registration: registration('manual', T1, true),
      changed: true,
    });
    const tie = resolveMediaField(current, { value: 'new-manual', source: 'manual', at: T0 });
    expect(tie?.changed).toBe(false);
  });

  test('mergeMediaEntity：单字段合并换手 ⇒ 新实体 + 值/登记/updatedAt 全更新', () => {
    const current = entityWith({
      title: '旧标题',
      sources: { title: registration('douban', T0) },
    });
    const merged = mergeMediaEntity(current, {
      fields: { title: '新标题' },
      source: 'imdb',
      at: T1,
    });
    expect(merged).not.toBe(current);
    expect(merged.title).toBe('新标题');
    expect(merged.sources?.title).toEqual(registration('imdb', T1));
    expect(merged.updatedAt).toBe(T1);
    expect(current.title).toBe('旧标题'); // 原实例不动
  });

  test('mergeMediaEntity：manual 字段不被采集覆盖，其余字段照常合并', () => {
    const current = entityWith({
      title: '用户改的标题',
      summary: '采集简介',
      sources: {
        title: registration('manual', T2, true),
        summary: registration('douban', T2),
      },
    });
    const merged = mergeMediaEntity(current, {
      fields: { title: '采集标题', summary: '新采集简介' },
      source: 'douban',
      at: T1,
    });
    expect(merged.title).toBe('用户改的标题'); // manual 胜
    expect(merged.summary).toBe('新采集简介'); // collected 晚者胜
    expect(merged.sources?.title).toEqual(registration('manual', T2, true));
    expect(merged.sources?.summary).toEqual(registration('douban', T1));
  });

  test('mergeMediaEntity：值相同的迟到写入 ⇒ 原样返回同一实例（防版本噪声）', () => {
    const current = entityWith({
      title: '同值',
      sources: { title: registration('douban', T0) },
    });
    const merged = mergeMediaEntity(current, {
      fields: { title: '同值' },
      source: 'imdb',
      at: T1,
    });
    expect(merged).toBe(current); // 引用相等——无换手
    const genresSame = mergeMediaEntity(entityWith({ genres: ['剧情'] }), {
      fields: { genres: ['剧情'] },
      source: 'imdb',
      at: T1,
    });
    expect(genresSame.genres).toEqual(['剧情']);
  });

  test('mergeMediaEntity：genres 逐元素比较（顺序不同 = 换手）', () => {
    const current = entityWith({ genres: ['剧情', '犯罪'] });
    const merged = mergeMediaEntity(current, {
      fields: { genres: ['犯罪', '剧情'] },
      source: 'imdb',
      at: T1,
    });
    expect(merged).not.toBe(current);
    expect(merged.genres).toEqual(['犯罪', '剧情']);
  });

  test('mergeMediaEntity：sources 登记随胜出方落键/更新（无历史不清壳）', () => {
    const current = entityWith();
    const merged = mergeMediaEntity(current, {
      fields: { title: '新标题' },
      source: 'douban',
      at: T1,
    });
    expect(merged.sources).toEqual({ title: registration('douban', T1) });
    // 合并后清空全部字段的场景：sources 键随最后一个登记删除而消失。
    const cleared = mergeMediaEntity(merged, {
      fields: { title: '用户清空' },
      source: 'manual',
      at: T1,
    });
    expect(cleared.sources?.title).toEqual(registration('manual', T1, true));
  });

  test('mergeMediaEntity：status/rating/comment 同样走决胜（追踪字段不豁免）', () => {
    const current = entityWith({
      status: 2,
      rating: 8,
      sources: { status: registration('manual', T2, true) },
    });
    const merged = mergeMediaEntity(current, {
      fields: { status: 1, rating: 9 },
      source: 'douban',
      at: T1,
    });
    expect(merged.status.code).toBe(2); // manual 保护
    expect(merged.rating.toNumber()).toBe(9); // 无登记 ⇒ 晚到采集胜
  });
});
