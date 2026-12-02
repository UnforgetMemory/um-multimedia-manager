#!/usr/bin/env node
/**
 * 文档路径守卫（ADR-026 回访波）
 *
 * 断言：源码/测试/包注释里写出的仓库根相对事实源指针（`src/…`、`packages/…`、
 * `apps/…`）必须真实存在（扫描 src、tests、packages）。
 * 动机：L1 迁移（src/shared → src/libraries、src/content → src/scenario、
 * src/features → src/engine|provider）后，14 处「唯一事实源 = src/...」注释
 * 指向已不存在的文件，成为误导后续读者的死指针 —— 与「规范必须门禁化」同一教训。
 *
 * 豁免登记（记录在案的例外，非疏漏）：
 *   - EXEMPT_FILES：一次性迁移脚本，其职责正是描述旧路径 → 新路径映射。
 *   - docs/ 下的 ADR/审计不扫描：历史决策文档按当时路径书写属正确。
 *
 * 用法: node scripts/check-doc-paths.cjs [--self-test]
 *   exit 1 on any violation
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
/** 仓库根（W3 起本脚本位于 apps/extension/scripts）——packages/ 指针相对它解析。 */
const REPO_ROOT = path.resolve(ROOT, '..', '..');

// '../../packages' / '../../apps/server/src' = 仓库根对应子树
const SCAN_DIRS = [
  'src',
  'tests',
  '../../packages',
  '../../apps/server/src',
  '../../apps/web/src',
  '../../apps/web/tests',
  '../../apps/mcp/src',
];
const CODE_EXTS = ['.ts', '.vue', '.js', '.cjs', '.css'];
const PATH_RE = /(?:src|packages|apps)\/[A-Za-z0-9_\-/]+\.(?:ts|vue|js|cjs|css)/g;

const EXEMPT_FILES = new Set(['scripts/fix-l1-imports.cjs', 'scripts/migrate-l1-libraries.cjs']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (CODE_EXTS.includes(path.extname(e.name))) out.push(abs);
  }
  return out;
}

function collect() {
  const violations = [];
  let checked = 0;
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (EXEMPT_FILES.has(rel)) continue;
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(PATH_RE)) {
        checked++;
        // 'src/...' 按 app 根解析；'packages/...'/'apps/...' 按仓库根解析
        const resolved = [ROOT, REPO_ROOT].some((base) => fs.existsSync(path.join(base, m[0])));
        if (!resolved) {
          const line = src.slice(0, m.index).split('\n').length;
          violations.push(`${rel}:${line} → ${m[0]} (不存在)`);
        }
      }
    }
  }
  return { violations, checked };
}

/**
 * 活文档扫描（ADR-055）：`docs/` 下的 **ADR 与审计**属历史记录（按当时路径书写是对的），
 * 但 `DESIGN_GUIDE.md` / `docs/architecture/*` / `AGENTS.md` / 包 README/QUALITY 是**会被人
 * 按图索骥去读**的文档——里面的指针必须是活的。
 *
 * 教训（2026-12-01）：DESIGN_GUIDE 里 13 处指针停在 monorepo 迁移前（`src/content/...`、
 * `scripts/...`、`tests/...`），另有 1 处指向已并入 `webui-bridge.css` 的 `webui.css`；
 * 读者照做会找不到文件。这些 lint 层此前刻意跳过 `docs/`，于是长期无人发现。
 */
const LIVING_DOCS = [
  'AGENTS.md',
  'docs/DESIGN_GUIDE.md',
  'docs/local-stack-guide.md',
  'packages/web-ui/README.md',
  'packages/web-ui/QUALITY.md',
];
for (const name of fs.existsSync(path.join(REPO_ROOT, 'docs/architecture'))
  ? fs.readdirSync(path.join(REPO_ROOT, 'docs/architecture'))
  : []) {
  if (name.endsWith('.md')) LIVING_DOCS.push(`docs/architecture/${name}`);
}
/** 文档里的指针可能相对仓库根、app 根（`apps/extension`）、包根或文档自身目录。 */
const DOC_PATH_RE =
  /`((?:src|packages|apps|scripts|tests)\/[A-Za-z0-9_\-/]+\.(?:ts|vue|js|cjs|css|mjs|md|json|yml))`/g;
