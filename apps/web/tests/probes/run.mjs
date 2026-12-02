#!/usr/bin/env node
/**
 * @umm/web-ui 原语探针套件（仓库自有回归集）。
 *
 * 这些探针在真实浏览器里挂载原语、读 computed style / ARIA / 几何，逐条 `check()` 断言。
 * 与 `web:e2e`（业务路径）分工：e2e 守「应用不坏」，探针守「原语本身的态、形、对比度」。
 *
 * 两种运行方式：
 *   1. 已有 dev server（本地常用）：`UMM_WEB_URL=http://127.0.0.1:5173/ npm run web:probes`
 *   2. 自起服务（CI / 全新环境）：直接 `npm run web:probes`
 *      —— 探针需要 dev server（用 `/@fs/` 直接加载 `packages/web-ui/src` 的 .vue 源码），
 *      因此这里 spawn Vite dev + 本地 API（临时 SQLite），跑完干净退出。
 *
 * 截图写到 apps/web/test-results/probes/（gitignore）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** apps/web/tests/probes/ → 仓库根。 */
const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const externalUrl = process.env.UMM_WEB_URL;
/**
 * 并发度（默认 1 = 串行，保持既有行为）。
 *
 * 每个探针自带 Chromium 与页面上下文，彼此不共享状态；唯一共享的是 Vite dev 与本地 API。
 * 串行跑全量约 3.5–4 min，其中 ui-states 单探针就占 ~48s。`--jobs 3` 用来压 CI 墙钟时间，
 * 默认不开启——并发会抬高峰值负载，而探针里有若干时序断言（见各探针的写死超时）。
 * 用法：`npm run web:probes -- --jobs 3` 或 `UMM_PROBE_JOBS=3`。
 */
function readJobs() {
  const argv = process.argv.slice(2);
  const flagIndex = argv.findIndex((arg) => arg === '--jobs' || arg.startsWith('--jobs='));
  const raw =
    flagIndex >= 0
      ? (argv[flagIndex].split('=')[1] ?? argv[flagIndex + 1] ?? '')
      : (process.env.UMM_PROBE_JOBS ?? '1');
  const jobs = Number.parseInt(String(raw), 10);
  return Number.isFinite(jobs) && jobs > 0 ? Math.min(jobs, 6) : 1;
}
const JOBS = readJobs();
/** `--verbose`：连通过的探针也回放输出（默认只在失败时回放，保持汇总紧凑）。 */
const VERBOSE = process.argv.includes('--verbose');
const PORT = Number(process.env.UMM_PROBE_PORT ?? 5175);
let API_PORT = Number(process.env.UMM_PROBE_API_PORT ?? 8790);
const BASE_URL = externalUrl ?? `http://127.0.0.1:${PORT}/`;

/** 127.0.0.1 上端口是否可绑。 */
function portFree(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

/** 首选端口被占时顺延找空闲端口（本机曾被他项目占用 8790；CI 无冲突）。 */
async function pickFreePort(preferred) {
  for (let port = preferred; port < preferred + 20; port += 1) {
    if (await portFree(port)) return port;
  }
  throw new Error(
    `端口 ${preferred}..${preferred + 19} 全被占用：请用 UMM_PROBE_API_PORT 指定空闲端口`,
  );
}

const children = [];

/** 逐个 SIGTERM；Windows 上进程树要用 taskkill，否则 Vite 的 esbuild 子进程会留下。 */
function killChild(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

function cleanup() {
  for (const child of children) killChild(child);
}

process.on('exit', cleanup);
process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(143);
});

