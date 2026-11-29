#!/usr/bin/env node
/**
 * `npm run format:check` 的可读封装。
 *
 * 背景（X131）：仓库曾**没有 `.gitattributes`**，Windows 开发机的 `core.autocrlf=true`
 * 把签出的文本文件全部转成 CRLF，而 oxfmt 配置 `endOfLine: "lf"` —— 于是
 * `format:check` 在本地对 **871 个从未改动的文件**报错，只在 Linux CI 通过。
 *
 * 后果不是「多跑一次格式化」，而是**门禁疲劳**：本地永远红的门禁会被当成噪声忽略，
 * 真正的格式违规（以及新引入的 CRLF）就混在假红里溜过去。实测被标记的文件里包含
 * 完全没触碰过的 `packages/domain/src/record/status.ts`，把它复制到临时目录转成 LF 后
 * **oxfmt 检查通过** —— 证明那一批红全部只是行尾差异。
 *
 * 本脚本做两件事：
 *  1. **区分**「仅行尾差异」与「真实格式违规」——判据严格：只有「转 LF 后通过」才算行尾问题；
 *  2. **仅行尾差异判为通过**（见 main() 里的理由），真实违规照常非零退出并逐个列出。
 *
 * 性能设计：判定必须是**批量**的。逐文件起一次 `node oxfmt --check` 在 871 个文件上要
 * 起 871 个子进程（每次数十毫秒），在 Playwright 并行环境里直接超时（本轮踩到：
 * 子进程被 120s 超时杀掉，`status` 变 null）。因此把全部 CRLF 候选**一次性**镜像到
 * 临时目录树、批量转 LF、再对整棵树跑**一次** check —— 全程只需 2 次子进程。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 本脚本位于 apps/extension/scripts/ ⇒ 上溯三级才是仓库根（apps/extension → apps → 根）。
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * 检查目标：**必须由 package.json 传入**，脚本内不再保留默认清单。
 *
 * §132 的教训：脚本里抄一份 `TARGETS` 与 package.json 的 `format` 清单并存，两份必然
 * 漂移，而漂移会双向失真——`format` 覆盖到而这里漏掉就是漏检，这里检查了而 `format`
 * 格式化不到就是「永远红」。上一轮用测试钉住两边相等，但更彻底的做法是**根本不存
 * 第二份**：无参数直接报错，把唯一事实源牢牢留在 package.json。
 */
const TARGETS = process.argv.slice(2);

const OXFMT = path.join(REPO_ROOT, 'node_modules', 'oxfmt', 'bin', 'oxfmt');

/**
 * 子进程环境：**强制无色**。
 *
 * Playwright 等环境会设置 `FORCE_COLOR`，此时 oxfmt 输出给文件名的是带 ANSI 转义序列
 * 的文本。后果很隐蔽：解析出的「路径」带不可见前缀 → 读文件失败 → 一律被判成真实违规，
 * 封装退化成原来的 871 条噪声。本轮就是这样被咬了一次。
 */
const CHILD_ENV = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CLICOLOR: '0' };

/** 去掉可能残留的 ANSI 转义（双保险）。 */
function stripAnsi(text) {
  return text.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '');
}

/** 跑一次 oxfmt --check（对给定目标），返回 { ok, files, output }。 */
function checkTargets(targets) {
  const args = ['--check', '--ignore-path', '.gitignore', '--ignore-path', '.oxfmtignore'];
  args.push(...targets);
  try {
    execFileSync(process.execPath, [OXFMT, ...args], {
      cwd: REPO_ROOT,
      stdio: 'pipe',
      encoding: 'utf8',
      env: CHILD_ENV,
    });
    return { ok: true, files: [], output: '' };
  } catch (error) {
    const output = stripAnsi(`${error.stdout ?? ''}${error.stderr ?? ''}`);
    return { ok: false, files: parseFlagged(output), output };
  }
}

/** 从 oxfmt 输出里抽被标记的文件路径（形如 `path/to/file.ts (12ms)`）。 */
function parseFlagged(output) {
  const files = new Set();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') continue;
    if (line.startsWith('Checking') || line.startsWith('Format issues')) continue;
    if (line.startsWith('Finished')) continue;
    // 去掉尾部耗时 `(12ms)`；路径里不含空格是 oxfmt 的输出约定
    const withoutTiming = line.replace(/\s+\(\d+(?:\.\d+)?m?s\)$/, '');
    if (withoutTiming === '' || withoutTiming.includes(' ')) continue;
    // 过滤掉调用栈/错误行
    if (withoutTiming.startsWith('node:') || withoutTiming.startsWith('at ')) continue;
    if (/^[{}^]/.test(withoutTiming)) continue;
    files.add(withoutTiming);
  }
  return [...files];
}

/**
 * 批量判定：把 `candidates`（含 CRLF 的文件）镜像到临时目录树并转成 LF，再对整棵树
 * 跑**一次** oxfmt --check。仍然失败的那些是真实违规，其余是纯行尾差异。
 *
 * @returns {{ eolOnly: string[], real: string[] }}
 */
