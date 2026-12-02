/**
 * Shared comment stripper for static import scanners (ADR-108).
 * A commented import must not count as a dependency, while `//` inside
 * strings/templates must survive so real imports after them are still parsed.
 */
import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODULE = path.resolve(HERE, '../../scripts/lib/strip-comments.cjs');
const require = createRequire(import.meta.url);
const { stripComments } = require(MODULE) as { stripComments: (code: string) => string };

test('注释被移除，字符串与模板内容保留', () => {
  const source = [
    "// import './commented';",
    "const url = 'https://example.com/a//b';",
    'const tpl = `/* not a comment */`;',
    "/* require('./also-commented'); */",
    "import { real } from './real';",
  ].join('\n');
  const clean = stripComments(source);
  expect(clean).not.toContain('./commented');
  expect(clean).not.toContain('./also-commented');
  expect(clean).toContain("'https://example.com/a//b'");
  expect(clean).toContain('`/* not a comment */`');
  expect(clean).toContain("from './real'");
});

test('转义引号不会提前结束字符串状态', () => {
  const source = "const s = 'it\\'s // not a comment';\nimport './real';";
  const clean = stripComments(source);
  expect(clean).toContain("it\\'s // not a comment");
  expect(clean).toContain("import './real'");
});

test('注释替换为空白，不会把相邻 token 粘在一起', () => {
  const clean = stripComments('const a = 1/*x*/+ 2;');
  expect(clean).toContain('1');
  expect(clean).toContain('+ 2');
  expect(clean).not.toContain('1+ 2');
});
