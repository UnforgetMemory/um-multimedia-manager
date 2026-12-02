#!/usr/bin/env node
/**
 * 架构分层守卫（umpp W1 · ADR-026 D6）
 *
 * 强制 umpp 七层的依赖方向单向向下：
 *
 *   app → feature → store → scenario → provider → engine → libraries
 *   dependency direction   ────→
 *
 * 检查项：
 *   A. 层映射完备性 —— src/ 下每个源文件都必须能映射到某一层
 *   B. 依赖方向    —— 禁止向上依赖（跨层反向）
 *   C. libraries 纯度 —— 纯层不得依赖任何业务层（C 的目标集是 B 的子集，故
 *                       违规时二者常同时命中，属预期而非重复缺陷）
 *   D. domain 纯度  —— domain 不得依赖业务层与基础设施（夹具树与实包同规则）
 *   D2. 实包边界    —— packages/{domain,contracts,database,platform-adapters,web-ui}/src 与 apps/{server,web,mcp}/src 只用包内相对导入；
 *                        跨包引用限白名单（contracts→domain；database→domain；**platform-adapters→{domain,contracts}**；
 *                        server→{domain,contracts,database}；web→{contracts,web-ui}；mcp→{contracts}；domain→无；
 *                        web-ui→无（共享 UI 层，纯 Vue + 令牌）；
 *                        白名单外的任何 '@umm/' 引用 = 违规，含 @umm/extension）；
 *                        禁 '@/' 别名与越出包根的相对路径
 *   E. 内容脚本禁令 —— 不得直连 IndexedDB；不得深路径绕过 database 门面
 *   F. 解析/策略契约 —— `unpackageDataset` 的调用点必须同时调用
 *                       `validateDatasetVersion`（版本兼容策略归调用方，
 *                       见 src/libraries/utils/zip-utils.ts 头注）
 *   G. Node 专属包 —— 扩展（浏览器运行时）不得引用 @umm/database / @umm/server / @umm/mcp
 *                       （dependency-rules §3 约束 6/7：运行时隔离的双向守卫，D2 管包侧、G 管扩展侧）
 *   W. 警告项       —— 内容脚本直连 chrome.storage
 *
 * Usage: node scripts/check-architecture.cjs [--json] [--warn-only]
 *   exit 1 on any FAIL（--warn-only 时恒 exit 0，仅打印）
 *   --json 时**仅 stdout 输出单个 JSON 文档**（进度行改走 stderr），可被 JSON.parse 直接消费
 *
 * 设计说明（为什么这些规则是可辩护的）：
 *   - src/types/ 被显式豁免方向检查：它是跨切面类型枢纽（被各层反向引用是设计使然），
 *     且自身以 type-only 方式引用 provider 的 DTO。豁免是记录在案的例外，非疏漏。
 *   - domain（src/domain 夹具树与 packages/domain 实包）不设秩：其纯度由规则
 *     D/D2 负责，避免与 B 重复报错。
 *   - src/entrypoints/ 归 app 层（WXT 入口 = 应用装配）；其 content 编排子树单独归 scenario。
 *   - libraries 层（src/libraries/）：原 shared/{ui,styles,locales,plugins,identity,toast}
 *     + utils + config.ts，均为业务无关的共享基元（umpp W3 L1 已迁入）。
 *   - libraries 允许依赖 domain / types：这两者是无基础设施依赖的最内层契约，
 *     允许依赖它们是依赖倒置的体现；禁止的是 libraries 依赖 app/feature/store/
 *     scenario/provider/engine（那才构成「公共层被业务腐蚀」）。
 *   - 层间「同层引用」与「向下引用」均合法；只有「向上」才违规。
 *   - *.d.ts 是环境声明文件而非模块，不参与层映射。
 */
const fs = require('node:fs');
const path = require('node:path');
const { stripComments } = require('./lib/strip-comments.cjs');

