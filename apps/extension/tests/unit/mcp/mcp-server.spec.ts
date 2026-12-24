import { test, expect } from '@playwright/test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUmmMcpServer } from '@umm/mcp/server';
import { createApp, type ServerApp } from '@umm/server/app';
import { DEFAULT_SERVER_CONFIG } from '@umm/server/config';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { type AddressInfo } from 'node:net';
import { fetchSafeFreePort, listenFetchSafe } from '../../helpers/fetch-safe-port';
import os from 'node:os';
import path from 'node:path';

/**
 * @umm/mcp 工具面（Phase 8 只读）：真 server（内存库）+ SDK 官方 InMemory 传输
 * 成对连接；断言工具清单、结构化输出对齐 HTTP 线形、以及 404→isError 的错误语义。
 * 纪律：不经任何真实 8787（server 只绑 127.0.0.1 + 临时端口 + :memory:）。
 */

async function startServer(): Promise<{ app: ServerApp; base: string }> {
  const app = createApp({
    ...DEFAULT_SERVER_CONFIG,
    port: 0,
    dbPath: ':memory:',
    webDir: path.join(os.tmpdir(), `umm-mcp-no-web-${Math.random().toString(36).slice(2)}`),
  });
  await listenFetchSafe(app.server);
  const address = app.server.address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const entry = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  record: {
    url: 'https://movie.douban.com/subject/1/',
    status: 0,
    rating: 0,
    updatedAt: '2026-10-09T00:00:00.000Z',
    linkedIds: {},
    ...over,
  },
});