async function waitFor(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/**
 * 自起依赖：本地 API（探针里的应用外壳会请求 /api，避免 console 噪声与错误横幅）+ Vite dev。
 * DB 落临时目录并在退出时尽力清理。
 */
async function bootServers() {
  const dbPath = join(tmpdir(), `umm-probes-${Date.now()}.sqlite`);
  const serverEntry = join(REPO_ROOT, 'apps/server/src/main.ts');
  const tsx = join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs');
  if (!existsSync(serverEntry) || !existsSync(tsx)) {
    throw new Error('缺少 apps/server/src/main.ts 或 node_modules/tsx：无法自起 API');
  }

  // 端口被占（本机曾被他项目占 8790）：自动顺延到空闲端口；CI 无冲突。
  if (await waitFor(`http://127.0.0.1:${API_PORT}/health`, 1500)) {
    const fallback = await pickFreePort(API_PORT + 1);
    console.log(`提示：API 端口 ${API_PORT} 已被占用，自动顺延到 ${fallback}`);
    API_PORT = fallback;
  }

  const api = spawn(process.execPath, [tsx, serverEntry], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    env: {
      ...process.env,
      UMM_SERVER_PORT: String(API_PORT),
      UMM_SERVER_DB: dbPath,
    },
  });
  children.push(api);
  const apiReady = await waitFor(`http://127.0.0.1:${API_PORT}/health`, 40_000);
  if (!apiReady) throw new Error(`本地 API 未就绪（端口 ${API_PORT}）`);

  const viteEntry = join(REPO_ROOT, 'node_modules/vite/bin/vite.js');
  const web = spawn(
    process.execPath,
    [viteEntry, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: join(REPO_ROOT, 'apps/web'),
      stdio: 'ignore',
      env: { ...process.env, UMM_SERVER_ORIGIN: `http://127.0.0.1:${API_PORT}` },
    },
  );
  children.push(web);
  const webReady = await waitFor(BASE_URL, 60_000);
  if (!webReady) throw new Error(`Vite dev 未就绪（${BASE_URL}）`);
  console.log(`✔ 自起服务就绪：${BASE_URL}（API ${API_PORT}，DB ${dbPath}）`);
}

const probes = readdirSync(HERE)
  .filter((name) => name.startsWith('ui-') && name.endsWith('.mjs'))
  .sort();

if (probes.length === 0) {
  console.error('没有找到探针文件（ui-*.mjs）');
  process.exit(1);
}

if (!externalUrl) {
  try {
    console.log('未设置 UMM_WEB_URL：自起 Vite dev + 本地 API…');
    await bootServers();
  } catch (error) {
    console.error(`✖ 自起服务失败：${error.message}`);
    cleanup();
    process.exit(1);
  }
} else {
  try {
    const response = await fetch(BASE_URL);
    if (!response.ok) throw new Error(String(response.status));
  } catch {
    console.error(`✖ dev server 不可达：${BASE_URL}`);
    process.exit(1);
  }
}

/**
 * 探针是确定性的：真回归会两次都失败；偶发失败来自同机负载（Chrome 进程/磁盘 IO 抖动）。
 * 因此允许**一次自动重试**，并在汇总里显式标注「重试后通过」——不掩盖真实回归。
 */
/**
 * 异步跑一个探针进程。
 *
 * ADR-079：**始终捕获**输出（不再只在 JOBS>1 时），因为要解析每条探针的 `"passes": N` 用于
 * 「断言总数 ↔ 文档」对账。失败时回放、`--verbose` 时全回放；成功默认静默（汇总里已有逐条结论）。
 */
/** 从探针输出里取最后一行 `"passes": N`（各探针的 summary 形状一致）。 */
function parseAssertions(output) {
  const matches = [...String(output).matchAll(/"passes":\s*(\d+)/g)];
  return matches.length === 0 ? null : Number(matches.at(-1)[1]);
}

/** 逐条探针的断言数（对账用；只有通过的探针才有值）。 */
const assertionsPerProbe = new Map();

function spawnProbe(probe, capture) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HERE + probe], {
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env: { ...process.env, UMM_WEB_URL: BASE_URL },
    });
    let output = '';
    if (capture) {
      child.stdout?.on('data', (chunk) => (output += String(chunk)));
      child.stderr?.on('data', (chunk) => (output += String(chunk)));
    }
    child.on('close', (code) => resolve({ status: code ?? 1, output }));
  });
}

/** 跑单个探针（含一次自动重试），返回结果。 */
async function runProbe(probe) {
  const startedAt = Date.now();
  let attempts = 0;
  let status = 1;
  while (attempts < 2 && status !== 0) {
    attempts += 1;
    const { status: code, output } = await spawnProbe(probe, true);
    status = code;
    if (output && (VERBOSE || status !== 0)) process.stdout.write(output);
    if (status !== 0 && attempts === 1) {
      console.log(`↻ ${probe} 首次失败（可能是负载抖动），重试一次…`);
    }
    if (status === 0) assertionsPerProbe.set(probe, parseAssertions(output));
  }
  return { probe, status, attempts, ms: Date.now() - startedAt };
}

const results = [];
if (JOBS <= 1) {
  for (const probe of probes) {
    console.log(`\n━━━ ${probe} ━━━`);
    results.push(await runProbe(probe));
  }
} else {
  console.log(`并发度 ${JOBS}（探针共用同一 Vite dev + 本地 API）`);
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= probes.length) return;
      const probe = probes[index];
      console.log(`\n━━━ ${probe} ━━━`);
      results[index] = await runProbe(probe);
    }
  };
  await Promise.all(Array.from({ length: Math.min(JOBS, probes.length) }, worker));
}