const EXT_ROOT = path.join(REPO_ROOT, 'apps/extension');
/** 纯函数：给定文档路径与原文，返回该文档里解析不到的指针。 */
function livingDocViolations(docRel, text) {
  const docDir = path.dirname(path.join(REPO_ROOT, docRel));
  // 包文档（packages/<pkg>/...）里的 `src/...` 是包内相对路径
  const pkgMatch = /^(packages\/[^/]+)\//.exec(docRel);
  const bases = [REPO_ROOT, EXT_ROOT, docDir];
  if (pkgMatch) bases.unshift(path.join(REPO_ROOT, pkgMatch[1]));
  const out = [];
  for (const m of text.matchAll(DOC_PATH_RE)) {
    const target = m[1];
    const ok = bases.some((base) => fs.existsSync(path.join(base, target)));
    if (!ok) out.push(`${docRel}: → ${target} (不存在)`);
  }
  return out;
}

function collectLivingDocs() {
  const violations = [];
  let checked = 0;
  for (const docRel of LIVING_DOCS) {
    const abs = path.join(REPO_ROOT, docRel);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    checked += [...text.matchAll(DOC_PATH_RE)].length;
    violations.push(...livingDocViolations(docRel, text));
  }
  return { violations, checked };
}

/**
 * 活文档里点名的命令类名（`` `.umm-xxx` ``）必须真的存在于样式/组件源码里（ADR-055 D4）。
 * 教训：`DESIGN_GUIDE` §9.4/§10 曾写 `.umm-search-badge`（从未存在，实际是 `.umm-status-chip`）
 * 与 `.umm-recommendation-*`（实际是 `.umm-rec-*`）——读者照抄选择器会命中零元素。
 */
const SOURCE_ROOTS = [
  path.join(EXT_ROOT, 'src'),
  path.join(REPO_ROOT, 'apps/web/src'),
  path.join(REPO_ROOT, 'packages/web-ui/src'),
];
let classHaystack = null;
function sourceHaystack() {
  if (classHaystack !== null) return classHaystack;
  const chunks = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|ts|vue|mjs)$/.test(entry.name)) chunks.push(fs.readFileSync(full, 'utf8'));
    }
  };
  for (const root of SOURCE_ROOTS) walk(root);
  classHaystack = chunks.join('\n');
  return classHaystack;
}

const DOC_CLASS_RE = /`\.(umm-[a-z0-9-]+)`/g;

/** 纯函数：文档里点名的 `.umm-*` 类名是否都能在源码里找到（`has` 供自检注入）。 */
function livingDocClassViolations(docRel, text, has = (name) => sourceHaystack().includes(name)) {
  const out = [];
  for (const m of text.matchAll(DOC_CLASS_RE)) {
    if (!has(m[1])) out.push(`${docRel}: → .${m[1]} (源码里不存在)`);
  }
  return out;
}

function collectLivingDocClasses() {
  const violations = [];
  let checked = 0;
  for (const docRel of LIVING_DOCS) {
    const abs = path.join(REPO_ROOT, docRel);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    checked += [...text.matchAll(DOC_CLASS_RE)].length;
    violations.push(...livingDocClassViolations(docRel, text));
  }
  return { violations, checked };
}

/**
 * 活文档**代码块内**的仓库相对路径也要能解析（ADR-066）。
 * 为什么单独一条：ADR-055 的指针守卫只认反引号里的路径，`DESIGN_GUIDE.md` §1 的架构图/文件树
 * 全在 fenced 代码块里——2026-12-01 实测 §1 因此腐化了 4 处（`src/shared/styles/`、
 * `src/content/douban/styles/`、`// src/utils/cn.ts`、`// src/stores/theme.ts`）而守卫全绿。
 *
 * 按时间线记录的日志类文档不在此列（它们描述的是当时存在的路径）。
 */
