import { test, expect } from '@playwright/test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUmmMcpServer } from '@umm/mcp/server';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { listenFetchSafe } from '../../helpers/fetch-safe-port';
import { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

/**
 * MCP 数据仓库工具（ADR-131）：overview/search/audit/events/backup 经只读 HTTP 包装；
 * 真 server（:memory:）+ InMemoryTransport，断言 structuredContent 与线形一致。
 */
async function startServer(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-mcp-wh-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

test('MCP 数据仓库工具：overview/search/audit/events/backup', async () => {
  const { app, base } = await startServer();
  try {
    const created = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'movie',
        title: 'MCP 星际穿越',
        year: 2014,
        genres: ['科幻'],
        rating: 9,
        links: [{ platform: 'tmdb', providerId: 'mcp-1' }],
      }),
    });
    expect(created.status).toBe(201);

    const mcp = createUmmMcpServer({ baseUrl: base });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await mcp.connect(serverTransport);
    const client = new Client({ name: 'warehouse-spec', version: '0.0.0' });
    await client.connect(clientTransport);
    try {
      const overview = await client.callTool({ name: 'get_warehouse_overview', arguments: {} });
      expect(overview.isError ?? false).toBe(false);
      const overviewSc = overview.structuredContent as {
        overview: { totalMedia: number; byRating: Array<{ rating: number; count: number }> };
      };
      expect(overviewSc.overview.totalMedia).toBe(1);
      expect(overviewSc.overview.byRating.find((row) => row.rating === 9)?.count).toBe(1);

      const facets = await client.callTool({
        name: 'get_media_facets',
        arguments: { kind: 'movie' },
      });
      expect(facets.isError ?? false).toBe(false);
      const facetsSc = facets.structuredContent as {
        genres: Array<{ genre: string; count: number }>;
        years: Array<{ year: number; count: number }>;
        platforms: Array<{ platform: string; count: number }>;
      };
      expect(facetsSc.genres).toEqual([{ genre: '科幻', count: 1 }]);
      expect(facetsSc.years).toEqual([{ year: 2014, count: 1 }]);
      expect(facetsSc.platforms).toEqual([{ platform: 'tmdb', count: 1 }]);

      const search = await client.callTool({
        name: 'search_warehouse',
        arguments: { q: 'MCP 星际', limit: 5 },
      });
      expect(search.isError ?? false).toBe(false);
      const searchSc = search.structuredContent as {
        hits: Array<{ title: string; source: string }>;
        hasMore: boolean;
      };
      expect(searchSc.hits[0]?.title).toBe('MCP 星际穿越');
      expect(searchSc.hasMore).toBe(false);

      const audit = await client.callTool({ name: 'get_warehouse_audit', arguments: {} });
      const auditSc = audit.structuredContent as {
        audit: {
          schemaVersion: number;
          integrity: string;
          foreignKeys: { checked: boolean; violations: number };
          media: { total: number };
        };
      };
      expect(auditSc.audit.schemaVersion).toBe(16);
      expect(auditSc.audit.integrity).toBe('ok');
      expect(auditSc.audit.foreignKeys).toEqual({ checked: false, violations: 0 });
      expect(auditSc.audit.media.total).toBe(1);

      const deepAudit = await client.callTool({
        name: 'get_warehouse_audit',
        arguments: { deep: true },
      });
      expect(deepAudit.isError ?? false).toBe(false);
      expect(
        (
          deepAudit.structuredContent as {
            audit: { integrity: string; foreignKeys: { checked: boolean; violations: number } };
          }
        ).audit,
      ).toMatchObject({ integrity: 'ok', foreignKeys: { checked: true, violations: 0 } });

      const events = await client.callTool({
        name: 'get_warehouse_events',
        arguments: { limit: 3 },
      });
      const eventsSc = events.structuredContent as { events: unknown[]; total: number };
      expect(eventsSc.total).toBeGreaterThan(0);
      expect(eventsSc.events.length).toBeLessThanOrEqual(3);

      const backup = await client.callTool({ name: 'export_media_backup', arguments: {} });
      const backupSc = backup.structuredContent as {
        formatVersion: number;
        marks: unknown[];
        media: unknown[];
      };
      expect(backupSc.formatVersion).toBe(1);
      expect(backupSc.media).toHaveLength(1);
    } finally {
      await client.close();
      await mcp.close();
    }
  } finally {
    app.server.closeAllConnections();
    app.close();
  }
});
