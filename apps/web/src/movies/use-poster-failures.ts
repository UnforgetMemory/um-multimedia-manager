/**
 * 海报加载失败的本地记忆（TV 季/特别篇/分集海报共用）。
 *
 * 背景：`PosterCard` 已有 `posterFailed` 兜底（坏图 → 回落到类型图标 + 标题），
 * 但 `TvSeriesBrowser` 的三处 `<img>`（季海报 / 特别篇海报 / 分集海报）**没有**
 * `@error` 处理——海报 404 或域名失效时，用户看到的是浏览器自带的「破损图片」图标，
 * 既不美观也不告诉你这是什么。
 *
 * 这里把「失败过的 URL」记进一个集合，模板据此回落到文字占位。
 * 用 URL 作键（不是索引）：列表重排/换季时不会串。
 */
import { ref, type Ref } from 'vue';

export interface PosterFailureTracker {
  /** 该 URL 是否已加载失败。 */
  failed: (url: string | undefined | null) => boolean;
  /** 绑定到 `<img @error>`。 */
  markFailed: (url: string | undefined | null) => void;
  /** 记录数（测试/诊断用）。 */
  count: Ref<number>;
}

export function usePosterFailures(): PosterFailureTracker {
  const failedUrls = ref<Set<string>>(new Set());
  const count = ref(0);

  function failed(url: string | undefined | null): boolean {
    if (!url) return false;
    return failedUrls.value.has(url);
  }

  function markFailed(url: string | undefined | null): void {
    if (!url || failedUrls.value.has(url)) return;
    const next = new Set(failedUrls.value);
    next.add(url);
    failedUrls.value = next;
    count.value = next.size;
  }

  return { failed, markFailed, count };
}
