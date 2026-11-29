import { test, expect } from '@playwright/test';
import { openDatabase } from '@umm/database/open';
import { migrate } from '@umm/database/migrations';
import { SqliteMediaRepository } from '@umm/database/media-repository';
import { mediaSeasonsSchema } from '@umm/contracts/api-media';
import type { MediaSeason } from '@umm/contracts/api-media';
import type { MediaEntitySnapshot } from '@umm/domain/media/media-entity';

/**
 * 大剧集规模守卫：契约上限 100 季 × 200 集/季（总 20,000 集）。
 * 预算取宽松值（CI 抖动容忍）：契约校验 + DB 往返 < 5s，JSON 序列化 < 2s；
 * 任何 O(n²) 退化会先被这套基准咬住，而不是等线上大库卡死。
 */
test('20k 集规模：契约校验 / DB 往返 / JSON / 连续 PATCH 在预算内', () => {
  const seasons: MediaSeason[] = Array.from({ length: 100 }, (_, seasonIndex) => ({
    number: seasonIndex + 1,
    title: `第 ${seasonIndex + 1} 季`,
    episodeCount: 200,
    episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
      number: episodeIndex + 1,
      status: 0,
    })),
  }));

  const contractStart = performance.now();
  const parsed = mediaSeasonsSchema.safeParse(seasons);
  const contractMs = performance.now() - contractStart;
  expect(parsed.success).toBe(true);

  const snapshot: MediaEntitySnapshot = {
    id: 'media-scale',
    kind: 'tv',
    status: 0,
    rating: 0,
    genres: [],
    seasons,
    locked: false,
    updatedAt: new Date().toISOString(),
  };
  const db = openDatabase(':memory:');
  migrate(db);
  const repo = new SqliteMediaRepository(db);
  const dbStart = performance.now();
  repo.upsert(snapshot, 0);
  const loaded = repo.findById('media-scale');
  const dbMs = performance.now() - dbStart;
  expect(loaded?.seasons).toHaveLength(100);
  expect(loaded?.seasons?.[99]?.episodes).toHaveLength(200);

  const jsonStart = performance.now();
  const json = JSON.stringify(seasons);
  const roundTrip = JSON.parse(json) as MediaSeason[];
  const jsonMs = performance.now() - jsonStart;
  expect(roundTrip).toHaveLength(100);
  expect(json.length).toBeGreaterThan(100_000);

  // 诊断输出便于本地基准复跑（Playwright 会保留 stdout）。
  console.log(
    `[scale] seasons=100 episodes=20000 contract=${contractMs.toFixed(1)}ms db=${dbMs.toFixed(1)}ms json=${jsonMs.toFixed(1)}ms bytes=${json.length}`,
  );
  expect(contractMs, '契约校验预算').toBeLessThan(5000);
  expect(dbMs, 'DB 往返预算').toBeLessThan(5000);
  expect(jsonMs, 'JSON 预算').toBeLessThan(2000);

  // 连续 PATCH 写放大：每次更新都重写整块 seasons JSON（模拟真实编辑路径）
  const updateCount = 20;
  const patchStart = performance.now();
  let version = 1;
  for (let index = 0; index < updateCount; index += 1) {
    version = repo.upsert(
      {
        ...snapshot,
        title: `连续更新 ${index}`,
        updatedAt: new Date(Date.now() + index).toISOString(),
      },
      version,
      `op-scale-${index}`,
    );
  }
  const patchMs = performance.now() - patchStart;
  const patched = repo.findById('media-scale');
  expect(version).toBe(1 + updateCount);
  expect(patched?.title).toBe(`连续更新 ${updateCount - 1}`);
  console.log(
    `[scale-patch] updates=${updateCount} total=${patchMs.toFixed(1)}ms avg=${(patchMs / updateCount).toFixed(2)}ms written≈${(
      (json.length * updateCount) /
      1024 /
      1024
    ).toFixed(1)}MB`,
  );
  expect(patchMs, '连续 PATCH 写放大预算').toBeLessThan(10000);
  db.close();
});

test('真实标题/海报结构：20k 集 payload 仍在 media body 上限内', () => {
  const seasons: MediaSeason[] = Array.from({ length: 100 }, (_, seasonIndex) => ({
    number: seasonIndex + 1,
    title: `第 ${seasonIndex + 1} 季`,
    episodeCount: 200,
    status: 0,
    posterUrl: `https://image.tmdb.org/t/p/w300/season-${seasonIndex}-abcdef.jpg`,
    episodes: Array.from({ length: 200 }, (_, episodeIndex) => ({
      number: episodeIndex + 1,
      title: `第 ${episodeIndex + 1} 集：一个真实长度的分集标题`,
      status: 0,
      posterUrl: `https://image.tmdb.org/t/p/w300/still-${episodeIndex}-abcdef.jpg`,
    })),
  }));
  expect(mediaSeasonsSchema.safeParse(seasons).success).toBe(true);
  const bytes = Buffer.byteLength(JSON.stringify(seasons), 'utf8');
  console.log(`[scale-realistic] bytes=${bytes} mb=${(bytes / 1024 / 1024).toFixed(2)}`);
  expect(bytes, '真实结构 payload 必须小于 media body 4MB').toBeLessThan(4 * 1024 * 1024);
});
