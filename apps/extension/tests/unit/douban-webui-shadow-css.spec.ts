import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

/**
 * 浮层 web-ui CSS 入口的**覆盖守卫**：
 * `webui-shadow.css` 用 `@source` 文件白名单控制体积——overlay 里每新增一个
 * `@umm/web-ui/<子路径>` 导入，都必须同步补一行 @source，否则该原语的 utilities
 * 不会进入 shadow 样式（页面静默无样式）。这里从源码推导导入清单并与 CSS 比对。
 */

const REPO_ROOT = path.resolve(process.cwd(), '..', '..');
const OVERLAY_ROOT = path.join(process.cwd(), 'src', 'scenario', 'douban');
const CSS_PATH = path.join(process.cwd(), 'src', 'libraries', 'styles', 'webui-shadow.css');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) out.push(...walk(abs));
    else if (/\.(vue|ts)$/.test(name)) out.push(abs);
  }
  return out;
}

/** overlay 源码里导入的 @umm/web-ui 子路径（去重、去类型导入）。 */
function importedSubpaths(): string[] {
  const found = new Set<string>();
  for (const file of walk(OVERLAY_ROOT)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const match of src.matchAll(/from\s+'@umm\/web-ui\/([a-z0-9-]+)'/g)) {
      found.add(match[1]!);
    }
  }
  return [...found].sort();
}

test.describe('@umm/web-ui overlay CSS 覆盖守卫', () => {
  test('overlay 导入的每个 web-ui 子路径都有对应 @source 白名单条目', () => {
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    const pkg = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'packages', 'web-ui', 'package.json'), 'utf8'),
    ) as { exports: Record<string, string> };
    const subpaths = importedSubpaths();
    expect(subpaths.length, 'overlay 至少应有一个 web-ui 消费点').toBeGreaterThan(0);
    for (const subpath of subpaths) {
      const exportPath = pkg.exports[`./${subpath}`];
      expect(exportPath, `package.json 缺少 ./${subpath} 子路径导出`).toBeTruthy();
      const relative = exportPath!.replace(/^\.\//, '');
      expect(
        css.includes(`packages/web-ui/${relative}`),
        `webui-shadow.css 缺少 @source packages/web-ui/${relative}（原语会无样式）`,
      ).toBe(true);
    }
  });

  test('入口不引 preflight、不扫描整包（体积护栏）', () => {
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    expect(css).not.toContain("@import 'tailwindcss';");
    expect(css).not.toContain("@import 'tailwindcss'\n");
    expect(css).toContain("@import 'tailwindcss/theme.css'");
    expect(css).toContain("@import 'tailwindcss/utilities.css'");
    expect(css).toContain("@import '@umm/web-ui/theme.css'");
    // 体积护栏：不允许直接整包 @source
    expect(css).not.toContain("'../../../../../packages/web-ui/src';");
  });
});
