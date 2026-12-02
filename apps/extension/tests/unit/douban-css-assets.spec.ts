/**
 * 注入层 CSS 资源加载器（`css-assets.ts`）的契约（ADR-086）。
 *
 * 为什么值得单测：这套 loader 是「样式能不能到页面」的**唯一通道**，而 ADR-085 的翻车方式
 * 恰恰是它把 fetch 失败吞掉了——页面照常挂载、样式全丢、构建与体积指标全绿。
 * 因此这里用**真实调用**钉住三件事：
 *   1. 成功的块进缓存，重复调用不再 fetch（同一页面重试/重挂不重复下载）；
 *   2. 失败的块返回 `null` 并进入 `missing`（调用方据此告警 + e2e 断言 computed 值）；
 *   3. 资源路径固定可预测（`douban-css/<name>.css`，`static-tokens` → `tokens.static.css`）。
 */
import { expect, test } from '@playwright/test';
import {
  CSS_CHUNK_NAMES,
  cssChunkUrl,
  cssChunkCacheSize,
  loadCssChunk,
  loadCssChunks,
  setCssChunkFetcherForTests,
} from '@/scenario/douban/css-assets';

test.describe('注入层 CSS 资源（css-assets）', () => {
  test.afterEach(() => setCssChunkFetcherForTests(null));

  test('登记表覆盖 45 个 chunk，且共享基线块都在', () => {
    expect(CSS_CHUNK_NAMES.length, 'chunk 数量').toBe(45);
    for (const shared of [
      'static-tokens',
      'design-tokens',
      'theme',
      'breakpoints',
      'page-layout',
      'base',
    ]) {
      expect(CSS_CHUNK_NAMES as readonly string[], `登记表缺少共享块 ${shared}`).toContain(shared);
    }
  });

  test('资源路径可预测：douban-css/<name>.css；static-tokens 走 tokens.static.css', () => {
    expect(cssChunkUrl('base')).toBe('douban-css/base.css');
    expect(cssChunkUrl('static-tokens')).toBe('douban-css/tokens.static.css');
  });

  test('成功路径：文本进缓存，重复调用只 fetch 一次', async () => {
    const calls: string[] = [];
    setCssChunkFetcherForTests(async (url) => {
      calls.push(url);
      return `/* ${url} */`;
    });

    const first = await loadCssChunk('base');
    const second = await loadCssChunk('base');

    expect(first).toBe('/* douban-css/base.css */');
    expect(second).toBe(first);
    expect(calls, '同一 chunk 只下载一次').toEqual(['douban-css/base.css']);
    expect(cssChunkCacheSize()).toBe(1);
  });

  test('失败路径：返回 null 且进入 missing（不允许静默吞掉）', async () => {
    setCssChunkFetcherForTests(async (url) => {
      if (url.includes('detail')) throw new Error(`HTTP 404: ${url}`);
      return '/* ok */';
    });

    const single = await loadCssChunk('detail');
    expect(single, '单块失败返回 null').toBeNull();

    const { chunks, missing } = await loadCssChunks(['base', 'detail', 'theme']);
    expect(Object.keys(chunks).sort()).toEqual(['base', 'theme']);
    expect(missing, '缺口必须回传给调用方').toEqual(['detail']);
  });
});