const root = path.resolve(__dirname, '..');
/**
 * 被检查的源码根目录。默认 `src/`；可用 `ARCH_SRC`（相对 root 或绝对路径）覆盖——
 * 供守卫自身的双向验证（合法通过 / 违规被拒）与规则回归测试使用。
 */
const SRC = process.env.ARCH_SRC
  ? path.resolve(root, process.env.ARCH_SRC)
  : path.join(root, 'src');

/**
 * workspace 实包根（packages/*；W3 起本脚本位于 apps/extension/scripts，
 * 故上溯两级到仓库根）。
 * - 常规运行：默认扫描（存在时），规则 = D 纯度 + D2 包边界。
 * - 夹具模式（ARCH_SRC 已设）：默认关闭，避免夹具运行误扫真实仓库；
 *   要测包规则时用 ARCH_DOMAIN_SRC / ARCH_CONTRACTS_SRC / ARCH_DATABASE_SRC /
 *   ARCH_SERVER_SRC 显式指向夹具。
 * - allowed = 该包允许引用的 workspace 包前缀（白名单外的 '@umm/' 引用 = 违规）。
 */
const PKG_ROOTS = [
  { name: 'domain', env: process.env.ARCH_DOMAIN_SRC, allowed: ['@umm/domain/'] },
  {
    name: 'contracts',
    env: process.env.ARCH_CONTRACTS_SRC,
    allowed: ['@umm/domain/', '@umm/contracts/'],
  },
  {
    name: 'database',
    env: process.env.ARCH_DATABASE_SRC,
    allowed: ['@umm/domain/', '@umm/database/'],
  },
  {
    name: 'application',
    env: process.env.ARCH_APPLICATION_SRC,
    // 应用操作层（ADR-031 D6）：编排 domain 纯函数 + database 持久化原语；
    // 不触 contracts（线形校验在 HTTP 边界）、不引任何 app。
    allowed: ['@umm/domain/', '@umm/database/', '@umm/application/'],
  },
  {
    name: 'platform-adapters',
    env: process.env.ARCH_PLATFORM_ADAPTERS_SRC,
    // 适配器包：仅 domain/contracts（计划 §5.1「adapters → domain / adapter contracts」）；
    // 不触 database（不直写库）、不引任何 app。
    allowed: ['@umm/domain/', '@umm/contracts/', '@umm/platform-adapters/'],
  },
  {
    name: 'server',
    rel: ['apps', 'server', 'src'],
    env: process.env.ARCH_SERVER_SRC,
    allowed: [
      '@umm/domain/',
      '@umm/contracts/',
      '@umm/database/',
      '@umm/application/',
      '@umm/server/',
    ],
  },
  {
    name: 'web',
    rel: ['apps', 'web', 'src'],
    env: process.env.ARCH_WEB_SRC,
    // 浏览器侧应用：可依赖 contracts（线形）与 web-ui（共享 UI 层）及自身；
    // server/database/extension 一律违规。
    allowed: ['@umm/contracts/', '@umm/web/', '@umm/web-ui'],
  },
  {
    name: 'web-ui',
    rel: ['packages', 'web-ui', 'src'],
    env: process.env.ARCH_WEB_UI_SRC,
    // 共享 UI 层（纯 Vue + Tailwind 令牌）：不依赖任何 workspace 包，也不触数据/网络。
    allowed: ['@umm/web-ui'],
  },
  {
    name: 'mcp',
    rel: ['apps', 'mcp', 'src'],
    env: process.env.ARCH_MCP_SRC,
    // MCP 侧应用（Node）：只可依赖 contracts（线形）与自身；extension/database 一律违规。
    allowed: ['@umm/contracts/', '@umm/mcp/'],
  },
]
  .map((p) => ({
    ...p,
    abs: p.env
      ? path.resolve(root, p.env)
      : process.env.ARCH_SRC
        ? null
        : path.join(root, '..', '..', ...(p.rel ?? ['packages', p.name, 'src'])),
  }))
  .filter((p) => p.abs);

