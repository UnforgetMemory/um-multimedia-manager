/** 商品封面三比例自适应：把图片既可能同步完成（data URI/缓存）也可能异步 load 的情况统一处理。 */
import { computed, nextTick, onMounted, ref, watch, type Ref } from 'vue';
import { classifyProductCover, kindCoverAspect } from './media-kind-presentation';

interface CoverMedia {
  id: string;
  kind: string;
  posterUrl: string | null;
}

/**
 * @param media 当前条目（kind/id/posterUrl 用于重置与判断类型）
 * @param img 模板里的封面 img ref（用于 mounted 时检查已 complete 的图片）
 */
export function useProductCoverAspect(media: Ref<CoverMedia>, img: Ref<HTMLImageElement | null>) {
  const productAspect = ref<string | null>(null);

  const coverAspect = computed(() =>
    media.value.kind === 'product'
      ? (productAspect.value ?? kindCoverAspect('product'))
      : kindCoverAspect(media.value.kind),
  );

  function applyCoverAspect(): void {
    const el = img.value;
    if (!el || media.value.kind !== 'product') return;
    if (!el.complete || el.naturalWidth === 0 || el.naturalHeight === 0) return;
    productAspect.value = classifyProductCover(el.naturalWidth, el.naturalHeight);
  }

  function onCoverLoad(event: Event): void {
    const el = event.target as HTMLImageElement | null;
    if (!el || media.value.kind !== 'product') return;
    productAspect.value = classifyProductCover(el.naturalWidth, el.naturalHeight);
  }

  // data: URI / 缓存图片可能在 Vue 挂载监听器前就已完成加载。
  onMounted(applyCoverAspect);

  watch(
    () => [media.value.id, media.value.posterUrl],
    async () => {
      productAspect.value = null;
      await nextTick();
      applyCoverAspect();
    },
  );

  return { coverAspect, onCoverLoad };
}
