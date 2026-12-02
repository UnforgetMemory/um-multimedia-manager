/**
 * Packaging governance guard (ADR-097): `package:*` may bump/build/zip, but must
 * never run git add/commit/tag. It must build after the version bump so the ZIP
 * cannot contain a stale dist from a previous version.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const source = readFileSync('scripts/package.js', 'utf8');

test('打包脚本绝不自动执行 git add/commit/tag', () => {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  expect(code, '自动提交/打 tag 违反人工确认协议').not.toMatch(/\bgit\s+(?:add|commit|tag)\b/);
  expect(source).not.toContain('createGitTag');
});

test('版本写入必须先于全新构建，构建必须先于 ZIP 打包', () => {
  const bumpAt = source.indexOf('packageJson.version = newVersion');
  const buildAt = source.indexOf("execSync('npm run build'");
  const zipAt = source.indexOf('await createZip(');
  expect(bumpAt, '必须写入新版本').toBeGreaterThan(-1);
  expect(buildAt, '必须显式构建').toBeGreaterThan(bumpAt);
  expect(zipAt, '必须打包新构建的产物').toBeGreaterThan(buildAt);
});

test('产物检查用 fs API，不依赖 shell 的 ls', () => {
  expect(source).toContain('readdirSync(distDir)');
  expect(source).not.toContain("execCommand('ls dist'");
});
