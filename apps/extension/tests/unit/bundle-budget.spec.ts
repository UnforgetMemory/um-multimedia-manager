import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * Bundle 预算棘轮（extension-ui-webui-migration.md §2.3 的挂账：「增加 bundle budget 断言」）。
 *
 * 目的：内容脚本体积漂移必须可见。douban-main 曾 786→880KB（vapor 迁移）→1012KB
 * （web-ui 桥接 + CSS 通道）——每一次增长都有理由，但都发生在无人观测的情况下。
 * 本测试不做优化，只把「又长大了多少」变成门禁信号：超出预算 = 先解释再放行
 * （有理由就上调预算并在提交说明里写明增量来源，而不是静默膨胀）。
 *
 * dist 缺席（CI 的 test:unit 先于 build）→ skip，不判假红。
 * 数值口径：du 的 KB 块大小（1024B），与本地 `du -k` 一致。
 */
const DIST = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'dist',
  'chrome-mv3',
);

/** 内容脚本预算（KB，du 口径）。上限 = 当前实测 + 一档余量（~10%）。 */
const BUDGETS: Array<{ file: string; maxKB: number }> = [
  { file: 'content-scripts/douban-main.js', maxKB: 1120 },
  { file: 'content-scripts/content.js', maxKB: 240 },
  { file: 'content-scripts/sehuatang-main.js', maxKB: 220 },
  { file: 'background.js', maxKB: 104 },
];

test('bundle budget：内容脚本体积不超预算（漂移可见）', async () => {
  if (!existsSync(DIST)) {
    test.skip(true, 'dist/chrome-mv3 不存在（test:unit 先于 build 的环境）');
    return;
  }
  const over: string[] = [];
  const measured: string[] = [];
  for (const { file, maxKB } of BUDGETS) {
    const p = path.join(DIST, file);
    if (!existsSync(p)) {
      over.push(`${file}: 缺失（构建产物改名后请同步 BUDGETS）`);
      continue;
    }
    const kb = Math.ceil(statSync(p).size / 1024);
    measured.push(`${file}=${kb}KB ≤ ${maxKB}KB`);
    if (kb > maxKB) over.push(`${file}: ${kb}KB > ${maxKB}KB`);
  }
  if (over.length > 0) throw new Error(over.join('; '));
  expect(measured.length).toBe(BUDGETS.length);
});
