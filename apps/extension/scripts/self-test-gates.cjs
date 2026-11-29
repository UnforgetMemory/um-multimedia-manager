#!/usr/bin/env node
/**
 * `npm run gates:self-test` — 聚合运行各门禁的 `--self-test`（bite + 误报双向证）。
 *
 * 为什么聚合：十门禁（cjk/console/scope/design-tokens/doc/size/i18n/naming/any/isolation）
 * 的 self-test 曾未接任何流水线——自证可长腐且无人知（orphan:self-test 有独立在册
 * 链，此处不重复）。门禁的行为变更（如 THEME_VARS 解析那类）先用本聚合证其判别力。
 */
'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');

// orphan 有独立在册链（npm run orphan:self-test，CI/battery 各一处），刻意不重复。
// 扩展名混合（.cjs/.js）：按文件名列出，spawn 时原样使用。
const GATES = [
  'check-cjk.cjs',
  'check-console.cjs',
  'check-content-style-scope.cjs',
  'check-design-tokens.cjs',
  'check-doc-paths.cjs',
  'check-file-size.cjs',
  'check-i18n.js',
  'check-naming.cjs',
  'check-no-any.cjs',
  'check-test-globals.cjs',
];

let failed = 0;
for (const gate of GATES) {
  const label = gate.replace(/^check-/, '').replace(/\.(cjs|js)$/, '');
  const res = spawnSync(process.execPath, [path.join(__dirname, gate), '--self-test'], {
    encoding: 'utf8',
  });
  if (res.status === 0) {
    console.log(`  ok  ${label} self-test`);
    continue;
  }
  failed++;
  console.error(`  ✗   ${label} self-test FAILED (exit ${String(res.status)})`);
  if (res.stdout) console.error(res.stdout.trimEnd());
  if (res.stderr) console.error(res.stderr.trimEnd());
}

if (failed > 0) {
  console.error(`\n✗ gates:self-test FAILED (${String(failed)}/${String(GATES.length)})`);
  process.exit(1);
}
console.log(`\n✓ gates:self-test passed (${String(GATES.length)} self-tests)`);
