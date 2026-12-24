/**
 * 电影模块 e2e 共享 harness（server 进程/种子/卡片定位）。
 *
 * 从 `web-movies.spec.ts` 抽出：新增删除用例后单 spec 触达 600 行尺寸门禁，
 * 按「boot/seed/定位器」与「用例」拆分；非 *.spec.ts，Playwright 不会收集。
 */
import os from 'node:os';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { cleanupDb, freePort, killTree, startServer, waitHttp } from './harness';

export interface Seeded {
  interstellarId: string;
  oppenheimerId: string;
  nolanMarkId: string;
  classicMarkId: string;
}

export interface Booted {
  server: ChildProcess;
  dbPath: string;
  base: string;
  serverPort: number;
  seeded: Seeded;
}

async function seedMovies(serverPort: number): Promise<Seeded> {
  const base = `http://127.0.0.1:${serverPort}`;
  const post = async (url: string, body: unknown) => {
    const response = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(response.status, `${url} -> ${response.status}`).toBeLessThan(300);
    return (await response.json()) as { [key: string]: { id: string } };
  };

  const nolan = await post('/api/marks', { name: '诺兰导演', color: '#6d28d9' });
  const classic = await post('/api/marks', { name: '高分经典', color: '#047857' });
  const interstellar = await post('/api/media', {
    kind: 'movie',
    title: '星际穿越',
    year: 2014,
    runtime: 169,
    status: 2,
    rating: 10,
    summary: '穿越虫洞寻找人类新家园。',
    links: [{ platform: 'tmdb', providerId: '157336', storeKey: 'movie::157336' }],
  });
  const oppenheimer = await post('/api/media', {
    kind: 'movie',
    title: '奥本海默',
    year: 2023,
    status: 1,
    rating: 0,
    links: [{ platform: 'tmdb', providerId: '872585', storeKey: 'movie::872585' }],
  });

  const tag = await fetch(`${base}/api/media/${interstellar.media!.id}/marks`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ markIds: [nolan.mark!.id, classic.mark!.id] }),
  });
  expect(tag.status).toBe(200);

  return {
    interstellarId: interstellar.media!.id,
    oppenheimerId: oppenheimer.media!.id,
    nolanMarkId: nolan.mark!.id,
    classicMarkId: classic.mark!.id,
  };
}

export async function boot(): Promise<Booted> {
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-movies-${Date.now()}-${serverPort}.sqlite`);
  const server = startServer(serverPort, dbPath);
  await waitHttp(`http://127.0.0.1:${serverPort}/health`, 30_000);
  const seeded = await seedMovies(serverPort);
  return { server, dbPath, base: `http://127.0.0.1:${serverPort}/`, serverPort, seeded };
}

export function teardown(booted: Booted): void {
  killTree(booted.server);
  cleanupDb(booted.dbPath);
}

export const wallCards = (page: Page) => page.locator('.mv-wall .mv-card');
/** 按标题定位卡片（无海报时占位文本与标题同文——必须按卡片容器收窄，avoid strict 违规）。 */
export const cardWith = (page: Page, title: string) => page.locator('.mv-card', { hasText: title });
