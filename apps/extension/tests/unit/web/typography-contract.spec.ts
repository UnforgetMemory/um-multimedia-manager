/**
 * 排版契约守卫：扩展 SPA 只能通过 `text-ui-*` 角色类使用固定字号刻度。
 *
 * 为什么需要：旧版 SPA 混用 clamp `--umm-font-*`（h2 在桌面可到 24px、caption 到 16px）、
 * Tailwind 原始 `text-xs/sm/base/lg`、任意 `text-[13px]` 与内联 `fontSize`，
 * 同一层级在不同页面大小不一；且 500 字重不在刻度（400/600/700）内。
 *
 * 刻度单一来源：packages/web-ui/src/theme.css 的 `--ui-font-size-*` / `text-ui-*` 角色类。
 *
 * 2026-12-01（ADR-054）：SPA 侧最后一批流式令牌（21 个 `--umm-font-*-{size,weight,line-height}`）与
 * 零引用的 `.umm-font-*` 工具类已从 `libraries/styles/style.css` 删除；那条链路的守卫在
 * `npm run ds:check` 的「SPA typography: no fluid font-size」（本 spec 只守模板/内联样式）。
 * 本守卫覆盖 SPA 入口与 SPA 直接渲染的共享壳组件；同时要求 <style> 里的字号走令牌。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const SRC = join(ROOT, 'src');

const SCOPE_DIRS = [join(SRC, 'entrypoints', 'options'), join(SRC, 'entrypoints', 'popup')];
const SCOPE_FILES = [
  join(SRC, 'libraries', 'ui', 'section-header', 'SectionHeader.vue'),
  join(SRC, 'libraries', 'ui', 'setting-row', 'SettingRow.vue'),
  join(SRC, 'feature', 'ConfirmDialog.vue'),
  join(SRC, 'feature', 'HeatmapCalendar.vue'),
  join(SRC, 'feature', 'PlatformDistribution.vue'),
  join(SRC, 'libraries', 'ui', 'stat-card', 'StatCard.vue'),
];

const ALLOWED_ROLES = new Set([
  'text-ui-display',
  'text-ui-title-lg',
  'text-ui-title',
  'text-ui-subtitle',
  'text-ui-body',
  'text-ui-body-sm',
  'text-ui-small',
  'text-ui-caption',
  'text-ui-mono',
]);

/** 禁止项：旧 clamp 语义类、原始字号工具类、任意 px、非法字重、内联 fontSize。 */
const FORBIDDEN: Array<{ id: string; re: RegExp }> = [
  {
    id: 'legacy-clamp-class',
    re: /\bumm:font-(?:display|h1|h2|h3|body|caption|subtitle|mono|label)\b/g,
  },
  { id: 'raw-tailwind-size', re: /(?<![-\w])(?:umm:)?text-(?:xs|sm|base|lg|xl|2xl|3xl)\b/g },
  { id: 'arbitrary-px-size', re: /(?<![-\w])(?:umm:)?text-\[[0-9.]+px\]/g },
  { id: 'illegal-weight', re: /(?<![-\w])(?:umm:)?font-(?:medium|light|thin|extrabold|black)\b/g },
  { id: 'inline-font-size', re: /\bfontSize\s*:/g },
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith('.vue')) out.push(full);
  }
  return out;
}

function files(): string[] {
  const all = [...SCOPE_DIRS.flatMap(walk), ...SCOPE_FILES.filter((p) => statSync(p).isFile())];
  return [...new Set(all)].sort();
}

test.describe('排版刻度契约（扩展 SPA）', () => {
  test('模板只允许 text-ui-* 角色类；旧 clamp/原始字号/500 字重/内联字号为零', () => {
    const violations: string[] = [];
    for (const file of files()) {
      const source = readFileSync(file, 'utf8');
      const template = source.slice(
        source.indexOf('<template'),
        source.lastIndexOf('</template>') + '</template>'.length,
      );
      for (const rule of FORBIDDEN) {
        for (const match of template.matchAll(rule.re)) {
          violations.push(`${relative(ROOT, file)}: ${rule.id} → ${match[0]}`);
        }
      }
      // 角色类拼写必须在白名单内
      for (const match of template.matchAll(/\btext-ui-([a-z0-9-]+)\b/g)) {
        const cls = `text-ui-${match[1]}`;
        if (!ALLOWED_ROLES.has(cls)) {
          violations.push(`${relative(ROOT, file)}: unknown-role → ${cls}`);
        }
      }
      // <style> 内字号必须走令牌（禁止字面量 px）
      const styleStart = source.indexOf('<style');
      if (styleStart >= 0) {
        const style = source.slice(styleStart);
        for (const match of style.matchAll(/font-size:\s*[0-9.]+(?:px|rem)/g)) {
          violations.push(`${relative(ROOT, file)}: style-font-size → ${match[0]}`);
        }
      }
    }
    expect(violations, `排版刻度违规：\n${violations.join('\n')}`).toEqual([]);
  });

  test('theme.css 的角色类覆盖完整刻度且字号/行高都走令牌', () => {
    const theme = readFileSync(
      join(ROOT, '..', '..', 'packages', 'web-ui', 'src', 'theme.css'),
      'utf8',
    );
    const declaration = theme.slice(theme.indexOf('排版刻度'));
    for (const role of ALLOWED_ROLES) {
      expect(declaration, `theme.css 缺角色类 ${role}`).toContain(`@utility ${role}`);
    }
    expect(declaration).toMatch(/--ui-font-size-caption:\s*11px;/);
    expect(declaration).toMatch(/--ui-font-size-small:\s*12px;/);
    expect(declaration).toMatch(/--ui-font-size-body-sm:\s*13px;/);
    expect(declaration).toMatch(/--ui-font-size-body:\s*14px;/);
    expect(declaration).toMatch(/--ui-font-size-title:\s*16px;/);
    expect(declaration).toMatch(/--ui-font-size-title-lg:\s*20px;/);
    expect(declaration).toMatch(/--ui-font-size-display:\s*24px;/);
    // 500 字重不得在样式中出现（刻度只有 400/600/700）
    expect(theme).not.toMatch(/font-weight:\s*500/);
  });
});