const failed = results.filter((result) => result.status !== 0);
console.log('\n━━━ 汇总 ━━━');
for (const result of results) {
  const verdict = result.status === 0 ? (result.attempts > 1 ? 'PASS*' : 'PASS') : 'FAIL';
  console.log(`${verdict}  ${result.probe.padEnd(28)} ${String(result.ms).padStart(6)}ms`);
}
const retried = results.filter((result) => result.attempts > 1 && result.status === 0);
if (retried.length > 0) {
  console.log(`（其中 ${retried.map((result) => result.probe).join(', ')} 重试后通过）`);
}
const totalMs = results.reduce((sum, result) => sum + result.ms, 0);
const avgMs = Math.round(totalMs / results.length);
const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 3);
console.log(
  `\n总耗时 ${(totalMs / 1000).toFixed(1)}s（平均 ${avgMs}ms/探针；最慢：${slowest
    .map((result) => `${result.probe} ${(result.ms / 1000).toFixed(1)}s`)
    .join(' · ')}）`,
);
console.log(
  `预算：全量 ≈3–4 min（单探针 >20s 需说明理由，见 packages/web-ui/QUALITY.md）；并发度 ${JOBS}`,
);
/*
 * Per-probe assertion reconciliation (ADR-079/096). Totals alone are insufficient:
 * two probes can swap counts while the sum stays constant, and stale documentation
 * rows must not hide behind a matching total.
 */
const QUALITY_DOC = new URL('../../../../packages/web-ui/QUALITY.md', import.meta.url);
const documentedRows = () => {
  try {
    const doc = readFileSync(QUALITY_DOC, 'utf8');
    const rows = [...doc.matchAll(/^\|\s*`?(ui-[a-z0-9-]+)`?\s*\|\s*(\d+)\s*\|/gm)];
    return rows.map((row) => ({ probe: row[1], count: Number(row[2]) }));
  } catch {
    return [];
  }
};
const measured = [...assertionsPerProbe.values()].reduce((sum, n) => sum + (n ?? 0), 0);
const { reconcileAssertions } = await import('./helpers/reconcile-assertions.mjs');
/** QUALITY rows use the bare probe name; disk entries carry `.mjs`. */
const probeName = (file) => file.replace(/\.mjs$/, '');
const reconciliation = reconcileAssertions({
  documentedRows: documentedRows(),
  assertionsPerProbe: new Map(
    [...assertionsPerProbe].map(([file, count]) => [probeName(file), count]),
  ),
  probes: probes.map(probeName),
});
const assertionsMatch = reconciliation.ok;
if (reconciliation.documentedProbes === 0) {
  console.log('\n⚠ 断言对账跳过：未能从 packages/web-ui/QUALITY.md 解析探针表');
} else if (assertionsMatch) {
  console.log(
    `\n断言对账 ✓ ${reconciliation.measuredTotal} 条 == 文档 ${reconciliation.documentedTotal} 条（${reconciliation.documentedProbes} 条探针，逐探针一致）`,
  );
} else {
  const details = reconciliation.mismatches
    .map((m) => {
      if (m.kind === 'count-mismatch') return `${m.probe} 文档 ${m.documented}/实测 ${m.actual}`;
      if (m.kind === 'missing-measurement') return `${m.probe} 未取到断言数`;
      if (m.kind === 'doc-only') return `${m.probe} 仅在文档中登记`;
      return `${m.probe ?? '探针表'} ${m.kind}`;
    })
    .join('；');
  console.log(
    `\n✖ 断言对账失败：实测 ${reconciliation.measuredTotal} 条 / 文档 ${reconciliation.documentedTotal} 条` +
      `（文档探针 ${reconciliation.documentedProbes} 条 / 磁盘 ${probes.length} 条）` +
      `；${details}`,
  );
}

// 机器可读单行（CI/脚本可 grep 前缀解析；不改变退出码语义）
console.log(
  `PROBES_SUMMARY ${JSON.stringify({
    probes: results.length,
    jobs: JOBS,
    passed: results.length - failed.length,
    totalMs,
    avgMs,
    retried: retried.map((result) => result.probe),
    slowest: slowest.map(({ probe, ms }) => ({ probe, ms })),
    failed: failed.map((result) => result.probe),
    assertions: measured,
    assertionsDocumented: reconciliation.documentedTotal,
    assertionMismatches: reconciliation.mismatches,
  })}`,
);
console.log(`\n${results.length - failed.length}/${results.length} 个探针通过`);
process.exit(failed.length === 0 && assertionsMatch ? 0 : 1);
