import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LEGAL_TREE,
  PARTIAL_VALIDATION_TREE,
  VIOLATING_TREE,
  runGuard,
  writeTree,
} from '../helpers/architecture-guard-fixtures';

/**
 * 架构分层守卫自身的双向验证（umpp W1 · ADR-026 D6）——**层规则 A–G**。
 *
 * 守卫类工具最常见的失效形态是「永不失败」——看起来在跑，实则规则没生效，
 * 于是给出虚假的安全感。本 spec 用**合成夹具**证明守卫三个方向都成立：
 *   ① 合法输入 → PASS（exit 0）
 *   ② 违规输入 → FAIL（exit 1），且能逐条命中预期规则
 *   ③ 负向对照 → 合法形态不误报（且显式断言守卫确实跑起来了）
 *
 * 夹具树与 runGuard 的单一事实来源在 `../helpers/architecture-guard-fixtures.ts`
 * （与实包 D2 夹具 spec 共用；2026-10-16 按「层规则 / 实包边界」拆分，
 * 单 spec 触达 600 行尺寸门禁）。
 *
 * 维护提示：`--json` 输出与应用层规则的回归不在本 spec（属 2026-09-25 umreview
 * 的必改项），已由守卫内部的语法覆盖夹具覆盖 —— 见 VIOLATING_TREE 中的
 * bad-require / bad-import-equals / bad-template 三条。
 */

test.describe('架构分层守卫 · 双向验证（层规则）', () => {
  test('合法夹具 → PASS（exit 0）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-legal-'));
    writeTree(dir, LEGAL_TREE);

    const { status, out } = runGuard(dir);
    expect(out).toContain('A. 层映射完备');
    expect(out).toContain('PASS');
    expect(status).toBe(0);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('违规夹具 → FAIL（exit 1）且逐条命中预期规则', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-bad-'));
    writeTree(dir, VIOLATING_TREE);

    const { status, out } = runGuard(dir);

    expect(status).toBe(1);
    expect(out).toContain('FAIL');

    // B 向上依赖
    expect(out).toContain('B. 向上依赖');
    expect(out).toContain('engine/database/bad-up.ts');

    // C libraries 纯度
    expect(out).toContain('C. libraries 纯度');
    expect(out).toContain('utils/bad-lib.ts');

    // D domain 纯度
    expect(out).toContain('D. domain 纯度');
    expect(out).toContain('domain/bad-domain.ts');

    // E1 内容脚本直连 IndexedDB
    expect(out).toContain('E. 内容脚本直连 IndexedDB');
    expect(out).toContain('scenario/bad-raw.ts');

    // E2 内容脚本绕过 database 门面
    expect(out).toContain('E. 内容脚本绕过 database 门面');
    expect(out).toContain('entrypoints/content/handlers/bad-facade.ts');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('导入语法覆盖：import= / 模板字面量动态导入 / require 均能被识别', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-syntax-'));
    writeTree(dir, VIOLATING_TREE);

    const { out } = runGuard(dir);

    // 这三条是 2026-09-25 umreview 抓到的假阴性（当时全部漏检）
    expect(out).toContain('engine/database/bad-import-equals.ts');
    expect(out).toContain('engine/database/bad-template.ts');
    expect(out).toContain('entrypoints/content/handlers/bad-facade-require.ts');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('负向对照：合法形态不误报，且守卫确实运行（防「守卫失效即通过」）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-negative-'));
    writeTree(dir, LEGAL_TREE);

    const { status, out } = runGuard(dir);

    // 先证明守卫真的跑起来了——否则下面的 not.toContain 在守卫整体失效
    // （如脚本被删）时也会通过，形成假安全。
    expect(status).toBe(0);
    expect(out).toContain('PASS');

    // 经门面 bare 导入是允许的；只有深路径才算绕过
    expect(out).not.toContain('绕过 database 门面');
    // 合法的 feature → libraries 也不会被判为 libraries 纯度违规
    expect(out).not.toContain('libraries 纯度');
    // G 规则确实跑过（合法树无 server 专属包引用，不得误报；断言取失败消息前缀，
    // 避免撞上 G 自身的「已检查…server 专属包引用」日志行）
    expect(out).toContain('G. 已检查');
    expect(out).not.toContain('G. 扩展引用 server 专属包');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('规则 F 粒度：同文件内单处调用点缺校验必须被发现（MUT-ONE 回归）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-rulef-'));
    writeTree(dir, PARTIAL_VALIDATION_TREE);

    const { status, out } = runGuard(dir);

    expect(status).toBe(1);
    expect(out).toContain('F. unpackageDataset 调用点(第 9 行)缺少版本校验');
    expect(out).toContain('provider/webdav/loader.ts');
    // 带校验的第一处调用点不得被误报
    expect(out).not.toContain('第 4 行');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('--json 输出为单一合法 JSON（进度行不得污染 stdout）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-json-'));
    writeTree(dir, LEGAL_TREE);

    const { status, out } = runGuard(dir, ['--json']);
    expect(status).toBe(0);

    const parsed = JSON.parse(out) as { failures: unknown[]; warnings: unknown[] };
    expect(parsed.failures).toEqual([]);
    expect(Array.isArray(parsed.warnings)).toBe(true);

    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('G. 扩展引用 Node 专属包（@umm/database / @umm/server / @umm/mcp）→ FAIL（约束 7）', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-arch-grule-'));
    writeTree(dir, {
      ...LEGAL_TREE,
      'provider/webdav/bad-server-only.ts':
        "import type { RecordRow } from '@umm/database/record-rows'\nexport type R = RecordRow\n",
      'provider/webdav/bad-bare.ts':
        "import { createApp } from '@umm/server/app'\nexport const app = createApp\n",
      'provider/webdav/bad-mcp.ts':
        "import { createUmmMcpServer } from '@umm/mcp/server'\nexport const mcp = createUmmMcpServer\n",
    });

    const { status, out } = runGuard(dir);
    expect(status).toBe(1);
    expect(out).toContain('G. 扩展引用 server 专属包');
    expect(out).toContain('provider/webdav/bad-server-only.ts');
    expect(out).toContain('provider/webdav/bad-bare.ts');
    expect(out).toContain('provider/webdav/bad-mcp.ts');

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
