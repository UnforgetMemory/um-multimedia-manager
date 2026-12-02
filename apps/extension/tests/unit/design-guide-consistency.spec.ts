/**
 * Living-doc consistency guards (ADR-102): `doc:check` validates paths, not the
 * truth of the guidance. These assertions prevent retired CSS loading paths,
 * stale palette facts and contradictory component rules from returning.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const guide = readFileSync(
  fileURLToPath(new URL('../../../../docs/DESIGN_GUIDE.md', import.meta.url)),
  'utf8',
);
const readme = readFileSync(
  fileURLToPath(new URL('../../../../packages/web-ui/README.md', import.meta.url)),
  'utf8',
);

const retired = [
  'wish=amber',
  '内置 84 组',
  "css-map 'static-tokens'",
  '@/content/douban/styles/',
  'Each CSS file is imported as `?raw` string',
  '#25-hardcoded-color-tokens-layer-3',
  '的 80 对断言',
  '`--usl-ink-on-fill`',
  'Is the `umm:` prefix used for all Tailwind classes?',
  'customized via `cva` variants',
];

test('DESIGN_GUIDE 不含已退役的路径、色值事实与旧组件规则', () => {
  for (const term of retired) {
    expect(guide, `退役文案不得回流：${term}`).not.toContain(term);
  }
});

test('DESIGN_GUIDE 指向当前 CSS 资产管线与语义令牌', () => {
  expect(guide).toContain('CSS_CHUNK_NAMES');
  expect(guide).toContain('PAGE_CSS_PRESETS');
  expect(guide).toContain('composeStylesForPageLazy');
  expect(guide).toContain('wish=violet');
  expect(guide).toContain('--umm-ink-on-fill');
});

test('目录树不重复，README 不把排版例外写成全局许可', () => {
  expect(guide.match(/shared\/ui/g), '旧 shared/ui 重复目录必须移除').toBeNull();
  expect(readme).toContain('角色类上不再叠加固定 `leading-*`');
  expect(readme).toContain('**禁止（页面与业务组件）**');
});