const FENCED_PATH_EXEMPT = new Set(['docs/architecture/extension-ui-webui-migration.md']);
const FENCED_PATH_RE =
  /(?:^|[\s`(（|])((?:src|apps|packages|scripts|tests)\/[A-Za-z0-9_\-/]+\.(?:ts|vue|js|cjs|css|mjs|json|yml|md))/g;

/** 活文档里一个仓库相对路径是否可解析（与 livingDocViolations 同一套多基址规则）。 */
function livingDocPathExists(docRel, target) {
  const docDir = path.dirname(path.join(REPO_ROOT, docRel));
  const pkgMatch = /^(packages\/[^/]+)\//.exec(docRel);
  const bases = [REPO_ROOT, EXT_ROOT, docDir];
  if (pkgMatch) bases.unshift(path.join(REPO_ROOT, pkgMatch[1]));
  return bases.some((base) => fs.existsSync(path.join(base, target)));
}

/** 纯函数：fenced 代码块里的仓库相对路径是否都存在（`exists` 供自检注入）。 */
function fencedPathViolations(docRel, text, exists = (p) => livingDocPathExists(docRel, p)) {
  const out = [];
  if (FENCED_PATH_EXEMPT.has(docRel)) return out;
  const lines = text.split(/\r?\n/);
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) continue;
    for (const m of lines[i].matchAll(FENCED_PATH_RE)) {
      if (!exists(m[1])) out.push(`${docRel}:${i + 1} (code block) → ${m[1]}`);
    }
  }
  return out;
}

function collectFencedDocPaths() {
  const violations = [];
  let checked = 0;
  for (const docRel of LIVING_DOCS) {
    const abs = path.join(REPO_ROOT, docRel);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    if (!FENCED_PATH_EXEMPT.has(docRel)) {
      let inFence = false;
      for (const line of text.split(/\r?\n/)) {
        if (/^\s*```/.test(line)) inFence = !inFence;
        else if (inFence) checked += [...line.matchAll(FENCED_PATH_RE)].length;
      }
    }
    violations.push(...fencedPathViolations(docRel, text));
  }
  return { violations, checked };
}

/**
 * 活文档里点名的 `UiXxx` 组件（反引号包裹）必须真的从 `packages/web-ui/src/index.ts` 导出（ADR-066）。
 * 教训：文档会写「新增 `UiDrawer` 即可」这类指导，组件改名/删除后文档就成了假承诺；
 * 与 ADR-056 的 `.umm-*` 类名检查同一思路，只是换成组件名。
 */
function exportedUiNames() {
  const indexAbs = path.join(REPO_ROOT, 'packages/web-ui/src/index.ts');
  if (!fs.existsSync(indexAbs)) return new Set();
  const source = fs.readFileSync(indexAbs, 'utf8');
  const names = new Set();
  for (const m of source.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop();
      if (/^Ui[A-Z]/.test(name)) names.add(name);
    }
  }
  return names;
}

const DOC_UI_NAME_RE = /`(Ui[A-Z][A-Za-z]*)`/g;

/** 纯函数：文档里反引号点名的 Ui* 组件是否都真的导出（`has` 供自检注入）。 */
function livingDocUiNameViolations(docRel, text, has = (n) => exportedUiNames().has(n)) {
  const out = [];
  for (const m of text.matchAll(DOC_UI_NAME_RE)) {
    if (!has(m[1])) out.push(`${docRel}: → ${m[1]} (web-ui 未导出)`);
  }
  return out;
}

