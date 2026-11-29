import { test, expect } from '@playwright/test';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import type { AddressInfo } from 'node:net';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUmmMcpServer } from '@umm/mcp/server';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';

/**
 * MCP `list_media` 的季结构形状契约。
 *
 * 列表接口为控制体积把 seasons 压成摘要（§116）；MCP 走同一个接口，所以它拿到的也是
 * 摘要。此前**没有任何地方告诉 AI 客户端这件事**——模型很可能基于 list_media 的结果
 * 回答「这一季有哪些集」，然后因为 `episodes` 缺席而胡说。
 *
 * 这里钉两件事：
 * 1. 工具描述必须**明确写出**摘要形状与「要看分集请用 get_media」；
 * 2. 实际返回确实符合描述（seasonsOmitted=true、季带 total/watched、无 episodes），
 *    而 get_media 返回全量明细。
 */
async function startServer(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: `/tmp/umm-mcp-shape-${Math.random().toString(36).slice(2)}`,
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const SEASONS = [
  {
    number: 1,
    title: '第一季',
    episodeCount: 2,
    episodes: [
      { number: 1, title: '国歌', status: 2 },
      { number: 2, title: '一千五百万的价值', status: 0 },
    ],
  },
];

test.describe('MCP 列表的季摘要形状', () => {
  test('list_media 描述声明摘要形状，且实际返回与描述一致；get_media 给全量', async () => {
    const { app, base } = await startServer();
    try {
      const created = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'tv', title: '黑镜', seasons: SEASONS }),
      });
      expect(created.status).toBe(201);
      const mediaId = ((await created.json()) as { media: { id: string } }).media.id;

      const mcp = createUmmMcpServer({ baseUrl: base });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        // 1) 工具描述必须交代摘要形状（模型靠它决定要不要再调 get_media）
        const tools = await client.listTools();
        const listTool = tools.tools.find((tool: { name: string }) => tool.name === 'list_media');
        expect(listTool, 'list_media 存在').toBeTruthy();
        const description = listTool!.description ?? '';
        expect(description, '描述提及摘要').toMatch(/摘要/);
        expect(description, '描述指向 get_media').toContain('get_media');
        expect(description, '描述提及 seasonsOmitted 标记').toContain('seasonsOmitted');

        // 2) 实际返回符合描述
        const listed = await client.callTool({ name: 'list_media', arguments: { kind: 'tv' } });
        const listSc = listed.structuredContent as {
          entries: Array<{
            media: {
              id: string;
              seasonsOmitted?: boolean;
              seasons: Array<Record<string, unknown>>;
            };
          }>;
        };
        const listMedia = listSc.entries[0]!.media;
        expect(listMedia.seasonsOmitted, '列表标记摘要').toBe(true);
        expect(listMedia.seasons).toHaveLength(1);
        for (const season of listMedia.seasons) {
          expect(season.episodes, '摘要不含逐集明细').toBeUndefined();
          expect(typeof season.totalEpisodes, '摘要给总集数').toBe('number');
          expect(typeof season.watchedEpisodes, '摘要给已看集数').toBe('number');
        }
        // 口径：第 1 集看过 → 1
        expect(listMedia.seasons[0]?.watchedEpisodes).toBe(1);
        expect(listMedia.seasons[0]?.totalEpisodes).toBe(2);

        // 3) get_media 给全量明细（形状与列表不同，这正是描述让模型切换工具的原因）
        const detail = await client.callTool({ name: 'get_media', arguments: { id: mediaId } });
        const detailSc = detail.structuredContent as {
          media: { seasonsOmitted?: boolean; seasons: Array<{ episodes?: unknown[] }> };
        };
        expect(detailSc.media.seasonsOmitted, '详情不标记摘要').toBeUndefined();
        expect(detailSc.media.seasons[0]?.episodes, '详情含逐集明细').toHaveLength(2);
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.close();
    }
  });
});
