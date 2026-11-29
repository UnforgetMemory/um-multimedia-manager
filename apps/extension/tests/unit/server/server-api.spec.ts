import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entry, postIngest, rawGet, shutdown, start } from '../../helpers/server-api-fixtures';
import { CURRENT_SCHEMA_VERSION } from '@umm/database/migrations';
import { DEFAULT_SERVER_CONFIG, loadConfig } from '@umm/server/config';

test.describe('@umm/server 本地 API（P5-2）', () => {
  test('server-info：暴露当前生效写上限与幂等保留窗口（只读）', async () => {
    const { app, base } = await start();
    try {
      const res = await fetch(`${base}/api/server-info`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        schemaVersion: number;
        limits: { mediaBodyMaxBytes: number; markBodyMaxBytes: number };
        operationRetentionDays: number;
        backupKeepCount: number;
        integrity: { mode: string; skipped: boolean; elapsedMs: number };
      };
      expect(body.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(body.limits).toEqual({
        mediaBodyMaxBytes: 4 * 1024 * 1024,
        markBodyMaxBytes: 256 * 1024,
      });
      expect(body.operationRetentionDays).toBe(7);
      expect(body.backupKeepCount).toBe(5);
      // 完整性检查的**实际结果**：:memory: 库跳过，但要如实说明「没验」，而不是假装验过。
      expect(body.integrity.mode, '默认模式').toBe('quick');
      expect(body.integrity.skipped, ':memory: 库跳过检查').toBe(true);
      expect(body.integrity.elapsedMs).toBe(0);
    } finally {
      shutdown(app);
    }
  });

  test('health：ok + schemaVersion', async () => {
    const { app, base } = await start();
    try {
      const res = await fetch(`${base}/health`);
      expect(res.status).toBe(200);
      // 单一事实源：迁移轴 bump 时此断言自动跟随（硬编码 v4 会在 v5 迁移后假红）
      expect(await res.json()).toEqual({
        ok: true,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        operations: { media: 0, marks: 0 },
      });
    } finally {
      shutdown(app);
    }
  });

  test('ingest：合法批写入、按状态过滤可查、同键重推版本 +1 且不增行', async () => {
    const { app, base } = await start();
    try {
      const res = await postIngest(base, {
        store: 'douban_records',
        entries: [entry('movie::1', { status: 2 }), entry('movie::2')],
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ accepted: 2 });

      const list = await fetch(`${base}/api/records?store=douban_movie&status=2`);
      const body = (await list.json()) as {
        entries: Array<{ key: string; record: { recordVersion?: number } }>;
        total: number;
      };
      expect(body.total, 'status 过滤后 total = 匹配数').toBe(1);
      expect(body.entries).toHaveLength(1);
      expect(body.entries[0]?.key).toBe('movie::1');
      expect(body.entries[0]?.record.recordVersion).toBe(1);

      await postIngest(base, { store: 'douban_records', entries: [entry('movie::1')] });
      const again = (await (await fetch(`${base}/api/records?store=douban_movie`)).json()) as {
        entries: Array<{ key: string; record: { recordVersion?: number } }>;
        total: number;
      };
      expect(again.total, '未过滤 total = 全量行数').toBe(2);
      expect(again.entries).toHaveLength(2); // 同键不增行
      expect(again.entries.find((e) => e.key === 'movie::1')?.record.recordVersion).toBe(2);
    } finally {
      shutdown(app);
    }
  });

  test('边界：zod 形状闸 400（含空批/越界值），未知路径 404', async () => {
    const { app, base } = await start();
    try {
      const badValue = await postIngest(base, {
        store: 's_records',
        entries: [entry('movie::1', { status: 99 })],
      });
      expect(badValue.status).toBe(400);
      expect(((await badValue.json()) as { error: string }).error).toContain(
        'Invalid ingest payload',
      );

      const emptyBatch = await postIngest(base, { store: 's_records', entries: [] });
      expect(emptyBatch.status).toBe(400);

      const badMode = await postIngest(base, { store: 's_records', mode: 'bogus', entries: [] });
      expect(badMode.status).toBe(400);

      // URL scheme：可执行 scheme 不得 ingest（防落库后绑定成可点击 href）
      const badUrl = await postIngest(base, {
        store: 's_records',
        entries: [entry('movie::1', { url: 'javascript:alert(1)' })],
      });
      expect(badUrl.status).toBe(400);
      expect(((await badUrl.json()) as { error: string }).error).toContain(
        'record url must be http(s)',
      );

      // 存储粒度与评分语义边界（2026-10-11）：store 必须 `<provider>_records` 形态；
      // 键必须 `{type}::{id}`；评分为整数 0–10（半档值被拒）。
      const badStore = await postIngest(base, {
        store: 'douban_movie',
        entries: [entry('movie::1')],
      });
      expect(badStore.status).toBe(400);
      expect(((await badStore.json()) as { error: string }).error).toContain('<provider>_records');
      const badKey = await postIngest(base, {
        store: 'douban_records',
        entries: [entry('no-separator')],
      });
      expect(badKey.status).toBe(400);
      expect(((await badKey.json()) as { error: string }).error).toContain('Invalid entry key');
      const halfRating = await postIngest(base, {
        store: 'douban_records',
        entries: [entry('movie::1', { rating: 9.5 })],
      });
      expect(halfRating.status).toBe(400);

      expect((await fetch(`${base}/nope`)).status).toBe(404);
      expect((await fetch(`${base}/api/records?store=x&limit=0`)).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('sync 模式：权威全集（删缺失键/内容未变版本不动/空集清空）', async () => {
    const { app, base } = await start();
    try {
      await postIngest(base, {
        store: 'douban_records',
        entries: [entry('movie::1'), entry('movie::2')],
      });

      // 同内容重推 + 删缺失：movie::2 被移除，movie::1 版本保持 1
      const sync1 = await postIngest(base, {
        store: 'douban_records',
        mode: 'sync',
        entries: [entry('movie::1')],
      });
      expect(sync1.status).toBe(200);
      expect(await sync1.json()).toEqual({ accepted: 1, removed: 1 });

      const afterSync1 = (await (await fetch(`${base}/api/records?store=douban_movie`)).json()) as {
        entries: Array<{ key: string; record: { recordVersion?: number } }>;
      };
      expect(afterSync1.entries.map((e) => e.key)).toEqual(['movie::1']);
      expect(afterSync1.entries[0]?.record.recordVersion).toBe(1);

      // 内容变化 → 版本 +1
      const sync2 = await postIngest(base, {
        store: 'douban_records',
        mode: 'sync',
        entries: [entry('movie::1', { status: 2 })],
      });
      expect(await sync2.json()).toEqual({ accepted: 1, removed: 0 });
      const afterSync2 = (await (await fetch(`${base}/api/records?store=douban_movie`)).json()) as {
        entries: Array<{ key: string; record: { recordVersion?: number; status: number } }>;
      };
      expect(afterSync2.entries[0]?.record.status).toBe(2);
      expect(afterSync2.entries[0]?.record.recordVersion).toBe(2);

      // 空集 = 清空该 store（最后一个键也被移除）
      const syncEmpty = await postIngest(base, {
        store: 'douban_records',
        mode: 'sync',
        entries: [],
      });
      expect(syncEmpty.status).toBe(200);
      expect(await syncEmpty.json()).toEqual({ accepted: 0, removed: 1 });
      const afterEmpty = (await (await fetch(`${base}/api/records?store=douban_movie`)).json()) as {
        entries: unknown[];
      };
      expect(afterEmpty.entries).toHaveLength(0);
    } finally {
      shutdown(app);
    }
  });

  test('批上限：upsert 越界（>1000）拒绝；sync 整包一次可达 1200', async () => {
    const { app, base } = await start();
    try {
      const many = (n: number) => Array.from({ length: n }, (_, i) => entry(`movie::${i}`));

      const overLimit = await postIngest(base, { store: 'douban_records', entries: many(1001) });
      expect(overLimit.status).toBe(400);
      const error = ((await overLimit.json()) as { error: string }).error;
      expect(error).toContain('limited to 1000');

      const bigSync = await postIngest(base, {
        store: 'douban_records',
        mode: 'sync',
        entries: many(1200),
      });
      expect(bigSync.status).toBe(200);
      expect(await bigSync.json()).toEqual({ accepted: 1200, removed: 0 });
    } finally {
      shutdown(app);
    }
  });

  test('stores：按「平台×类型」表计数（GET /api/stores）', async () => {
    const { app, base } = await start();
    try {
      await postIngest(base, {
        store: 'douban_records',
        entries: [entry('movie::1'), entry('movie::2')],
      });
      await postIngest(base, { store: 'imdb_records', entries: [entry('movie::tt1')] });
      const res = await fetch(`${base}/api/stores`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        stores: [
          { store: 'douban_movie', count: 2 },
          { store: 'imdb_movie', count: 1 },
        ],
      });
    } finally {
      shutdown(app);
    }
  });

  test('搜索：q 子串命中 key/url/comment；LIKE 元字符按字面转义；可与 status 叠加', async () => {
    const { app, base } = await start();
    try {
      await postIngest(base, {
        store: 'douban_records',
        entries: [
          entry('movie::1', { comment: '诺兰作品', status: 2 }),
          entry('movie::2', { comment: '100% 完成' }),
          entry('tv::1', { url: 'https://movie.douban.com/subject/333/1234/' }),
        ],
      });

      const search = async (table: string, qs: string) => {
        const r = await fetch(`${base}/api/records?store=${table}&${qs}`);
        expect(r.status).toBe(200);
        const body = (await r.json()) as { entries: Array<{ key: string }> };
        return body.entries.map((e) => e.key);
      };

      expect(await search('douban_movie', `q=${encodeURIComponent('诺兰')}`)).toEqual(['movie::1']);
      expect(await search('douban_movie', 'q=movie%3A%3A')).toEqual(['movie::1', 'movie::2']);
      // 类型分表后按表寻址：tv 条目在 douban_tv（url 命中只在该表内）
      expect(await search('douban_tv', 'q=333')).toEqual(['tv::1']);
      // 转义：q='%' 只命中含字面 % 的 comment，不得通配全表
      expect(await search('douban_movie', 'q=%25')).toEqual(['movie::2']);
      // 与 status 叠加
      expect(await search('douban_movie', 'q=movie%3A%3A&status=2')).toEqual(['movie::1']);
    } finally {
      shutdown(app);
    }
  });

  test('静态托管：index / 资产 mime / SPA 回落 / 越权不逃逸', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-web-root-'));
    const webDir = path.join(root, 'web');
    fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>umm-web</title>');
    fs.writeFileSync(path.join(webDir, 'assets', 'app.js'), 'console.log(1)');
    fs.writeFileSync(path.join(root, 'secret.txt'), 'TOP-SECRET');

    const { app, base } = await start({ webDir });
    try {
      // 基础安全响应头（API 与静态同口径）
      const indexRes = await fetch(base + '/');
      expect(indexRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(indexRes.headers.get('referrer-policy')).toBe('no-referrer');
      expect(indexRes.headers.get('x-frame-options')).toBe('DENY');

      const index = await fetch(`${base}/`);
      expect(index.status).toBe(200);
      expect(index.headers.get('content-type')).toContain('text/html');
      expect(await index.text()).toContain('umm-web');

      const asset = await fetch(`${base}/assets/app.js`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get('content-type')).toContain('text/javascript');
      expect(await asset.text()).toBe('console.log(1)');

      // SPA 回落：普通未知路径回 index（前端路由）
      const fallback = await fetch(`${base}/some/route`);
      expect(fallback.status).toBe(200);
      expect(await fallback.text()).toContain('umm-web');

      // 越权（两级防御）：
      // (i) %2e%2e：WHATWG URL 解析即折叠为 '/secret.txt' ⇒ 到不了文件系统，仅验证不泄露
      const normalized = await rawGet(base, '/%2e%2e/secret.txt');
      expect(normalized.body).not.toContain('TOP-SECRET');
      // (ii) '..%2f'：解析层不折叠、解码后才出现 '../' ⇒ 由静态层前缀护栏拦截（不回落、不泄露）
      const smuggled = await rawGet(base, '/x/..%2f..%2fsecret.txt');
      expect(smuggled.status).toBe(404);
      expect(smuggled.body).not.toContain('TOP-SECRET');

      // /api 不被静态接管
      expect((await fetch(`${base}/api/records?store=x`)).status).toBe(200);

      // 缓存策略：assets 长期 immutable；index 每次校验（否则新构建被旧缓存钉住）
      expect(asset.headers.get('cache-control')).toContain('immutable');
      expect(index.headers.get('cache-control')).toBe('no-cache');
      expect(asset.headers.get('etag'), 'assets 带 ETag').toBeTruthy();
      expect(index.headers.get('etag'), 'index 带 ETag').toBeTruthy();

      // 条件请求：同 ETag → 304 且无 body
      const cached = await fetch(`${base}/assets/app.js`, {
        headers: { 'if-none-match': asset.headers.get('etag') ?? '' },
      });
      expect(cached.status, 'ETag 命中返回 304').toBe(304);
      expect(await cached.text()).toBe('');

      // 压缩协商：更大文本资源按 accept-encoding 压，且不影响 ETag 语义
      fs.writeFileSync(
        path.join(webDir, 'assets', 'big.js'),
        `// ${'x'.repeat(4096)}\nconsole.log(3)`,
      );
      const brotli = await fetch(`${base}/assets/big.js`, {
        headers: { 'accept-encoding': 'br' },
      });
      expect(brotli.headers.get('content-encoding'), 'br 协商').toBe('br');
      expect(brotli.headers.get('vary')).toContain('accept-encoding');
      // undici 会自动解压响应体，线上下载字节数以 content-length 为准
      const brLength = Number(brotli.headers.get('content-length'));
      expect(brLength, 'br 必须真的变小').toBeLessThan(2048);
      expect(await brotli.text(), '解压后内容完整').toContain('console.log(3)');

      const gzip = await fetch(`${base}/assets/big.js`, {
        headers: { 'accept-encoding': 'gzip' },
      });
      expect(gzip.headers.get('content-encoding'), 'gzip 协商').toBe('gzip');
      expect(Number(gzip.headers.get('content-length'))).toBeLessThan(2048);
      expect(await gzip.text()).toContain('console.log(3)');

      const plain = await fetch(`${base}/assets/big.js`, { headers: { 'accept-encoding': '' } });
      expect(plain.headers.get('content-encoding'), '不带 accept-encoding 不压缩').toBeNull();
      expect(await plain.text()).toContain('console.log(3)');

      // 小文件不压缩（省下的字节抵不过头开销）
      const tiny = await fetch(`${base}/assets/app.js`, {
        headers: { 'accept-encoding': 'br' },
      });
      expect(tiny.headers.get('content-encoding'), '小文件不压缩').toBeNull();

      // 304 仍带缓存头（浏览器据此续用本地副本）
      const notModified = await fetch(`${base}/assets/big.js`, {
        headers: {
          'accept-encoding': 'br',
          'if-none-match': brotli.headers.get('etag') ?? '',
        },
      });
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get('cache-control')).toContain('immutable');

      // 内容变化（重建）→ ETag 变化 → 200 新内容
      fs.writeFileSync(path.join(webDir, 'assets', 'app.js'), 'console.log(2)');
      const rebuilt = await fetch(`${base}/assets/app.js`, {
        headers: { 'if-none-match': asset.headers.get('etag') ?? '' },
      });
      expect(rebuilt.status, '内容变了必须重下').toBe(200);
      expect(await rebuilt.text()).toBe('console.log(2)');
    } finally {
      shutdown(app);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('静态托管：webDir 不存在 → 一律 404（含根路径）', async () => {
    const { app, base } = await start();
    try {
      expect((await fetch(`${base}/`)).status).toBe(404);
      expect((await fetch(`${base}/anything`)).status).toBe(404);
    } finally {
      shutdown(app);
    }
  });

  test('单记录读取：/api/records/{store}/{key}（解码命中/404/畸形路径 400）', async () => {
    const { app, base } = await start();
    try {
      await postIngest(base, {
        store: 'douban_records',
        entries: [entry('movie::1292052', { status: 2, rating: 9 }), entry('movie::a b')],
      });

      const ok = await fetch(
        `${base}/api/records/douban_movie/${encodeURIComponent('movie::1292052')}`,
      );
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { key: string; record: { status: number; rating: number } };
      expect(body.key).toBe('movie::1292052');
      expect(body.record.status).toBe(2);
      expect(body.record.rating).toBe(9);

      // 解码路径：带空格的键经百分号编码命中
      const spaced = await fetch(
        `${base}/api/records/douban_movie/${encodeURIComponent('movie::a b')}`,
      );
      expect(spaced.status).toBe(200);

      expect((await fetch(`${base}/api/records/douban_movie/nope`)).status).toBe(404);
      expect((await fetch(`${base}/api/records/only-store`)).status).toBe(400); // 缺 key 段
      expect((await fetch(`${base}/api/records/douban_movie/`)).status).toBe(400); // 空 key 段
      // 查询面以表寻址：旧写入线形状 `*_records` 不是合法表名
      expect((await fetch(`${base}/api/records/douban_records/movie%3A%3A1`)).status).toBe(400);
    } finally {
      shutdown(app);
    }
  });

  test('config：默认只绑 loopback；环境覆盖生效；非法端口拒绝', () => {
    expect(DEFAULT_SERVER_CONFIG.host).toBe('127.0.0.1');
    expect(loadConfig({}).port).toBe(8787);
    expect(loadConfig({}).webDir).toBe(DEFAULT_SERVER_CONFIG.webDir);
    expect(loadConfig({ UMM_SERVER_WEB_DIR: '/custom/web' }).webDir).toBe('/custom/web');
    expect(loadConfig({ UMM_SERVER_PORT: '9000', UMM_SERVER_HOST: '::1' })).toMatchObject({
      port: 9000,
      host: '::1',
    });
    expect(() => loadConfig({ UMM_SERVER_PORT: 'abc' })).toThrow(RangeError);
    expect(() => loadConfig({ UMM_SERVER_PORT: '70000' })).toThrow(RangeError);
  });

  test('server-info：真实文件库如实报告完整性检查**已执行**（skipped=false + 耗时）', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-info-'));
    const dbPath = path.join(dir, 'x.sqlite');
    const { app, base } = await start({ dbPath, webDir: dir });
    try {
      const res = await fetch(`${base}/api/server-info`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        integrity: { mode: string; skipped: boolean; elapsedMs: number };
      };
      expect(body.integrity.mode).toBe('quick');
      expect(body.integrity.skipped, '文件库必须真的被检查').toBe(false);
      expect(body.integrity.elapsedMs, '耗时字段应是数字').toBeGreaterThanOrEqual(0);
    } finally {
      app.close();
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    }
  });

  test('server-info：integrityCheck=off 时如实报告 skipped=true（不谎称验过）', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-info-off-'));
    const dbPath = path.join(dir, 'y.sqlite');
    const { app, base } = await start({ dbPath, webDir: dir, integrityCheck: 'off' });
    try {
      const body = (await (await fetch(`${base}/api/server-info`)).json()) as {
        integrity: { mode: string; skipped: boolean };
      };
      expect(body.integrity.mode).toBe('off');
      expect(body.integrity.skipped).toBe(true);
    } finally {
      app.close();
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    }
  });
});