const argv = process.argv.slice(2);
const AS_JSON = argv.includes('--json');
const WARN_ONLY = argv.includes('--warn-only');

/** 进度行：JSON 模式下改走 stderr，保证 stdout 是单一可解析的 JSON 文档。 */
const log = (msg) => {
  if (AS_JSON) process.stderr.write(`${msg}\n`);
  else console.log(msg);
};

// ---------- 层模型 ----------

/**
 * 层 → 秩（数字越大越靠下；依赖只允许流向「秩 >= 自身」）。
 * `domain` 刻意不设秩：其纯度由规则 D 负责，避免 B/D 对同一违规重复报错。
 */
const LAYER_RANK = {
  app: 0,
  feature: 1,
  store: 2,
  scenario: 3,
  provider: 4,
  engine: 5,
  libraries: 6,
  types: 6,
};

/**
 * 方向检查豁免的路径前缀（记录在案的例外）。
 * types/ 是跨切面类型枢纽：既允许被任意层引用，也允许其引用任意层。
 */
const DIRECTION_EXEMPT_PREFIXES = ['types/'];

/** domain 层不得依赖的层（domain 是纯业务模型/契约，不触基础设施与上层）。 */
const FORBIDDEN_FOR_DOMAIN = new Set(['app', 'feature', 'store', 'scenario', 'provider', 'engine']);

/**
 * 路径前缀 → 层。**顺序敏感**：越具体的规则必须越靠前。
 * 前缀均相对 src/（目录规则不带尾斜杠亦可，匹配「该路径本身或其子树」）。
 */
const LAYER_RULES = [
  // —— WXT 入口（app 装配层）；其 content 编排子树单独归 scenario ——
  ['entrypoints/content', 'scenario'],
  ['entrypoints', 'app'],

  // —— 内容注入域：站点 overlay 编排 ——
  ['scenario', 'scenario'],

  // —— UI 状态 ——
  ['store', 'store'],

  // —— 共享基元（libraries）：已从 shared/ 迁至 libraries/（umpp W3 L1）——
  ['libraries/utils', 'libraries'],
  ['libraries/ui', 'libraries'],
  ['libraries/styles', 'libraries'],
  ['libraries/locales', 'libraries'],
  ['libraries/plugins', 'libraries'],
  ['libraries/identity.ts', 'libraries'],
  ['libraries/toast.ts', 'libraries'],
  ['libraries', 'libraries'],

  // —— 通用能力（utils/config 已迁至 libraries/）——
  ['domain', 'domain'],
  ['types', 'types'],

  // —— 层兜底规则（engine/provider/feature；具体子路径规则优先；umpp W3 L2–L5）——
  ['engine', 'engine'],
  ['provider', 'provider'],
  ['feature/optimistic-lock', 'types'],
  ['feature', 'feature'],
];

/** 内容脚本路径判定（用于 E/W 类规则）。 */
function isContentScript(rel) {
  if (rel.startsWith('scenario/')) return true;
  if (rel.startsWith('entrypoints/content/')) return true;
  if (rel.startsWith('entrypoints/') && rel.includes('.content/')) return true;
  return false;
}

/**
 * 路径（src 相对）→ 层。匹配「该前缀本身」或「其子树」。
 *
 * 关键：import 说明符通常**不带扩展名**（`@/shared/identity`），而规则里的文件条目
 * 带扩展名（`shared/identity.ts`）。故两侧统一剥掉 .ts/.tsx/.vue 后再比较，
 * 否则无扩展名说明符会错落到目录兜底规则（曾因此把 libraries 误判为 feature）。
 */
function layerOf(rel) {
  const strip = (p) => p.replace(/\.(ts|tsx|vue)$/, '');
  const clean = strip(rel);
  for (const [prefix, layer] of LAYER_RULES) {
    const p = strip(prefix);
    if (clean === p || clean.startsWith(`${p}/`)) return layer;
  }
  return null;
}

// ---------- 源文件收集 ----------

