import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  APPLICATION_PKG_LEGAL,
  APPLICATION_PKG_VIOLATING,
  CONTRACTS_PKG_LEGAL,
  CONTRACTS_PKG_VIOLATING,
  DOMAIN_PKG_LEGAL,
  DOMAIN_PKG_VIOLATING,
  LEGAL_TREE,
  runGuard,
  writeTree,
} from '../helpers/architecture-guard-fixtures';

/**
 * 架构分层守卫 · **实包 D2 边界**双向验证（umpp W1 · ADR-026 D6）。
 *
 * 每个 workspace 实包两组夹具：合法（白名单跨包引用 + 包内相对导入 → PASS）
 * + 违规（`@/` 别名 / 越根相对 / 白名单外跨包 → FAIL）。新增实包时在本 spec
 * 追加同型两组（dependency-rules.md §4.2 义务）。
 *
 * 夹具树与 runGuard 的单一事实来源在 `../helpers/architecture-guard-fixtures.ts`
 * （与层规则 spec 共用；2026-10-16 拆分）。
 */

test.describe('架构分层守卫 · 实包 D2 边界', () => {
  test('domain 实包：包内相对导入 → PASS（D2 确实扫到了夹具）', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dpkg-src-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dpkg-ok-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, DOMAIN_PKG_LEGAL);

    const { status, out } = runGuard(srcDir, [], pkgDir);
    expect(status).toBe(0);
    expect(out).toContain('PASS');
    // 防「包扫描实际没跑」：必须报告扫描了夹具的 3 个文件
    expect(out).toContain('D2. 已检查 domain 包 3 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('domain 实包：@/ 别名与越根相对导入 → FAIL（D2 双向都咬）', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dpkg-src2-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dpkg-bad-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, DOMAIN_PKG_VIOLATING);

    const { status, out } = runGuard(srcDir, [], pkgDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. domain 包引用 src 别名');
    expect(out).toContain('record/bad-src-alias.ts');
    expect(out).toContain('D2. domain 包相对导入越出包根');
    expect(out).toContain('record/bad-escape.ts');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('contracts 实包：跨包白名单（→@umm/domain）与包内相对导入 → PASS', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-ctpkg-src-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-ctpkg-ok-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, CONTRACTS_PKG_LEGAL);

    const { status, out } = runGuard(srcDir, [], undefined, pkgDir);
    expect(status).toBe(0);
    expect(out).toContain('PASS');
    // 白名单跨包引用（@umm/domain/…）不得被算作违规；且 contracts 根确实被扫描
    expect(out).toContain('D2. 已检查 contracts 包 2 文件');
    expect(out).not.toContain('跨包依赖方向违规');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('contracts 实包：@/ 别名与越根相对导入 → FAIL', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-ctpkg-src2-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-ctpkg-bad-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, CONTRACTS_PKG_VIOLATING);

    const { status, out } = runGuard(srcDir, [], undefined, pkgDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. contracts 包引用 src 别名');
    expect(out).toContain('bad-src-alias.ts');
    expect(out).toContain('D2. contracts 包相对导入越出包根');
    expect(out).toContain('bad-escape.ts');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('跨包方向违规：domain → contracts 必须被拒', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-cross-src-'));
    const domDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-cross-dom-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(domDir, {
      ...DOMAIN_PKG_LEGAL,
      'record/bad-cross.ts':
        "import type { Provider } from '@umm/contracts/platform'\nexport type P = Provider\n",
    });

    const { status, out } = runGuard(srcDir, [], domDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. domain 包跨包依赖方向违规');
    expect(out).toContain('record/bad-cross.ts');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(domDir, { recursive: true, force: true });
  });

  test('database 实包：npm 裸依赖放行；@/ 别名越界 → FAIL', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dbpkg-src-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-dbpkg-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, {
      'open.ts': "import Database from 'better-sqlite3'\nexport const d = Database\n",
      'bad.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
    });

    const { status, out } = runGuard(srcDir, [], undefined, undefined, pkgDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. database 包引用 src 别名');
    expect(out).toContain('bad.ts');
    // npm 裸依赖（better-sqlite3）不是违规
    expect(out).not.toContain('open.ts');
    expect(out).toContain('D2. 已检查 database 包 2 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('server 应用根（apps/server/src）同样受 D2 约束', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-srv-src-'));
    const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-srv-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(appDir, {
      'routes.ts': "import { z } from 'zod'\nexport const s = z.string()\n",
      'bad.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
    });

    const { status, out } = runGuard(srcDir, [], undefined, undefined, undefined, appDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. server 包引用 src 别名');
    expect(out).toContain('bad.ts');
    expect(out).not.toContain('routes.ts'); // npm 裸依赖放行
    expect(out).toContain('D2. 已检查 server 包 2 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  test('server 实包：引用 @umm/extension 反向依赖扩展实现 → FAIL（约束 6）', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-srvx-src-'));
    const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-srvx-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(appDir, {
      'main.ts':
        "import { bg } from '@umm/extension/entrypoints/background'\nexport const x = bg\n",
    });

    const { status, out } = runGuard(srcDir, [], undefined, undefined, undefined, appDir);
    expect(status).toBe(1);
    expect(out).toContain('D2. server 包跨包依赖方向违规');
    expect(out).toContain('main.ts');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  test('web 应用根（apps/web/src）：白名单=contracts/web-ui 自身；@/ 别名与跨包越界依赖被拒', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-web-src-'));
    const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-web-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(appDir, {
      'api.ts':
        "import type { HealthResponse } from '@umm/contracts/api'\nexport type H = HealthResponse\n",
      'ok-webui.ts': "import { UiButton } from '@umm/web-ui'\nexport const B = UiButton\n",
      'bad.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
      'bad-server.ts':
        "import { createApp } from '@umm/server/app'\nexport const app = createApp\n",
    });

    const { status, out } = runGuard(
      srcDir,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      appDir,
    );
    expect(status).toBe(1);
    expect(out).toContain('D2. web 包引用 src 别名');
    expect(out).toContain('bad.ts');
    expect(out).toContain('D2. web 包跨包依赖方向违规');
    expect(out).toContain('bad-server.ts');
    expect(out).not.toContain('api.ts'); // 白名单（contracts）放行，不得出现在违规列表
    expect(out).not.toContain('ok-webui.ts'); // 白名单（web-ui 共享 UI 层）放行
    expect(out).toContain('D2. 已检查 web 包 4 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  test('mcp 应用根（apps/mcp/src）：白名单=contracts 自身；@umm/server 越界与 @/ 别名被拒', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-mcp-src-'));
    const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-mcp-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(appDir, {
      'server.ts':
        "import type { StoresResponse } from '@umm/contracts/api'\nexport type S = StoresResponse\n",
      'bad-server.ts':
        "import { createApp } from '@umm/server/app'\nexport const app = createApp\n",
      'bad-alias.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
    });

    const { status, out } = runGuard(
      srcDir,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      appDir,
    );
    expect(status).toBe(1);
    expect(out).toContain('D2. mcp 包跨包依赖方向违规');
    expect(out).toContain('bad-server.ts');
    expect(out).toContain('D2. mcp 包引用 src 别名');
    expect(out).toContain('bad-alias.ts');
    expect(out).not.toContain('server.ts 引用'); // 白名单（contracts）放行
    expect(out).toContain('D2. 已检查 mcp 包 3 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  test('platform-adapters 包：白名单=domain/contracts；引 database/app 被拒', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-pa-src-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-pa-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, {
      'imdb/scan.ts':
        "import { clampRating10 } from '@umm/domain/record/rating-clamp'\nexport const c = clampRating10\n",
      'bad-db.ts':
        "import { openDatabase } from '@umm/database/open'\nexport const d = openDatabase\n",
      'bad-alias.ts': "import type { StoreRecord } from '@/types'\nexport type X = StoreRecord\n",
    });

    const { status, out } = runGuard(
      srcDir,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      pkgDir,
    );
    expect(status).toBe(1);
    expect(out).toContain('D2. platform-adapters 包跨包依赖方向违规');
    expect(out).toContain('bad-db.ts');
    expect(out).toContain('D2. platform-adapters 包引用 src 别名');
    expect(out).toContain('bad-alias.ts');
    expect(out).not.toContain('scan.ts'); // 白名单（domain）放行
    expect(out).toContain('D2. 已检查 platform-adapters 包 3 文件');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('application 包（ADR-031 D6）：白名单=domain/database → PASS', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-appkg-src-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-appkg-ok-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, APPLICATION_PKG_LEGAL);

    const { status, out } = runGuard(
      srcDir,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      pkgDir,
    );
    expect(status).toBe(0);
    expect(out).toContain('PASS');
    expect(out).toContain('D2. 已检查 application 包 1 文件');
    expect(out).not.toContain('跨包依赖方向违规');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });

  test('application 包：引 contracts（白名单外）与 @/ 别名 → FAIL（约束 3）', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-appkg-src2-'));
    const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-appkg-bad-'));
    writeTree(srcDir, LEGAL_TREE);
    writeTree(pkgDir, APPLICATION_PKG_VIOLATING);

    const { status, out } = runGuard(
      srcDir,
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      pkgDir,
    );
    expect(status).toBe(1);
    expect(out).toContain('D2. application 包跨包依赖方向违规');
    expect(out).toContain('bad-contracts.ts');
    expect(out).toContain('D2. application 包引用 src 别名');
    expect(out).toContain('bad-src-alias.ts');

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(pkgDir, { recursive: true, force: true });
  });
});
