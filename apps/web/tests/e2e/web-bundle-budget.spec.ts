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
 * 当前基线（2026-12-12，gzip level 9；数值按 1024 进制）：
 *   dist/assets 全部 chunk 之和：JS+CSS ~118.6 KB gzip（raw ~367 KB）—— 预算 116 JS / 400；
 *   2026-12-12 备份导入（ADR-126）新增仓库 chunk 约 1 KB gzip；114 仍低于 ADR-038 的 120 上限。
 *   2026-12-12 年份筛选（ADR-127）主词典/筛选字段再增约 0.1 KB raw；首屏 raw 基线 286→288。
 *   2026-12-12 完整性审计（ADR-129）仓库 panel/词典 +0.6 KB gzip；总包基线 114→116（仍低于 ADR-038 的 120）。
 *   2026-12-12 年份/评分下钻（ADR-137/138）按钮/预设 +0.3 KB gzip；总包基线 116→118。
 *   2026-12-12 题材下钻（ADR-139）preset wiring +0.1 KB raw；首屏 raw 基线 288→289。
 *   2026-12-14 平台筛选 chip（ADR-143）独立清除交互 +0.1 KB raw；首屏 raw 基线 289→290。
 *   2026-12-15 全库平台 facets（ADR-144）selector use server aggregates +0.1 KB gzip; total gzip baseline 118→119 (ADR-038 hard cap 120).
 *   **首屏**（index.html 直接引用的 script/modulepreload/stylesheet）：86.6 KB gzip
 *   （raw 283.6 KB）—— 预算 initialJsGzip 74 / initialRaw 286（收紧棘轮）。
 *   记录视图已按需加载（ADR-098），首屏少 22.4 KB raw / 5.9 KB gzip；
 *   详情/对话框、Gallery（dev-only）同样按需拆出。
 */
const DIST_ASSETS = fileURLToPath(new URL('../../dist/assets', import.meta.url));
const DIST_INDEX = fileURLToPath(new URL('../../dist/index.html', import.meta.url));

const BUDGET = {
  jsGzip: 119 * 1024,
  cssGzip: 25 * 1024,
  jsRaw: 400 * 1024,
  cssRaw: 120 * 1024,
  initialJsGzip: 74 * 1024,
  initialRaw: 290 * 1024,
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

/** First screen = assets referenced directly by index.html (scripts + preload + stylesheet). */
function measureInitial(): { files: string[]; raw: number; gzip: number; jsGzip: number } {
  const html = readFileSync(DIST_INDEX, 'utf8');
  const names = [...html.matchAll(/(?:src|href)="\.?\/?assets\/([^"]+)"/g)].map((m) => m[1] ?? '');
  expect(names.length, 'index.html 必须引用首屏资源').toBeGreaterThan(0);
  let raw = 0;
  let gzip = 0;
  let jsGzip = 0;
  for (const name of names) {
    const buffer = readFileSync(path.join(DIST_ASSETS, name));
    const zipped = gzipSync(buffer, { level: 9 }).length;
    raw += buffer.length;
    gzip += zipped;
    if (name.endsWith('.js')) jsGzip += zipped;
  }
  return { files: names, raw, gzip, jsGzip };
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

  test('首屏资源未超出预算（按需加载不得把代码推回入口）', () => {
    const initial = measureInitial();
    expect(
      initial.files.filter((name) => name.startsWith('RecordsView-')),
      '记录视图必须留在按需 chunk，不能回到首屏',
    ).toEqual([]);
    expect(
      initial.jsGzip,
      `首屏 JS gzip ${kb(initial.jsGzip)} 应 ≤ ${kb(BUDGET.initialJsGzip)}`,
    ).toBeLessThanOrEqual(BUDGET.initialJsGzip);
    expect(
      initial.raw,
      `首屏资源 raw ${kb(initial.raw)} 应 ≤ ${kb(BUDGET.initialRaw)}（引用 ${initial.files.join(', ')}）`,
    ).toBeLessThanOrEqual(BUDGET.initialRaw);
  });
});
