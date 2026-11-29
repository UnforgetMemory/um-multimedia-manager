import { expect, test } from '@playwright/test';
import {
  classifyProductCover,
  kindCoverAspect,
  kindVerb,
  kindHasRuntime,
  kindIcon,
  kindLabelKey,
  kindRuntimeSuffixKey,
} from '@umm/web/movies/media-kind-presentation';
import { useProductCoverAspect } from '@umm/web/movies/use-product-cover-aspect';

/** 媒体类型的呈现差异（卡片/详情/表单共用）：图标、时长语义、字段显隐。 */
test.describe('媒体类型呈现 helper', () => {
  test('商品封面 composable 已导出（供卡片/详情共用）', () => {
    expect(typeof useProductCoverAspect).toBe('function');
  });

  test('图标：五类各有专属图标，未知回退 film', () => {
    expect(kindIcon('movie')).toBe('film');
    expect(kindIcon('tv')).toBe('tv');
    expect(kindIcon('music')).toBe('music');
    expect(kindIcon('book')).toBe('book');
    expect(kindIcon('game')).toBe('game');
    expect(kindIcon('product')).toBe('product');
    expect(kindIcon('unknown')).toBe('film');
  });

  test('时长语义：仅 movie/tv 有时长字段；tv 用「分钟/集」', () => {
    expect(kindHasRuntime('movie')).toBe(true);
    expect(kindHasRuntime('tv')).toBe(true);
    expect(kindHasRuntime('music')).toBe(false);
    expect(kindHasRuntime('book')).toBe(false);
    expect(kindHasRuntime('game')).toBe(false);
    expect(kindRuntimeSuffixKey('tv')).toBe('mv.card.minutesPerEpisode');
    expect(kindRuntimeSuffixKey('movie')).toBe('mv.card.minutes');
    expect(kindRuntimeSuffixKey('book')).toBe('mv.card.minutes');
  });

  test('封面比例：音乐专辑 1:1，其余海报 2:3', () => {
    expect(kindCoverAspect('music')).toBe('1 / 1');
    expect(kindCoverAspect('movie')).toBe('2 / 3');
    expect(kindCoverAspect('tv')).toBe('2 / 3');
    expect(kindCoverAspect('book')).toBe('2 / 3');
    expect(kindCoverAspect('game')).toBe('2 / 3');
    expect(kindCoverAspect('product'), '商品默认正方形，实际按图片归类').toBe('1 / 1');
  });

  test('商品主图三种比例：1:1 / 3:4 / 4:3 取最近一档', () => {
    expect(classifyProductCover(400, 400)).toBe('1 / 1');
    expect(classifyProductCover(300, 400)).toBe('3 / 4');
    expect(classifyProductCover(400, 300)).toBe('4 / 3');
    expect(classifyProductCover(0, 0), '无尺寸回退正方形').toBe('1 / 1');
  });

  test('类型动词/状态词：音乐听、图书读、游戏玩、商品买、影视看', () => {
    expect(kindVerb('movie')).toBe('watch');
    expect(kindVerb('tv')).toBe('watch');
    expect(kindVerb('music')).toBe('listen');
    expect(kindVerb('book')).toBe('read');
    expect(kindVerb('game')).toBe('play');
    expect(kindVerb('product')).toBe('buy');
  });

  test('类型标签 key：五类映射到 mv.kind.*', () => {
    expect(kindLabelKey('movie')).toBe('mv.kind.movie');
    expect(kindLabelKey('tv')).toBe('mv.kind.tv');
    expect(kindLabelKey('music')).toBe('mv.kind.music');
    expect(kindLabelKey('book')).toBe('mv.kind.book');
    expect(kindLabelKey('game')).toBe('mv.kind.game');
  });
});