const failures = [];
const warnings = [];
const fail = (msg) => failures.push(msg);
const warn = (msg) => warnings.push(msg);

/** 扩展名与 tsconfig 的 include 保持一致（含 tsx，避免未来的静默免检盲区）。 */
const SOURCE_RE = /\.(ts|tsx|vue)$/;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (SOURCE_RE.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(abs);
  }
  return out;
}

const files = walk(SRC);
const relOf = (abs) => path.relative(SRC, abs).replace(/\\/g, '/');

/** 一次读取并缓存源码，避免同一文件被多个规则重复读盘。 */
const codeCache = new Map();
function codeOf(abs) {
  let c = codeCache.get(abs);
  if (c === undefined) {
    c = fs.readFileSync(abs, 'utf8');
    codeCache.set(abs, c);
  }
  return c;
}

// ---------- 静态 import 提取 ----------

/**
 * 提取模块说明符。覆盖真实代码中出现的全部静态/动态导入形态：
 *   - `from 'x'` / `from "x"`（含 `import type`、`export … from`）
 *   - 副作用导入 `import 'x'`
 *   - 动态 `import('x')` / `import("x")`
 *   - 模板字面量动态导入 `` import(`x`) ``（无反引号内插值）
 *   - `import x = require('x')` 与裸 `require('x')`
 *
 * 已知局限（Assumption）：含插值的模板字面量（`` import(`@/${n}`) ``）无法静态解析，
 * 此类写法在本仓库当前不存在；若未来引入，需改走 AST 解析。
 */