function collectLivingDocUiNames() {
  const violations = [];
  let checked = 0;
  for (const docRel of LIVING_DOCS) {
    const abs = path.join(REPO_ROOT, docRel);
    if (!fs.existsSync(abs)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    checked += [...text.matchAll(DOC_UI_NAME_RE)].length;
    violations.push(...livingDocUiNameViolations(docRel, text));
  }
  return { violations, checked };
}

function selfTest() {
  const good = 'src/libraries/utils/dataset-version.ts';
  const bad = 'src/does/not/exist-yet.ts';
  const detect = (text) => {
    let n = 0;
    for (const m of text.matchAll(PATH_RE)) {
      const resolved = [ROOT, REPO_ROOT].some((base) => fs.existsSync(path.join(base, m[0])));
      if (!resolved) n++;
    }
    return n;
  };
  const cases = [
    ['正例：真实路径零误报', detect(`// see ${good}`), 0],
    ['反例：死指针被抓到', detect(`// 唯一事实源 = ${bad}`), 1],
    ['反例：通配 glob 不误判', detect('// src/**/index.ts'), 0],
    ['反例：豁免脚本不参与扫描', [...EXEMPT_FILES].length >= 2, true],
    ['正例：packages 指针零误报', detect('// see packages/domain/src/record/status.ts'), 0],
    ['反例：packages 死指针被抓到', detect('// see packages/domain/src/record/nope.ts'), 1],
    [
      '正例：活文档 app 相对指针零误报',
      livingDocViolations('docs/DESIGN_GUIDE.md', '见 `src/libraries/styles/style.css`').length,
      0,
    ],
    [
      '反例：活文档死指针被抓到',
      // 就是 2026-12-01 修掉的那类历史指针（monorepo 迁移前的 `src/content/...`）
      livingDocViolations('docs/DESIGN_GUIDE.md', '见 `src/content/douban/css-composer.ts`').length,
      1,
    ],
    [
      '正例：包文档的包内相对指针零误报',
      livingDocViolations('packages/web-ui/README.md', '见 `src/index.ts`').length,
      0,
    ],
    [
      '反例：活文档 packages 死指针被抓到',
      livingDocViolations('AGENTS.md', '见 `packages/web-ui/src/nope.css`').length,
      1,
    ],
    [
      '正例：活文档点名的真实类名零误报',
      livingDocClassViolations('docs/DESIGN_GUIDE.md', '见 `.umm-status-chip`', () => true).length,
      0,
    ],
    [
      '正例：代码块内可解析路径零误报',
      fencedPathViolations('docs/DESIGN_GUIDE.md', '```\napps/web/src/App.vue\n```', () => true)
        .length,
      0,
    ],
    [
      '反例：代码块内的死路径被抓到',
      fencedPathViolations(
        'docs/DESIGN_GUIDE.md',
        '```\nsrc/shared/styles/style.css\n```',
        () => false,
      ).length,
      1,
    ],
    [
      '正例：活文档点名的真实组件零误报',
      livingDocUiNameViolations('docs/DESIGN_GUIDE.md', '见 `UiDrawer`', () => true).length,
      0,
    ],
    [
      '反例：活文档点名不存在的组件被抓到',
      livingDocUiNameViolations('AGENTS.md', '见 `UiNopeCard`', () => false).length,
      1,
    ],
    [
      '反例：活文档点名不存在的类名被抓到',
      livingDocClassViolations('docs/DESIGN_GUIDE.md', '见 `.umm-search-badge`', () => false)
        .length,
      1,
    ],
  ];
  let failed = 0;
  for (const [name, got, want] of cases) {
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  }
  console.log(failed === 0 ? 'self-test OK' : `self-test ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv.includes('--self-test')) selfTest();

const { violations, checked } = collect();
const living = collectLivingDocs();
const livingClasses = collectLivingDocClasses();
const livingUiNames = collectLivingDocUiNames();
const livingFenced = collectFencedDocPaths();
const allViolations = [
  ...violations,
  ...living.violations,
  ...livingClasses.violations,
  ...livingUiNames.violations,
  ...livingFenced.violations,
];
if (allViolations.length === 0) {
  console.log(
    `doc-path check OK (${checked} 处源码指针 + ${living.checked} 处活文档指针 + ` +
      `${livingFenced.checked} 处代码块路径全部可解析；` +
      `活文档点名的 ${livingClasses.checked} 个 \`.umm-*\` 类名、` +
      `${livingUiNames.checked} 个 \`Ui*\` 组件全部存在)`,
  );
  process.exit(0);
}
console.error(
  `doc-path check FAILED — ${allViolations.length} 处不可解析` +
    `（源码指针 ${violations.length}/${checked}，活文档指针 ${living.violations.length}/${living.checked}，` +
    `活文档类名 ${livingClasses.violations.length}/${livingClasses.checked}）：`,
);
for (const v of allViolations) console.error('  ' + v);
process.exit(1);