test.describe('@umm/mcp 工具面（只读）', () => {
  test('工具清单/结构化输出对齐线形；缺记录转 isError', async () => {
    const { app, base } = await startServer();
    try {
      const seeded = await fetch(`${base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [entry('movie::1292052', { status: 2, rating: 9 }), entry('movie::1291546')],
        }),
      });
      expect(seeded.status).toBe(200);

      const mcp = createUmmMcpServer({ baseUrl: base });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        const tools = await client.listTools();
        expect(tools.tools.map((t) => t.name).sort()).toEqual([
          'export_media_backup',
          'get_media',
          'get_media_facets',
          'get_record',
          'get_warehouse_audit',
          'get_warehouse_events',
          'get_warehouse_overview',
          'list_marks',
          'list_media',
          'list_stores',
          'search_records',
          'search_warehouse',
        ]);

        const stores = await client.callTool({ name: 'list_stores', arguments: {} });
        expect(stores.isError ?? false).toBe(false);
        expect(stores.structuredContent).toEqual({
          stores: [{ store: 'douban_movie', count: 2 }],
        });

        const search = await client.callTool({
          name: 'search_records',
          arguments: { store: 'douban_movie', status: 2 },
        });
        expect(search.isError ?? false).toBe(false);
        const searchSc = search.structuredContent as {
          entries: Array<{ key: string }>;
          total: number;
        };
        expect(searchSc.entries.map((e) => e.key)).toEqual(['movie::1292052']);
        expect(searchSc.total, 'search_records 返回过滤后的总条数').toBe(1);

        const rec = await client.callTool({
          name: 'get_record',
          arguments: { store: 'douban_movie', key: 'movie::1292052' },
        });
        const recSc = rec.structuredContent as { key: string; record: { rating?: number } };
        expect(recSc.key).toBe('movie::1292052');
        expect(recSc.record.rating).toBe(9);

        const missing = await client.callTool({
          name: 'get_record',
          arguments: { store: 'douban_movie', key: 'nope' },
        });
        expect(missing.isError).toBe(true);
        const text = (missing.content as Array<{ type: string; text?: string }>)
          .map((c) => c.text ?? '')
          .join(' ');
        expect(text).toContain('404');
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.server.closeAllConnections();
      app.close();
    }
  });

  test('输入校验先于传输：越界参数走 InvalidParams 且不触达 HTTP；注入形态 store 只读空集', async () => {
    const { app, base } = await startServer();
    try {
      const seeded = await fetch(`${base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [entry('movie::1292052', { status: 2 })],
        }),
      });
      expect(seeded.status).toBe(200);

      // 计数 fetchImpl：见证「zod 校验失败在触达 HTTP 之前终止」
      let httpCalls = 0;
      const countingFetch: typeof fetch = (input, init) => {
        httpCalls++;
        return fetch(input, init);
      };
      const mcp = createUmmMcpServer({ baseUrl: base, fetchImpl: countingFetch });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec-validation', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        // 1) 越界 limit=1000：SDK 依 zod max(500) 直接拒收——返 isError 工具结果
        //    （实测：SDK 2.3.1 把校验失败包成 isError 结果而非协议层 reject）；
        //    断言收窄到具体错误文本，避免裸断言吞掉其它失败
        const before = httpCalls;
        const invalid = await client.callTool({
          name: 'search_records',
          arguments: { store: 'douban_movie', limit: 1000 },
        });
        expect(invalid.isError, '越界参数必须被拒收').toBe(true);
        const invalidText = (invalid.content as Array<{ type: string; text?: string }>)
          .map((c) => c.text ?? '')
          .join(' ');
        expect(invalidText).toContain(
          'Input validation error: Invalid arguments for tool search_records',
        );
        expect(httpCalls, '校验失败必须在触达 HTTP 之前终止').toBe(before);

        // 2) 上界放行：limit=500 合法并实际抵达 HTTP（恰好 +1 次）
        const maxed = await client.callTool({
          name: 'search_records',
          arguments: { store: 'douban_movie', limit: 500 },
        });
        expect(maxed.isError ?? false).toBe(false);
        expect(httpCalls).toBe(before + 1);

        // 3) 注入形态 store：表名白名单在边界拒绝（400 → isError），SQL 面不可达
        const injected = await client.callTool({
          name: 'search_records',
          arguments: { store: "x'; DROP TABLE records;--", limit: 10 },
        });
        expect(injected.isError).toBe(true);
        const injectedText = (injected.content as Array<{ type: string; text?: string }>)
          .map((c) => c.text ?? '')
          .join(' ');
        expect(injectedText).toContain('HTTP 400');

        // 顺带见证真表完好：注入串未产生任何副作用
        const stores = await client.callTool({ name: 'list_stores', arguments: {} });
        expect(
          (stores.structuredContent as { stores: Array<{ store: string }> }).stores.map(
            (s) => s.store,
          ),
        ).toEqual(['douban_movie']);
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.server.closeAllConnections();
      app.close();
    }
  });

  test('真 stdio 子进程部署链：initialize→tools/call 全链真跑，stdout 零污染', async () => {
    // 部署形态（guide §3.4 推荐：`npx tsx apps/mcp/src/main.ts`）在既有用例里只经
    // InMemory 传输；本用例把 main.ts 的接线（env 读取 + stdio 传输 + 日志走 stderr）
    // 与「stdout 只允许 JSON-RPC」纪律钉成回归面——console:check 棘轮不覆盖 apps/mcp，
    // 一句误入 stdout 的日志就会毁掉所有客户端会话，必须有提交在册的见证。
    test.setTimeout(90_000);
    const { app, base } = await startServer();
    let child: ChildProcess | undefined;
    try {
      const seeded = await fetch(`${base}/api/ingest/records`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          store: 'douban_records',
          entries: [entry('movie::777', { status: 2, rating: 7 })],
        }),
      });
      expect(seeded.status).toBe(200);

      // tsx cli：从 cwd（apps/extension）向上找 node_modules
      let tsxCli = '';
      let dir = process.cwd();
      for (let i = 0; i < 6 && tsxCli === ''; i++) {
        const candidate = path.join(dir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
        if (fs.existsSync(candidate)) tsxCli = candidate;
        dir = path.dirname(dir);
      }
      expect(tsxCli, 'tsx cli 未找到（node_modules 缺失？）').not.toBe('');
      const repoRoot = path.resolve(process.cwd(), '..', '..');
      const mainTs = path.join(repoRoot, 'apps', 'mcp', 'src', 'main.ts');

      child = spawn(process.execPath, [tsxCli, mainTs], {
        cwd: repoRoot,
        env: { ...process.env, UMM_MCP_SERVER_URL: base },
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });

      const pending = new Map<number, (msg: Record<string, unknown>) => void>();
      let buf = '';
      let nonJsonStdout = 0;
      let stderrTail = '';
      child.stdout!.on('data', (d: Buffer) => {
        buf += String(d);
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(line) as Record<string, unknown>;
          } catch {
            nonJsonStdout++;
            continue;
          }
          const id = msg.id as number | undefined;
          if (id !== undefined && pending.has(id)) {
            pending.get(id)!(msg);
            pending.delete(id);
          }
        }
      });
      child.stderr!.on('data', (d: Buffer) => {
        stderrTail = (stderrTail + String(d)).slice(-500);
      });
      const rpc = (id: number, method: string, params: unknown) =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error(`rpc timeout: ${method} | stderr: ${stderrTail}`)),
            20_000,
          );
          pending.set(id, (m) => {
            clearTimeout(timer);
            resolve(m);
          });
          child!.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        });

      const init = await rpc(1, 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'stdio-spec', version: '0' },
      });
      const serverInfo = (init.result as { serverInfo?: { name?: string } } | undefined)
        ?.serverInfo;
      expect(serverInfo?.name).toBe('umm-local');
      child.stdin!.write(
        JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
      );

      const stores = await rpc(2, 'tools/call', { name: 'list_stores', arguments: {} });
      const storesSc = (stores.result as { structuredContent?: { stores?: unknown[] } } | undefined)
        ?.structuredContent;
      expect(storesSc?.stores).toEqual([{ store: 'douban_movie', count: 1 }]);

      const hit = await rpc(3, 'tools/call', {
        name: 'get_record',
        arguments: { store: 'douban_movie', key: 'movie::777' },
      });
      const hitSc = (hit.result as { structuredContent?: { record?: { rating?: number } } })
        .structuredContent;
      expect(hitSc?.record?.rating).toBe(7);

      // stdout 只允许 JSON-RPC——任何非 JSON 行都会毁掉客户端会话
      expect(nonJsonStdout, 'stdout 出现非 JSON 行（日志误入协议流）').toBe(0);
    } finally {
      if (child?.pid) {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        } else {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }
      }
      app.server.closeAllConnections();
      app.close();
    }
  });

  test('server 未启动：只读工具转 isError 的连接失败（guide §3.4 断连语义见证）', async () => {
    // 先开后关得到一个「必然拒绝连接」的地址；端口须过 fetch-safe——工具调用会经
    // getJson 间接触达该端口的 fetch，若分配进坏端口表会以 bad port 失败：虽同样
    // 满足下方断言，但会偏离「连接失败」的语义见证（见 fetch-safe-port.ts 头注）。
    const deadPort = await fetchSafeFreePort();

    const mcp = createUmmMcpServer({ baseUrl: `http://127.0.0.1:${deadPort}` });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await mcp.connect(serverTransport);
    const client = new Client({ name: 'unit-spec-offline', version: '0.0.0' });
    await client.connect(clientTransport);
    try {
      const result = await client.callTool({ name: 'list_stores', arguments: {} });
      expect(result.isError, 'server 不可达必须转 isError 而非正常结果').toBe(true);
      const text = (result.content as Array<{ type: string; text?: string }>)
        .map((c) => c.text ?? '')
        .join(' ');
      // 平台错误文案不一（fetch failed / ECONNREFUSED / connect ...）——断言「有可读失败文本」即可
      expect(text.trim().length).toBeGreaterThan(0);
    } finally {
      await client.close();
      await mcp.close();
    }
  });

  test('list_media / get_media：查询媒体库并对齐 HTTP 线形；缺条目转 isError', async () => {
    const { app, base } = await startServer();
    try {
      const created = await fetch(`${base}/api/media`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'tv',
          title: '黑镜',
          status: 1,
          seasons: [
            {
              number: 1,
              title: '第一季',
              episodeCount: 2,
              episodes: [
                { number: 1, title: '国歌', status: 2 },
                { number: 2, title: '一千五百万的价值', status: 0 },
              ],
            },
          ],
        }),
      });
      expect(created.status).toBe(201);
      const mediaId = ((await created.json()) as { media: { id: string } }).media.id;

      const mcp = createUmmMcpServer({ baseUrl: base });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        const list = await client.callTool({
          name: 'list_media',
          arguments: { kind: 'tv', q: '黑镜' },
        });
        expect(list.isError ?? false).toBe(false);
        const listSc = list.structuredContent as {
          entries: Array<{ media: { id: string; title: string; seasons: unknown[] } }>;
          total: number;
          stats: { total: number };
        };
        expect(listSc.total).toBe(1);
        expect(listSc.stats.total, '全库统计不受筛选影响').toBe(1);
        expect(listSc.entries[0]?.media.title).toBe('黑镜');
        expect(listSc.entries[0]?.media.seasons, 'seasons 随线形透传').toHaveLength(1);

        const detail = await client.callTool({ name: 'get_media', arguments: { id: mediaId } });
        expect(detail.isError ?? false).toBe(false);
        const detailSc = detail.structuredContent as {
          media: { id: string; kind: string };
          links: unknown[];
          marks: unknown[];
        };
        expect(detailSc.media).toMatchObject({ id: mediaId, kind: 'tv' });
        expect(detailSc.links).toEqual([]);
        expect(detailSc.marks).toEqual([]);

        const missing = await client.callTool({
          name: 'get_media',
          arguments: { id: 'ghost-media' },
        });
        expect(missing.isError, '缺条目转 isError').toBe(true);
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.close();
    }
  });

  test('list_media：标注/题材/评分/平台过滤（与服务端筛选同口径）', async () => {
    const { app, base } = await startServer();
    try {
      const createMedia = async (
        title: string,
        kind: string,
        genres: string[],
        rating: number,
        platform: string,
      ) => {
        const res = await fetch(`${base}/api/media`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            kind,
            title,
            genres,
            rating,
            year: title === '星际穿越' ? 2014 : 2000,
            links: [{ platform, providerId: `${platform}-${title}` }],
          }),
        });
        expect(res.status).toBe(201);
        return ((await res.json()) as { media: { id: string } }).media.id;
      };
      const scifi = await createMedia('星际穿越', 'movie', ['科幻'], 9, 'tmdb');
      const drama = await createMedia('教父', 'movie', ['剧情'], 7, 'douban');

      // 打标：给科幻片挂一个标注
      const markRes = await fetch(`${base}/api/marks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '重看' }),
      });
      expect(markRes.status).toBe(201);
      const markId = ((await markRes.json()) as { mark: { id: string } }).mark.id;
      const tag = await fetch(`${base}/api/media/${scifi}/marks`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ markIds: [markId] }),
      });
      expect(tag.status).toBe(200);

      const mcp = createUmmMcpServer({ baseUrl: base });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        const ids = async (args: Record<string, unknown>): Promise<string[]> => {
          const result = await client.callTool({ name: 'list_media', arguments: args });
          expect(result.isError ?? false).toBe(false);
          const sc = result.structuredContent as {
            entries: Array<{ media: { id: string } }>;
            total: number;
          };
          return sc.entries.map((entry) => entry.media.id);
        };

        expect(await ids({ markIds: [markId] }), '标注过滤').toEqual([scifi]);
        expect(await ids({ genres: ['剧情'] }), '题材过滤').toEqual([drama]);
        expect(await ids({ platform: 'tmdb' }), '平台过滤').toEqual([scifi]);
        expect(await ids({ year: 2014 }), '年份过滤').toEqual([scifi]);
        expect(await ids({ decade: 2010 }), '年代过滤').toEqual([scifi]);
        expect((await ids({ minRating: 8 })).sort(), '评分下限').toEqual([scifi].sort());
        // 叠加：题材 + 评分 → 无交集
        expect(await ids({ genres: ['剧情'], minRating: 9 })).toEqual([]);
        // 空数组视为不过滤
        expect((await ids({ markIds: [], genres: [] })).length).toBe(2);
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.close();
    }
  });

  test('list_marks：标注清单 + 与 markIds 过滤联动（AI 客户端取 id 的唯一入口）', async () => {
    const { app, base } = await startServer();
    try {
      const createMedia = async (title: string) => {
        const res = await fetch(`${base}/api/media`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'movie', title }),
        });
        expect(res.status).toBe(201);
        return ((await res.json()) as { media: { id: string } }).media.id;
      };
      const tagged = await createMedia('被标注的片');
      const plain = await createMedia('没标注的片');

      const markRes = await fetch(`${base}/api/marks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '重看', color: '#3b82f6' }),
      });
      expect(markRes.status).toBe(201);
      const markId = ((await markRes.json()) as { mark: { id: string } }).mark.id;
      await fetch(`${base}/api/media/${tagged}/marks`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ markIds: [markId] }),
      });

      const mcp = createUmmMcpServer({ baseUrl: base });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await mcp.connect(serverTransport);
      const client = new Client({ name: 'unit-spec', version: '0.0.0' });
      await client.connect(clientTransport);
      try {
        const marks = await client.callTool({ name: 'list_marks', arguments: {} });
        expect(marks.isError ?? false).toBe(false);
        const marksSc = marks.structuredContent as {
          marks: Array<{ id: string; name: string; color?: string; usageCount: number }>;
        };
        expect(marksSc.marks).toHaveLength(1);
        expect(marksSc.marks[0]).toMatchObject({
          id: markId,
          name: '重看',
          color: '#3b82f6',
          usageCount: 1,
        });

        // 用拿到的 id 直接筛选（这就是 list_marks 存在的意义）
        const filtered = await client.callTool({
          name: 'list_media',
          arguments: { markIds: [marksSc.marks[0]!.id] },
        });
        const filteredSc = filtered.structuredContent as {
          entries: Array<{ media: { id: string } }>;
        };
        expect(filteredSc.entries.map((entry) => entry.media.id)).toEqual([tagged]);
        expect(filteredSc.entries.map((entry) => entry.media.id)).not.toContain(plain);
      } finally {
        await client.close();
        await mcp.close();
      }
    } finally {
      app.close();
    }
  });
});
