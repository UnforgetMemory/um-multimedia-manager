import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { boot, teardown } from './ui-probe-helpers';

/**
 * 整库导出（真实下载链路）。
 *
 * 单测只覆盖 `collectStoreExport` 纯函数；这里钉住浏览器侧：点击「导出本库」真的触发下载、
 * 文件名是 `umm-<store>-<YYYY-MM-DD>.json`、内容可 JSON.parse 且条目齐全 ——
 * 并且**导出忽略当前筛选**（“整库”语义：搜索到 0 条时导出仍应是全库 3 条）。
 */
test.describe('整库导出', () => {
  test('记录镜像：下载 JSON 文件名/内容正确，且忽略当前筛选', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });

      // 先加过滤制造「当前只显示 0 条」的表象，再导出：整库语义应导出 3 条
      await page.locator('.filters input[type="search"]').fill('不存在的过滤词');
      // 空结果时表格会渲染一条空态行，断言文案而不是行数
      await expect(page.getByText('该库暂无记录', { exact: false })).toBeVisible({
        timeout: 15_000,
      });

      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出本库' }).click();
      const download = await downloadPromise;

      expect(download.suggestedFilename(), '文件名带 store 与日期').toMatch(
        /^umm-douban_movie-\d{4}-\d{2}-\d{2}\.json$/,
      );

      const path = await download.path();
      expect(path, '下载文件已落盘').not.toBeNull();
      const content = JSON.parse(readFileSync(path as string, 'utf8')) as {
        store: string;
        exportedAt: string;
        count: number;
        entries: Array<{ key: string }>;
      };
      // 记录镜像按「类型物理表」寻址（douban_records + movie:: → douban_movie）
      expect(content.store).toBe('douban_movie');
      expect(content.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(content.count, '忽略筛选：整库 3 条').toBe(3);
      expect(content.entries).toHaveLength(3);
      expect(content.entries.map((entry) => entry.key).sort()).toEqual([
        'movie::1291546',
        'movie::1292052',
        'movie::1292720',
      ]);
    } finally {
      teardown(booted);
    }
  });

  test('导出载荷可反向回灌 ingest（整库复放，数据不丢）', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(booted.base, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });
      const before = await page.locator('.records table tbody tr td:first-child').allInnerTexts();
      const beforeKeys = before.map((key) => key.trim()).sort();

      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: '导出本库' }).click();
      const download = await downloadPromise;
      const path = await download.path();
      expect(path, '下载文件已落盘').not.toBeNull();
      const payload = JSON.parse(readFileSync(path as string, 'utf8')) as {
        store: string;
        ingestStore: string;
        count: number;
        entries: Array<{ key: string; record: unknown }>;
      };
      expect(payload.count).toBe(3);
      expect(payload.store, '物理表名用于导出寻址').toBe('douban_movie');
      expect(payload.ingestStore, '写入线 store 可直接复放').toBe('douban_records');

      // 把导出载荷原样喂回 ingest（sync = 权威全集语义）
      const reingest = await fetch(`${booted.base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: payload.ingestStore,
          mode: 'sync',
          entries: payload.entries,
        }),
      });
      expect(reingest.ok, '导出载荷可作为 ingest 入参').toBe(true);
      const result = (await reingest.json()) as { accepted: number; removed: number };
      expect(result.accepted, '3 条全部被接受').toBe(3);
      expect(result.removed, '无删除').toBe(0);

      // 重新加载：行集合不变（导出→回灌闭环不丢数据）
      await page.reload({ waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3, { timeout: 15_000 });
      const after = await page.locator('.records table tbody tr td:first-child').allInnerTexts();
      expect(after.map((key) => key.trim()).sort(), '回灌后键集合一致').toEqual(beforeKeys);
    } finally {
      teardown(booted);
    }
  });
});