function extractImports(code) {
  code = stripComments(code);
  const specs = [];
  const patterns = [
    /(?:from|import)\s*(?:type\s*)?\(?\s*['"]([^'"]+)['"]/g,
    /(?:from|import)\s*(?:type\s*)?\(?\s*`([^`$]+)`/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) specs.push(m[1]);
  }
  return specs;
}

/** 说明符 → src 相对路径（无法解析到 src 内则返回 null）。 */
function resolveSpecifier(spec, fromRel) {
  let s = spec;
  const q = s.search(/[?#]/);
  if (q >= 0) s = s.slice(0, q);
  if (s.startsWith('@/')) return s.slice(2);
  if (s.startsWith('.')) {
    const base = path.posix.dirname(fromRel);
    return path.posix.normalize(path.posix.join(base, s));
  }
  return null; // 裸包名 / 绝对 URL
}

/** src 相对路径是否落在给定前缀（本身或子树）内。 */
const under = (rel, prefix) => rel === prefix || rel.startsWith(`${prefix}/`);

// ---------- A. 层映射完备性 ----------

const unmapped = [];
for (const abs of files) {
  const rel = relOf(abs);
  if (!layerOf(rel)) unmapped.push(rel);
}
if (unmapped.length) {
  fail(`A. 层映射缺口的文件 ${unmapped.length} 个（需在 LAYER_RULES 登记）：`);
  for (const r of unmapped.slice(0, 20)) failures.push(`     ${r}`);
} else {
  log(`  ok  A. 层映射完备（${files.length} 个源文件全部可映射）`);
}

// ---------- B/C/D. 依赖方向 ----------

let edgeCount = 0;
for (const abs of files) {
  const rel = relOf(abs);
  const selfLayer = layerOf(rel);
  if (!selfLayer) continue;

  for (const spec of extractImports(codeOf(abs))) {
    const target = resolveSpecifier(spec, rel);
    if (!target) continue;
    const targetLayer = layerOf(target);
    if (!targetLayer) continue;
    edgeCount++;

    const selfExempt = DIRECTION_EXEMPT_PREFIXES.some((p) => rel.startsWith(p));
    const targetExempt = DIRECTION_EXEMPT_PREFIXES.some((p) => target.startsWith(p));
    const selfRank = LAYER_RANK[selfLayer];
    const targetRank = LAYER_RANK[targetLayer];

    // B. 方向检查（types/ 与本文件自身豁免；domain 无秩故天然跳过，
    //    其纯度由规则 D 单独负责）
    if (
      !selfExempt &&
      !targetExempt &&
      selfRank !== undefined &&
      targetRank !== undefined &&
      targetRank < selfRank
    ) {
      fail(`B. 向上依赖：${selfLayer}(秩 ${selfRank}) → ${targetLayer}(秩 ${targetRank})`);
      failures.push(`     ${rel}  →  ${spec}`);
    }

    // C. libraries 纯度（允许的最内层契约：libraries / types / domain）
    if (
      selfLayer === 'libraries' &&
      targetLayer !== 'libraries' &&
      targetLayer !== 'types' &&
      targetLayer !== 'domain'
    ) {
      fail(`C. libraries 纯度：${rel} 依赖了 ${targetLayer} 层`);
      failures.push(`     →  ${spec}`);
    }

    // D. domain 纯度
    if (selfLayer === 'domain' && FORBIDDEN_FOR_DOMAIN.has(targetLayer)) {
      fail(`D. domain 纯度：${rel} 依赖了 ${targetLayer} 层`);
      failures.push(`     →  ${spec}`);
    }
  }
}
log(`  ok  B/C/D. 已检查 ${edgeCount} 条层间依赖边`);

// ---------- D2. 实包边界（packages/domain、packages/contracts） ----------

/**
 * 实包内只允许包内相对导入 + 白名单跨包引用：
 *  - '@/' 是 app 的 src 别名 —— 包引用它 = packages 反向依赖 app 源码；
 *  - 相对导入越出包根同理；
 *  - 白名单外的任何 '@umm/' 引用 = 违规（如 domain → contracts 会成环；
 *    server → @umm/extension = 反向依赖扩展实现，dependency-rules §3 约束 6）。
 * 裸包名（npm 依赖）暂不判向 —— database→better-sqlite3、server→zod 已登记，
 * 新增 npm 依赖时在本文件与 dependency-rules 登记。
 * 已知局限（与 B/C/D 同口径）：说明性注释里出现被引号包裹的 from '…' 文本
 * 会被当作真实导入（正则口径不剥注释）——包内注释避免该写法。
 */
for (const pkg of PKG_ROOTS) {
  const pkgFiles = fs.existsSync(pkg.abs) ? walk(pkg.abs) : [];
  let pkgEdges = 0;
  for (const abs of pkgFiles) {
    const rel = path.relative(pkg.abs, abs).replace(/\\/g, '/');
    for (const spec of extractImports(codeOf(abs))) {
      const s = spec.split(/[?#]/)[0];
      if (pkg.allowed.some((p) => s.startsWith(p))) continue; // 自包/白名单跨包引用
      if (s.startsWith('@umm/')) {
        fail(`D2. ${pkg.name} 包跨包依赖方向违规：${rel} → ${spec}`);
        continue;
      }
      if (s.startsWith('@/')) {
        fail(`D2. ${pkg.name} 包引用 src 别名（须改为包内相对导入）：${rel} → ${spec}`);
        continue;
      }
      if (!s.startsWith('.')) continue; // 裸包名（npm 依赖）——见上方局限
      pkgEdges++;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), s));
      if (target.startsWith('../')) {
        fail(`D2. ${pkg.name} 包相对导入越出包根：${rel} → ${spec}`);
      }
    }
  }
  log(`  ok  D2. 已检查 ${pkg.name} 包 ${pkgFiles.length} 文件 / ${pkgEdges} 条包内相对边`);
}

// ---------- G. server 专属包禁令（浏览器运行时不得引用） ----------

/**
 * dependency-rules §3 约束 7：server 专属模块不被浏览器运行时导入。
 * @umm/database（better-sqlite3 原生模块）与 @umm/server（node:http）都只能在
 * Node 侧运行；扩展侧引用它们会经 tsconfig paths 通过类型检查，却只在打包
 * /运行时才爆——故显式判死。数据面跨界一律走消息层（扩展）/ HTTP（server）。
 * 前缀双形态都咬：`@umm/database/x` 与裸 `@umm/database`。
 */
const SERVER_ONLY_PACKAGES = ['@umm/database', '@umm/server', '@umm/mcp'];
const serverOnlyHit = (spec) =>
  SERVER_ONLY_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`));
