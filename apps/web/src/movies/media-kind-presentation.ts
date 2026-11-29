/** 媒体类型的呈现差异（卡片/详情/表单共用）：图标、时长语义、字段显隐。 */
import type { MediaKind } from '@umm/contracts/api-media';

export type KindIconName = 'film' | 'tv' | 'music' | 'book' | 'game' | 'product';

const ICON_BY_KIND: Record<string, KindIconName> = {
  movie: 'film',
  tv: 'tv',
  music: 'music',
  book: 'book',
  game: 'game',
  product: 'product',
};

export function kindIcon(kind: string): KindIconName {
  return ICON_BY_KIND[kind] ?? 'film';
}

/** 只有 movie/tv 保留「片长/单集时长」字段；音乐/图书/游戏没有时长语义。 */
export function kindHasRuntime(kind: string): boolean {
  return kind === 'movie' || kind === 'tv';
}

/** 卡片上的时长单位：剧集用「分钟/集」，其余用「分钟」。 */
export function kindRuntimeSuffixKey(kind: string): string {
  return kind === 'tv' ? 'mv.card.minutesPerEpisode' : 'mv.card.minutes';
}

/**
 * 封面比例默认值：音乐专辑 1:1、商品默认 1:1（实际按图片比例自适应三种），
 * 其余类型沿用海报/封面竖版 2:3。返回 CSS aspect-ratio 字符串。
 */
export function kindCoverAspect(kind: string): string {
  if (kind === 'music' || kind === 'product') return '1 / 1';
  return '2 / 3';
}

/** 商品图片支持的三种封面比例（淘宝/京东等主图常见）。 */
export const PRODUCT_COVER_ASPECTS = ['1 / 1', '3 / 4', '4 / 3'] as const;
export type ProductCoverAspect = (typeof PRODUCT_COVER_ASPECTS)[number];

/**
 * 按图片真实宽高归类到三种商品主图比例（1:1 / 3:4 / 4:3），取最近的一档。
 * 非商品类型返回默认 2:3（由 kindCoverAspect 处理，不调用此函数）。
 */
export function classifyProductCover(width: number, height: number): ProductCoverAspect {
  if (!(width > 0) || !(height > 0)) return '1 / 1';
  const ratio = width / height;
  let best: ProductCoverAspect = '1 / 1';
  let bestDistance = Infinity;
  for (const aspect of PRODUCT_COVER_ASPECTS) {
    const [w, h] = aspect.split(' / ').map(Number);
    const target = (w ?? 1) / (h ?? 1);
    const distance = Math.abs(ratio - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = aspect;
    }
  }
  return best;
}

/** 类型对应的动作动词：音乐=听、图书=读、游戏=玩、商品=买，影视=看。 */
export type KindVerb = 'watch' | 'listen' | 'read' | 'play' | 'buy';

export function kindVerb(kind: string): KindVerb {
  switch (kind) {
    case 'music':
      return 'listen';
    case 'book':
      return 'read';
    case 'game':
      return 'play';
    case 'product':
      return 'buy';
    default:
      return 'watch';
  }
}

/** 媒体类型标签的 i18n key（类型本身也是详情里的必要信息）。 */
export function kindLabelKey(kind: MediaKind | string): string {
  return `mv.kind.${kind}`;
}