function classifyByBatch(candidates) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-eol-'));
  const mirrored = [];
  try {
    // **必须**把 oxfmt 配置带进临时树：否则 oxfmt 用默认配置（双引号/2 空格等）去检查
    // 按仓库配置（单引号/100 列/尾逗号）排好的文件，会把它们全判成违规——本轮实测
    // 因此把 788 个纯行尾文件误报成真实违规。
    const configSource = path.join(REPO_ROOT, '.oxfmtrc.json');
    if (fs.existsSync(configSource)) {
      fs.copyFileSync(configSource, path.join(tmpRoot, '.oxfmtrc.json'));
    }
    for (const relativePath of candidates) {
      const absolute = path.join(REPO_ROOT, relativePath);
      let content;
      try {
        content = fs.readFileSync(absolute, 'utf8');
      } catch {
        continue; // 读不到就交给「真实违规」分支（保持保守）
      }
      if (!content.includes('\r\n')) continue;
      const target = path.join(tmpRoot, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content.replace(/\r\n/g, '\n'), 'utf8');
      mirrored.push(relativePath);
    }
    if (mirrored.length === 0) return { eolOnly: [], real: [] };

    // 对临时树跑一次（注意：不走 REPO_ROOT 的 ignore 规则——树里全是要检查的文件）
    let stillFailing = [];
    try {
      execFileSync(process.execPath, [OXFMT, '--check', tmpRoot], {
        cwd: tmpRoot,
        stdio: 'pipe',
        encoding: 'utf8',
        env: CHILD_ENV,
      });
    } catch (error) {
      const output = stripAnsi(`${error.stdout ?? ''}${error.stderr ?? ''}`);
      stillFailing = parseFlagged(output).map((file) => {
        // 输出是绝对路径：映射回仓库相对路径
        const absolute = path.isAbsolute(file) ? file : path.join(tmpRoot, file);
        return path.relative(tmpRoot, absolute).split(path.sep).join('/');
      });
    }

    const failing = new Set(stillFailing);
    const eolOnly = mirrored.filter((file) => !failing.has(file));
    const real = mirrored.filter((file) => failing.has(file));
    return { eolOnly, real };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function main() {
  if (TARGETS.length === 0) {
    console.error('❌ 未提供检查目标。请用 npm run format:check（目标清单由 package.json 提供）。');
    return 1;
  }
  if (!fs.existsSync(OXFMT)) {
    console.error(`❌ 找不到 oxfmt（${OXFMT}）。请先在仓库根执行 npm install。`);
    return 1;
  }
  const first = checkTargets(TARGETS);
  if (first.ok) {
    console.log('✅ 格式检查通过（oxfmt）');
    return 0;
  }

  const flagged = first.files;
  if (flagged.length === 0) {
    // 抽不出文件名：原样透传输出，保持门禁可诊断
    console.error(first.output ?? '');
    return 1;
  }

  // 不含 CRLF 的一律是真实违规（行尾差异只可能来自 CRLF）
  const noCrlf = [];
  const crlfCandidates = [];
  for (const file of flagged) {
    let content;
    try {
      content = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    } catch {
      noCrlf.push(file);
      continue;
    }
    if (content.includes('\r\n')) crlfCandidates.push(file);
    else noCrlf.push(file);
  }

  const { eolOnly, real: realFromBatch } = classifyByBatch(crlfCandidates);
  const real = [...noCrlf, ...realFromBatch];
  // 候选里读不到/未镜像的，保守归入真实违规
  const accounted = new Set([...real, ...eolOnly]);
  for (const file of crlfCandidates) if (!accounted.has(file)) real.push(file);

  if (real.length === 0) {
    // 语义决策：**仅行尾差异判为通过**。
    //
    // 理由：仓库已有 `.gitattributes`（`* text=auto eol=lf`），CRLF **无法被提交**——
    // `git add` 会把它归一成 LF，CI 侧签出的也永远是 LF。所以「工作区是 CRLF」这件事
    // 在提交后自动消失，永远不会让 CI 变红；继续判失败只会让本地门禁长期红色，
    // 开发者学会无视它 —— 那才是真正的风险（真实违规会混在假红里溜走）。
    //
    // 保持提醒（而不是静默通过）：让开发者知道本机工作区与仓库约定的差异。
    console.log(`\n✅ 格式检查通过（仅 ${eolOnly.length} 个文件存在行尾差异，不影响提交）\n`);
    console.log(
      '   说明：oxfmt 配置 endOfLine = "lf"，本机工作区为 CRLF（多为 git core.autocrlf=true',
    );
    console.log('   所致）。仓库的 .gitattributes（* text=auto eol=lf）会在提交时归一成 LF，CI 侧');
    console.log('   签出的也是 LF，因此这些差异不会进入版本库、也不会让 CI 变红。\n');
    console.log('   可选：让工作区也归一到 LF（内容不变，仅行尾）：npm run format\n');
    return 0;
  }

  console.error(`\n❌ 格式检查未通过：${real.length} 个文件需要格式化。\n`);
  for (const file of real) console.error(`   ${file}`);
  if (eolOnly.length > 0) {
    console.error(`\n   另有 ${eolOnly.length} 个文件只是行尾差异（CRLF），不计入上面的违规清单。`);
    console.error('   统一行尾：见 .gitattributes（* text=auto eol=lf）。');
  }
  console.error('\n   修复真实违规：npm run format\n');
  return 1;
}

process.exit(main());