for (const abs of files) {
  const rel = relOf(abs);
  for (const spec of extractImports(codeOf(abs))) {
    if (serverOnlyHit(spec)) {
      fail(`G. 扩展引用 server 专属包（须经消息/HTTP 边界，不得直接导入）：${rel} → ${spec}`);
    }
  }
}
log(`  ok  G. 已检查 ${files.length} 个扩展源文件的 server 专属包引用`);

// ---------- E/W. 内容脚本专项 ----------

/** 内容脚本禁止深路径访问的 database 内部模块（必须经 index 的 Store 门面）。 */
const DB_INTERNAL_PATHS = [
  'engine/database/models',
  'engine/database/api',
  'engine/database/migrate',
  'engine/database/query-utils',
];

let contentScriptCount = 0;
for (const abs of files) {
  const rel = relOf(abs);
  if (!isContentScript(rel)) continue;
  contentScriptCount++;
  const code = codeOf(abs);

  // E1. 不得直连 IndexedDB（AGENTS.md：内容脚本一律走 chrome.runtime.sendMessage）
  if (/\bindexedDB\b/.test(code)) {
    fail(`E. 内容脚本直连 IndexedDB：${rel}`);
  }

  // E2. 不得深路径绕过 database 门面（经统一说明符提取，覆盖副作用导入与
  //     `models/index` 之类的多级路径）
  for (const spec of extractImports(code)) {
    const target = resolveSpecifier(spec, rel);
    if (!target) continue;
    if (DB_INTERNAL_PATHS.some((p) => under(target, p))) {
      fail(`E. 内容脚本绕过 database 门面（应经 @/engine/database 的 Store）：${rel} → ${spec}`);
    }
  }

  // W. chrome.storage 直连（现状存在，登记为警告以驱动后续收敛）
  if (/chrome\.storage\.(local|sync|session|managed)/.test(code)) {
    warn(`W. 内容脚本直连 chrome.storage：${rel}`);
  }
}
log(`  ok  E. 已检查 ${contentScriptCount} 个内容脚本文件`);

