import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const REPO_ROOT = path.resolve(process.cwd(), '..', '..');

/**
 * 仓库级不变量守卫（与模板静态一致性分开：本文件管「事实源/工作流/测试选择器」这类跨文件约定，
 * 模板文件只管「模板与样式契约」；拆分同时满足 size:check ≤600 行）。
 */
test.describe('仓库不变量', () => {
  test('CI 工作流里的 npm run 脚本都存在，且关键门禁全部被调用', () => {
    // workflow 与根 scripts 是两套事实：删/改名脚本后 CI 只会在远端红；这里本地钉住。
    const workflow = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    const rootPkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    const scripts = rootPkg.scripts ?? {};

    const referenced = new Set<string>();
    for (const match of workflow.matchAll(/npm run ([a-z0-9:_-]+)/g)) {
      if (match[1]) referenced.add(match[1]);
    }
    expect(referenced.size, 'CI 至少调用若干 npm 脚本').toBeGreaterThan(10);
    for (const name of referenced) {
      expect(scripts[name], `ci.yml 引用的 npm run ${name} 在根 scripts 中存在`).toBeTruthy();
    }

    // 关键门禁不得从 CI 里悄悄消失（与 AGENTS「CI 侧」清单同源）
    for (const required of [
      'type-check',
      'web:build',
      // 扩展 e2e 冒烟需先构建扩展（Unit Tests job 内）
      'build',
      'test:unit',
      // CI 里 web e2e 用 workspace 作用域写法（`npm run test:e2e -w @umm/web`），等价于根 web:e2e
      'test:e2e',
      'web:probes',
      'arch:check',
      'ds:check',
      'scope:check',
      'naming:check',
      'size:check',
      'doc:check',
      'orphan:check',
      'any:check',
      'isolation:check',
      'console:check',
      'cjk:check',
      'i18n:check',
      'lint',
      'format:check',
    ]) {
      expect(referenced.has(required), `ci.yml 必须调用 npm run ${required}`).toBe(true);
    }

    /**
     * **本地 `web:e2e` 必须先构建**（X144）。
     *
     * CI 里是两步（`web:build` 然后 `npm run test:e2e -w @umm/web`），但本地根命令
     * `web:e2e` 曾经只是 workspace 代理 `test:e2e`——**少了 build**。而 web e2e 的页面
     * 由 server 托管 `apps/web/dist`（`boot()` 只起 server，不自带前端），于是
     * 「改源码 → 跑 web:e2e」验证的是**旧构建产物**：源码改动完全不生效，
     * 破坏源码做 bite check 也等于没破坏（X143 实测踩到）。
     *
     * 这不是 CI 缺陷（CI 一直是对的），而是**本地命令与 CI 行为不一致**。
     * 这里钉住「本地命令包含构建」，防止将来有人为了「省 1 秒」把 build 去掉。
     */
    expect(scripts['web:e2e'] ?? '', 'web:e2e 必须先 web:build（否则测的是旧 dist）').toMatch(
      /web:build\s*&&/,
    );
    const buildJob =
      workflow.split(/^  build:[ \t]*\r?$/m)[1]?.split(/^  [a-zA-Z0-9_-]+:[ \t]*\r?$/m)[0] ?? '';
    expect(buildJob, 'Build 必须等待 UI Probes 通过').toMatch(
      /^\s+needs:\s*\[[^\]]*\bui-probes\b[^\]]*\]/m,
    );
    // 扩展 e2e 冒烟子集必须仍在（防跨层漂移；全量 9min 不进 CI）
    expect(workflow).toContain('x115-options-local-mirror-live.spec.ts');
    // Node 版本单一事实源
    expect(workflow).toContain("node-version-file: '.nvmrc'");
  });

  test('e2e 规格必须登记在 QUALITY，且 QUALITY 提到的规格都真实存在', () => {
    // 覆盖登记表最容易漂：新增 spec 不写文档、或删 spec 后文档还指着旧文件。
    const e2eDir = path.join(REPO_ROOT, 'apps/web/tests/e2e');
    const specNames = readdirSync(e2eDir)
      .filter((name) => name.endsWith('.spec.ts'))
      .sort();
    expect(specNames.length, 'e2e 规格数量').toBeGreaterThan(20);

    const quality = readFileSync(path.join(REPO_ROOT, 'packages/web-ui/QUALITY.md'), 'utf8');
    for (const name of specNames) {
      expect(quality.includes(name), `QUALITY.md 未登记 e2e 规格：${name}`).toBe(true);
    }

    // 反向：文档里提到的 web-* spec 必须在 e2e 或 unit 目录真实存在
    const unitSpecNames = readdirSync(path.join(REPO_ROOT, 'apps/extension/tests/unit/web'))
      .filter((name) => name.endsWith('.spec.ts'))
      .sort();
    const knownSpecs = new Set([...specNames, ...unitSpecNames]);
    const mentioned = new Set(
      [...quality.matchAll(/`(web-[a-z0-9-]+\.spec\.ts)`/g)].map((match) => match[1] ?? ''),
    );
    for (const name of mentioned) {
      expect(knownSpecs.has(name), `QUALITY.md 提到的规格不存在：${name}`).toBe(true);
    }
  });

  test('测试里不得出现 .only；.skip 只允许在注册表内的动态跳过处', () => {
    // 一个误留下的 .only 会让 CI 静默只跑一条用例 —— 必须静态守卫。
    const roots = [
      path.join(REPO_ROOT, 'apps/extension/tests'),
      path.join(REPO_ROOT, 'apps/web/tests'),
    ];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.mjs')) files.push(full);
      }
    };
    for (const root of roots) walk(root);
    expect(files.length, '测试文件数量').toBeGreaterThan(200);

    const onlyHits: string[] = [];
    const skipHits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
      for (const match of text.matchAll(/\b(?:test|describe|it)\.only\(/g)) {
        onlyHits.push(`${rel}:${match.index ?? 0}`);
      }
      for (const match of text.matchAll(/\b(?:test|describe)\.skip\(/g)) {
        skipHits.push(`${rel}:${match.index ?? 0}`);
      }
    }
    expect(onlyHits, '不允许 .only（会静默跳过其它用例）').toEqual([]);

    // .skip 只允许在「引擎未安装时动态跳过」的跨引擎冒烟里（按文件白名单）；
    // bundle-budget 同类：dist 缺席（CI 的 test:unit 先于 build）时动态跳过，产物在即必跑。
    const SKIP_ALLOWLIST = new Set([
      'apps/web/tests/e2e/web-ui-cross-browser.spec.ts',
      // CDP 媒体特性模拟仅 Chromium 支持；跨引擎跑该 spec 时动态跳过（ADR-117）。
      'apps/web/tests/e2e/web-reduced-transparency.spec.ts',
      'apps/extension/tests/unit/bundle-budget.spec.ts',
    ]);
    const unexpectedSkips = skipHits.filter((hit) => !SKIP_ALLOWLIST.has(hit.split(':')[0] ?? ''));
    expect(unexpectedSkips, '不允许白名单外的 .skip').toEqual([]);
    expect(skipHits.length, '跨引擎动态跳过仍存在').toBeGreaterThan(0);
  });

  test('Node 版本单一事实源一致：.nvmrc / .node-version / engines', () => {
    // 升 Node 时最容易只改一处：.nvmrc（CI 用）、.node-version（nvm/fnm 用）、engines（npm 校验用）。
    const nvmrc = readFileSync(path.join(REPO_ROOT, '.nvmrc'), 'utf8').trim();
    const nodeVersion = readFileSync(path.join(REPO_ROOT, '.node-version'), 'utf8').trim();
    expect(nvmrc, '.nvmrc 主版本').toMatch(/^\d+$/);
    expect(nodeVersion, '.node-version 与 .nvmrc 一致').toBe(nvmrc);

    const rootPkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      engines?: { node?: string };
    };
    const range = rootPkg.engines?.node ?? '';
    const match = range.match(/^>=\s*(\d+)(?:\.\d+)*(?:\.\d+)?\s+<\s*(\d+)/);
    expect(match, 'engines.node 形如 >=N <N+1：' + range).not.toBeNull();
    expect(Number(match![1]), 'engines 下界 = .nvmrc').toBe(Number(nvmrc));
    expect(Number(match![2]), 'engines 上界 = 主版本+1').toBe(Number(nvmrc) + 1);

    // CI 必须以 .nvmrc 为版本源（唯一事实源）
    const workflow = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(workflow).toContain("node-version-file: '.nvmrc'");
  });

  test('扩展版本双源一致 + 运行时基线：package.json ↔ wxt VERSION ↔ 文档', () => {
    // 版本双源（package.json / wxt.config VERSION）与运行时基线（Chrome 119）都是发版关键事实，
    // 手工改一处就会漂：npm run package:* 会同时改，但人为编辑无法保证。
    const extPkg = JSON.parse(
      readFileSync(path.join(REPO_ROOT, 'apps', 'extension', 'package.json'), 'utf8'),
    ) as { version?: string };
    const version = extPkg.version ?? '';
    expect(version, '扩展版本为 semver').toMatch(/^\d+\.\d+\.\d+$/);

    const wxt = readFileSync(path.join(REPO_ROOT, 'apps/extension/wxt.config.ts'), 'utf8');
    const versionMatch = wxt.match(/const VERSION = '([^']+)'/);
    expect(versionMatch, 'wxt.config 声明 VERSION 常量').not.toBeNull();
    expect(versionMatch![1], 'wxt VERSION 与 package.json 一致').toBe(version);

    // 根 package.json 不持版本（单一事实源在 apps/extension）
    const rootPkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      version?: string;
    };
    expect(rootPkg.version, '根 package.json 不持版本').toBeUndefined();

    // 运行时基线：manifest 的 minimum_chrome_version 与 AGENTS 描述一致
    const baseline = wxt.match(/minimum_chrome_version: '(\d+)'/);
    expect(baseline, 'wxt.config 声明 minimum_chrome_version').not.toBeNull();
    const agents = readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8');
    expect(agents, 'AGENTS 的运行时基线与 manifest 一致').toContain('Chrome ' + baseline![1]);
  });

  test('发布构建必须生成静态 CSS 资产：WXT build:before + release bundle 校验', () => {
    // ADR-116 把 Sehuatang 的 21.6 KiB overlay CSS 移出 bundle；任何构建路径
    // 漏跑 copy-sehuatang-css 都会让插件在站点上 fail-closed 还原原页面。
    const wxt = readFileSync(path.join(REPO_ROOT, 'apps/extension/wxt.config.ts'), 'utf8');
    expect(wxt, 'WXT 配置声明 build:before').toContain("'build:before'");
    expect(wxt, 'WXT 配置生成豆瓣 CSS').toContain('copy-douban-css.mjs');
    expect(wxt, 'WXT 配置生成色花堂 CSS').toContain('copy-sehuatang-css.mjs');

    const release = readFileSync(
      path.join(REPO_ROOT, '.github', 'workflows', 'release.yml'),
      'utf8',
    );
    expect(release, 'Release 工作流发布前校验产物资产').toContain('npm run bundle:check');

    const ci = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci, 'CI Build 校验 Chrome 构建产物').toContain('npm run bundle:check');
    expect(ci, 'CI Build 校验 Firefox overlay CSS').toContain('sehuatang-css/overlay.css');
  });
});
