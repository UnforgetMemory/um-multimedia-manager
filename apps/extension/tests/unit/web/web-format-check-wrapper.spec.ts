import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * `format:check` 的可读封装（`apps/extension/scripts/format-check.mjs`）。
 *
 * 背景（X131）：仓库曾**没有 `.gitattributes`**，Windows 开发机的 `core.autocrlf=true`
 * 把签出的文本文件全部转成 CRLF，而 oxfmt 配置 `endOfLine: "lf"` ⇒ `format:check` 在本地
 * 对 **871 个从未改动的文件**报错（只在 Linux CI 通过）。
 *
 * 这属于**门禁疲劳**的成因：本地永远红 → 开发者学会无视 → 真实违规混在假红里溜走。
 * 修法两条：
 *  1. 仓库补 `.gitattributes`（`* text=auto eol=lf`），让 CRLF 无法被提交；
 *  2. `format:check` 区分「仅行尾差异」与「真实违规」，前者判通过（附说明），后者照常失败。
 *
 * 本 spec 钉住第 2 条的两个方向——**既要能放行 EOL 噪声，也必须仍然咬住真实违规**。
 *
 * 注意：**创建临时违规文件与「应当通过」的断言必须在同一个 test 内**。本仓库
 * `fullyParallel` 会让同一文件的用例并发跑，拆成两个 test 时前者的临时文件会被后者看见，
 * 造成自伤式假红（本轮踩到过一次）。
 */
const REPO_ROOT = path.resolve(process.cwd(), '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'apps', 'extension', 'scripts', 'format-check.mjs');
const BITE_FILE = path.join(REPO_ROOT, 'apps', 'extension', 'scripts', 'tmp-format-bite.ts');

function runFormatCheck(extraArgs: string[] = []): { status: number | null; out: string } {
  const result = spawnSync(process.execPath, [SCRIPT, ...extraArgs], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 180_000,
  });
  return { status: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** 从 package.json 取 `format` 的目标清单（唯一事实源）。 */
function formatTargets(): string[] {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const format = pkg.scripts.format ?? '';
  const stripped = format.replace(
    /^oxfmt --ignore-path \.gitignore --ignore-path \.oxfmtignore\s+/,
    '',
  );
  return stripped.split(/\s+/).filter(Boolean);
}

test.describe('.gitattributes 行尾归一', () => {
  test('存在且把文本文件定为 LF（否则 CRLF 工作区会让 CRLF 进入版本库）', () => {
    const gitattributes = path.join(REPO_ROOT, '.gitattributes');
    expect(fs.existsSync(gitattributes), '.gitattributes 必须存在').toBe(true);
    const text = fs.readFileSync(gitattributes, 'utf8');
    // 关键规则：文本统一 LF
    expect(text, '文本统一 LF').toMatch(/^\*\s+text=auto\s+eol=lf\s*$/m);
    // 二进制资产必须仍按二进制处理（不能被 text 规则改写）
    expect(text, '图片按二进制').toMatch(/^\*\.png\s+binary\s*$/m);
  });

  test('git 实际解析出的属性符合预期（不只写在文件里）', () => {
    const probe = spawnSync('git', ['check-attr', 'text', 'eol', '--', 'package.json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    // git 不可用（如精简容器）时跳过，不让该用例变成环境依赖
    if (probe.status !== 0) return;
    expect(probe.stdout, 'json 是文本').toContain('text: auto');
    expect(probe.stdout, '文本行尾为 LF').toContain('eol: lf');
  });
});

test.describe('format:check 与 format 的目标清单同源', () => {
  test('两个脚本检查/格式化的目录集必须完全一致（防漏检与「永远红」两种失真）', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const stripPrefix = (command: string, prefix: RegExp): string =>
      command.replace(prefix, '').trim();
    const formatList = stripPrefix(
      pkg.scripts.format ?? '',
      /^oxfmt --ignore-path \.gitignore --ignore-path \.oxfmtignore\s+/,
    );
    const checkTargets = stripPrefix(
      pkg.scripts['format:check'] ?? '',
      /^node apps\/extension\/scripts\/format-check\.mjs\s+/,
    );
    expect(formatList, 'format 必须带目标清单').not.toBe('');
    expect(
      checkTargets,
      'format:check 必须与 format 检查同一组目录——两份清单漂移会造成漏检或「格式化覆盖不到的地方永远红」',
    ).toBe(formatList);
  });
});

test.describe('format:check 封装', () => {
  test('无参数必须报错并指向 npm 脚本（脚本内不再保留第二份目标清单）', () => {
    const { status, out } = runFormatCheck();
    expect(status, '无参数应非零退出').not.toBe(0);
    expect(out, '给出可操作指引').toContain('未提供检查目标');
    expect(out, '指向 npm 脚本').toContain('npm run format:check');
  });

  test('既放行行尾噪声，也仍然咬住真实违规（单向 bite check 不可省）', () => {
    try {
      // 先确认基线通过（行尾差异不应阻塞）
      const clean = runFormatCheck(formatTargets());
      expect(clean.status, `基线应通过；实际输出：${clean.out.slice(-400)}`).toBe(0);
      expect(clean.out).toContain('格式检查通过');
      if (clean.out.includes('行尾差异')) {
        expect(clean.out, '说明为何不影响').toContain('不影响提交');
        expect(clean.out, '指向根因与修法').toMatch(/gitattributes|autocrlf/);
      }

      // 塞一个**必然**被 oxfmt 改写、且不是行尾问题的文件（LF、单行、缺空格与尾逗号）
      fs.writeFileSync(BITE_FILE, 'export const x = {a:1,b:2}\n', 'utf8');
      const dirty = runFormatCheck(formatTargets());
      expect(dirty.status, '真实违规必须非零退出').not.toBe(0);
      expect(dirty.out, '且点名该文件').toContain('tmp-format-bite.ts');
      expect(dirty.out, '明确指出需要格式化').toContain('需要格式化');
    } finally {
      fs.rmSync(BITE_FILE, { force: true });
    }

    // 清理后立刻复核：封装必须回到通过（防止「临时文件没删干净」被后续用例继承）
    const restored = runFormatCheck(formatTargets());
    expect(restored.status, `清理后应通过；实际输出：${restored.out.slice(-400)}`).toBe(0);
  });
});