// ---------- E3. 注入界面的交互语义（ADR-051）----------
// 背景：浮层里「可点元素」曾长期是 `<div>/<span>` + click handler —— 键盘不可达、屏幕阅读器
// 识别不到，而且让 e2e 只能锁 role=button/tabindex 这类合成语义（ADR-050 里 6 条长红就是这么来的）。
// 现在可点元素一律是真 `<a>`/`<button>`（实测全仓此类裸挂 click 的 div/span 归零）。
// 这条是**零基线棘轮**：新增 `<div @click>` 必须写成 role + tabindex（或改用 a/button）。
const INTERACTIVE_TAG_RE = /<(div|span)\b/g;
const CLICK_MARK_RE = /@click|onclick|addEventListener\(\s*['"]click/;
/** 取起始标签的属性区（到该标签的 `>` 为止；引号内的 `>` 不截断）。 */
function startTagOf(code, fromIndex) {
  let quote = '';
  for (let i = fromIndex; i < code.length && i < fromIndex + 1500; i++) {
    const ch = code[i];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '>') return code.slice(fromIndex, i + 1);
  }
  return '';
}
let interactiveSemanticsChecked = 0;
let bareClickDivs = 0;
for (const abs of files) {
  const rel = relOf(abs);
  if (!isContentScript(rel) && !rel.includes('scenario/')) continue;
  if (!/\.(vue|ts)$/.test(rel)) continue;
  const code = codeOf(abs);
  interactiveSemanticsChecked++;
  for (const match of code.matchAll(INTERACTIVE_TAG_RE)) {
    const tag = startTagOf(code, match.index);
    if (!tag || !CLICK_MARK_RE.test(tag)) continue;
    // 键盘/语义兜底：role + tabindex 二者都有才算可接受（只写一个仍是不可达/无角色）
    const hasRole = /\brole\s*=|\b:role\s*=/.test(tag);
    const hasTabindex = /\btabindex\s*=|\b:tabindex\s*=/.test(tag);
    if (hasRole && hasTabindex) continue;
    bareClickDivs++;
    const line = code.slice(0, match.index).split('\n').length;
    fail(
      `E3. 注入界面里的 <${match[1]}> 裸挂 click（需 role+tabindex，或改用 <a>/<button>）：` +
        `${rel}:${line}`,
    );
  }
}
log(
  `  ok  E3. 已检查 ${interactiveSemanticsChecked} 个注入界面文件的交互语义` +
    `（裸 click 的 div/span：${bareClickDivs}）`,
);

// ---------- F. 解析/策略分离契约 ----------

/**
 * `src/libraries/utils/zip-utils.ts` 只负责解析，不再内置版本门禁（ADR-026 W1 分层修复）。
 * 因此**每个调用点**都必须自行调用 `validateDatasetVersion` —— 否则该处导入
 * 链路会静默失去版本护栏。
 *
 * 断言粒度必须落在**调用点**而非文件：文件级共存检查会漏掉「同一文件有 N 处
 * 调用、只删其中一处的校验」这种退化（2026-09-25 重审实测 MUT-ONE 漏检）。
 * 故逐行定位调用点，并要求其后 WINDOW 行窗口内出现校验调用。
 */
const UNPACK_CHECK_WINDOW = 5;
let unpackCallSites = 0;
for (const abs of files) {
  const rel = relOf(abs);
  const code = codeOf(abs);
  if (!/\bunpackageDataset\s*\(/.test(code)) continue;
  // 定义模块本身不是调用点
  if (/export\s+async\s+function\s+unpackageDataset\b/.test(code)) continue;

  const lines = code.split('\n');
  lines.forEach((line, i) => {
    if (!/^\s*(?:\/\/|\*)/.test(line) && /\bunpackageDataset\s*\(/.test(line)) {
      unpackCallSites++;
      const window = lines.slice(i, i + UNPACK_CHECK_WINDOW + 1).join('\n');
      if (!/\bvalidateDatasetVersion\s*\(/.test(window)) {
        fail(
          `F. unpackageDataset 调用点(第 ${i + 1} 行)缺少版本校验：${rel}` +
            `（版本策略归调用方，须在该处调用 validateDatasetVersion）`,
        );
      }
    }
  });
}
log(`  ok  F. 已检查 ${unpackCallSites} 个 unpackageDataset 调用点`);

// ---------- H. 共享层 composable 的消费方数量（ADR-039 / ADR-049）----------
// ADR-039：「≥2 个真实消费方才提取」。这条规则此前**没有守卫**——共享层（web-ui 原语库、
// extension feature/、douban shared/）里出现只有一个消费方的 composable 也不会有任何信号，
// 实测 `feature/composables/use-debounced-query.ts` 就只有 `use-record-lookup` 一个消费者。
//
// 判据：只统计**非测试**导入方（测试直连模块不算消费方——那正是被清理的那种情形）。
// 范围刻意只覆盖「共享层」：应用/页面本地（`apps/web/src/movies/use-*.ts`、
// `scenario/**/pages/*/composables/`）允许单消费者——它们是 600 行尺寸上限的泄压阀
// （实测 MoviesView.vue 592 行 / 上限 600），属「内聚拆分」而非「复用抽象」。
// 共享层目录（相对仓库根）。scenario 下各级 shared/composables 由下方递归收集。
const REPO_ROOT_DIR = path.resolve(root, '..', '..');
const SHARED_COMPOSABLE_ROOTS = [
  'packages/web-ui/src/composables',
  'apps/extension/src/feature/composables',
];
/** 收集所有「共享层」composable 文件（含 scenario 下各级 shared/composables）。 */
function collectSharedComposables() {
  const out = [];
  const addDir = (absDir) => {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (entry.isFile() && /^use-[a-z0-9-]+\.ts$/.test(entry.name)) {
        out.push(path.join(absDir, entry.name));
      }
    }
  };
  for (const rel of SHARED_COMPOSABLE_ROOTS) {
    const abs = path.resolve(REPO_ROOT_DIR, rel);
    if (fs.existsSync(abs)) addDir(abs);
  }
  const scenarioRoot = path.resolve(REPO_ROOT_DIR, 'apps/extension/src/scenario');
  const walkShared = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(d, entry.name);
      if (entry.name === 'composables' && full.split(path.sep).includes('shared')) addDir(full);
      else walkShared(full);
    }
  };
  if (fs.existsSync(scenarioRoot)) walkShared(scenarioRoot);
  return out;
}
// 消费方统计要跨 workspace（web-ui 原语库、apps/web、extension），因此独立走一遍全仓 src，
// 不复用 arch 的 extension-only 文件集（那会把 web-ui 的消费者算成 0）。
const consumerSources = [];
const walkConsumers = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/node_modules|dist|tests|test-results/.test(entry.name)) walkConsumers(full);
    } else if (/\.(vue|ts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      consumerSources.push({ abs: full, code: fs.readFileSync(full, 'utf8') });
    }
  }
};
for (const rel of ['packages/web-ui/src', 'apps/web/src', 'apps/extension/src']) {
  const abs = path.resolve(REPO_ROOT_DIR, rel);
  if (fs.existsSync(abs)) walkConsumers(abs);
}
const sharedComposables = collectSharedComposables();
for (const abs of sharedComposables) {
  const base = path.basename(abs, '.ts');
  const importRe = new RegExp(
    `from\\s+['"][^'"]*\\/${base}['"]|import\\(\\s*['"][^'"]*\\/${base}['"]`,
  );
  const consumers = consumerSources.filter((s) => s.abs !== abs && importRe.test(s.code));
  if (consumers.length < 2) {
    fail(
      `H. 共享层 composable 消费方不足（${consumers.length}）：` +
        `${path.relative(REPO_ROOT_DIR, abs).replace(/\\/g, '/')}` +
        `（ADR-039/049：≥2 个真实消费方才放共享层；单消费者请下沉到消费方目录）`,
    );
  }
}
log(`  ok  H. 已检查 ${sharedComposables.length} 个共享层 composable 的消费方数量`);

