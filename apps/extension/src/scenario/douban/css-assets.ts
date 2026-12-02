/**
 * 注入层 CSS 资源加载器（ADR-086）：45 个 CSS chunk 从 bundle 迁到 `douban-css/*.css`。
 *
 * 背景：`douban-main.js` 曾 1010.5 KiB，其中 **268 KB 是 CSS 文本**（`css-map.ts` 的 45 个 `?raw`），
 * 每个页面只需要 6–8 块（≈60 KB）。ADR-085 试过 Vite `?url` + `chrome.runtime.getURL`：
 * 体积降到 743.6 KiB 但**样式进不去页面** —— WXT 把 `?url` emit 成 `content-scripts/<entry><N>.css`，
 * bundle 里没有可解析的引用。本轮改为**构建前同步到 WXT publicDir**（`scripts/copy-douban-css.mjs`）→
 * `dist/<browser>/douban-css/`，运行时路径完全可预测。
 *
 * 失败策略（ADR-085 的教训）：载入失败**必须让调用方知道**——返回 `null` 并告警，
 * 由 `composeStylesForPageLazy` 收集缺口；配套的 `x137`/`x138` e2e 断言样式真的生效，
 * 不允许「页面能挂、样式全丢」这种静默降级。
 */

import { warnLog } from '@/libraries/utils/logger';

/** 资源目录（`chrome.runtime.getURL('douban-css/<name>.css')`）。 */
const ASSET_DIR = 'douban-css';

/** `?raw` 时代的 chunk 名（与 `css-composer` 的 preset 一一对应）。 */
export const CSS_CHUNK_NAMES = [
  'static-tokens',
  'design-tokens',
  'theme',
  'base',
  'breakpoints',
  'homepage',
  'music-homepage',
  'book-homepage',
  'book-profile',
  'genre',
  'artists-overview',
  'search',
  'detail',
  'photos',
  'trailer',
  'celebrities',
  'personage',
  'personage-creations',
  'user-profile',
  'movie-profile',
  'music-profile',
  'doulists',
  'doulist-detail',
  'user-media',
  'user-celebrities',
  'user-reviews',
  'book-reviews',
  'userbar',
  'review-detail',
  'book-review-detail',
  'book-collect',
  'paginator',
  'book-authors',
  'albums',
  'game-detail',
  'game-collect',
  'game-explore',
  'page-layout',
  'interest',
  'media-chips',
  'series',
  'music-collect',
  'titlebar',
  'empty-state',
  'statbar',
] as const;

export type CssChunkName = (typeof CSS_CHUNK_NAMES)[number];

/** chunk 名 → 资源文件名（`static-tokens` 来自 web-ui 的 `tokens.static.css`）。 */
const FILE_BY_CHUNK: Record<string, string> = {
  'static-tokens': 'tokens.static.css',
};

const cache = new Map<string, string>();

/** 测试可替换的取文本实现（默认 `chrome.runtime.getURL` + `fetch`）。 */
export type CssChunkFetcher = (url: string) => Promise<string>;

const defaultFetcher: CssChunkFetcher = async (url) => {
  const absolute =
    typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL(url) : url;
  const response = await fetch(absolute);
  if (!response.ok) throw new Error(`${url} → HTTP ${response.status}`);
  return response.text();
};

let fetcher: CssChunkFetcher = defaultFetcher;

/** 只给测试用：替换取文本实现（传 `null` 复位并清缓存）。 */
export function setCssChunkFetcherForTests(next: CssChunkFetcher | null): void {
  fetcher = next ?? defaultFetcher;
  cache.clear();
}

/** 资源相对路径（便于断言与日志）。 */
export function cssChunkUrl(name: string): string {
  const file = FILE_BY_CHUNK[name] ?? `${name}.css`;
  return `${ASSET_DIR}/${file}`;
}

/**
 * 取一个 CSS chunk 的文本；失败返回 `null`（调用方据此统计缺口）。
 *
 * 不抛异常：一块样式缺失不应该让整页 overlay 挂掉，但**缺口必须可观测**——
 * `composeStylesForPageLazy` 会把缺的名字交给 `onMissing`。
 */
export async function loadCssChunk(name: string): Promise<string | null> {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  const url = cssChunkUrl(name);
  try {
    const text = await fetcher(url);
    cache.set(name, text);
    return text;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    warnLog('[UMM] CSS chunk load failed:', name, url, message);
    return null;
  }
}

/**
 * 并发载入多个 chunk。
 *
 * @returns `chunks`（成功的「名字 → 文本」）与 `missing`（失败的 chunk 名）。
 */
export async function loadCssChunks(
  names: readonly string[],
): Promise<{ chunks: Record<string, string>; missing: string[] }> {
  const texts = await Promise.all(names.map((name) => loadCssChunk(name)));
  const chunks: Record<string, string> = {};
  const missing: string[] = [];
  names.forEach((name, index) => {
    const text = texts[index];
    if (text === undefined || text === null) missing.push(name);
    else chunks[name] = text;
  });
  return { chunks, missing };
}

/** 只给测试用：当前缓存命中数（用于断言「同一页面不重复 fetch」）。 */
export function cssChunkCacheSize(): number {
  return cache.size;
}
