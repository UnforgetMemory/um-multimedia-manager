import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/**
 * Web 构建产物体积预算。
 *
 * `web:e2e` 跑在生产构建上，所以 dist 一定存在（CI 里 `web:build` 先于 e2e）。
 * 目的不是卡死体积，而是**阻止无意识膨胀**（例如误引整包依赖、重复打包、未摇树）。
 * 阈值取当前实际值 + 明显余量：超过即说明有实质变化，应当人工确认而不是默默变大。
 *
 * 当前基线（2026-11-25，gzip level 9；数值按 1024 进制，且为 dist/assets 下**全部 chunk 之和**）：
 *   JS  ~94.6 KB（raw 277.4 KB）—— 预算 120 KB gzip / 400 KB raw；
 *       其中首屏静态入口两个 chunk ≈75.9 KB gzip（详情/对话框已按需拆出，总和含懒加载 chunk；
 *       ADR-041 把 vue-i18n 运行时换成轻量 shim 后，首屏再降约 17.4 KB gzip）
 *   CSS ~14.0 KB（raw 74.2 KB）   —— 预算 25 KB gzip / 120 KB raw
 */
const DIST_ASSETS = fileURLToPath(new URL('../../dist/assets', import.meta.url));

const BUDGET = {
  jsGzip: 120 * 1024,
  cssGzip: 25 * 1024,
  jsRaw: 400 * 1024,
  cssRaw: 120 * 1024,
} as const;

interface BundleStats {
  files: string[];
  jsRaw: number;
  jsGzip: number;
  cssRaw: number;
  cssGzip: number;
}

function measure(): BundleStats {
  expect(
    statSync(DIST_ASSETS, { throwIfNoEntry: false }),
    'web 构建产物存在（先 npm run web:build）',
  ).toBeTruthy();
  const files = readdirSync(DIST_ASSETS).filter((name) => /\.(js|css)$/.test(name));
  const stats: BundleStats = { files, jsRaw: 0, jsGzip: 0, cssRaw: 0, cssGzip: 0 };
  for (const name of files) {
    const buffer = readFileSync(path.join(DIST_ASSETS, name));
    const gzip = gzipSync(buffer, { level: 9 }).length;
    if (name.endsWith('.js')) {
      stats.jsRaw += buffer.length;
      stats.jsGzip += gzip;
    } else {
      stats.cssRaw += buffer.length;
      stats.cssGzip += gzip;
    }
  }
  return stats;
}

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;

test.describe('Web 构建产物体积预算', () => {
  test('生产构建的 JS/CSS 未超出预算（防止无意膨胀）', () => {
    const stats = measure();
    expect(stats.files.length, '至少一个 JS 与一个 CSS 产物').toBeGreaterThan(1);

    expect(
      stats.jsGzip,
      `JS gzip ${kb(stats.jsGzip)} 应 ≤ ${kb(BUDGET.jsGzip)}`,
    ).toBeLessThanOrEqual(BUDGET.jsGzip);
    expect(stats.jsRaw, `JS raw ${kb(stats.jsRaw)} 应 ≤ ${kb(BUDGET.jsRaw)}`).toBeLessThanOrEqual(
      BUDGET.jsRaw,
    );
    expect(
      stats.cssGzip,
      `CSS gzip ${kb(stats.cssGzip)} 应 ≤ ${kb(BUDGET.cssGzip)}`,
    ).toBeLessThanOrEqual(BUDGET.cssGzip);
    expect(
      stats.cssRaw,
      `CSS raw ${kb(stats.cssRaw)} 应 ≤ ${kb(BUDGET.cssRaw)}`,
    ).toBeLessThanOrEqual(BUDGET.cssRaw);
  });

  test('没有把开发期依赖/源映射打进产物', () => {
    const files = readdirSync(DIST_ASSETS);
    expect(
      files.filter((name) => name.endsWith('.map')),
      '产物不含 source map',
    ).toEqual([]);
    // Vite 生产构建不应留下 dev 专用产物命名
    expect(
      files.filter((name) => /-dev\.(js|css)$/.test(name)),
      '产物不含 dev 命名文件',
    ).toEqual([]);
  });
});