// ---------- 兄弟模块深路径（警告）—— 已退役（2026-10-09） ----------
// 原规则针对 D6 前的 `features/` 兄弟子包；层名已改 `feature/`、子包拆入
// `provider/`，且 provider 存在若干**冻结公开路径**（sehuatang-cache/models、
// neodb/api 的兼容 re-export 等），机械「只许 barrel」警告会误报。
// 敏感面（内容脚本绕 database 门面）已由 E2 覆盖；普查确认 src/tests 对
// `features/` 前缀零引用（2026-10-09），故退役。

// ---------- 输出 ----------

if (AS_JSON) {
  process.stdout.write(
    `${JSON.stringify({ failures, warnings, files: files.length, edges: edgeCount }, null, 2)}\n`,
  );
  process.exit(failures.length && !WARN_ONLY ? 1 : 0);
}

console.log('');
if (warnings.length) {
  console.log(`⚠️  警告 ${warnings.length} 条（不阻断）`);
  for (const w of warnings) console.log(`   ${w}`);
  console.log('');
}
if (failures.length) {
  console.log(`❌ 违规 ${failures.length} 条`);
  for (const f of failures) console.log(`   ${f}`);
  console.log('');
  console.log('架构分层守卫：FAIL');
  process.exit(WARN_ONLY ? 0 : 1);
}
console.log('✅ 架构分层守卫：PASS');
