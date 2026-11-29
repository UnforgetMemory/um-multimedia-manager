import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

/**
 * 大屏密度阶梯契约（theme.css「大屏密度阶梯」）。
 *
 * 720p → 2160p 的排版适配只允许**固定档位覆盖**：每档整体 +1 步，
 * 字号禁止 clamp()/vw 流体计算（ADR-034 D3）。本 spec 钉死三档的精确值，
 * 任何漂移（漏档、跳档、改成流体）都会在这里变红。
 */

const THEME_PATH = path.resolve(
  process.cwd(),
  '..',
  '..',
  'packages',
  'web-ui',
  'src',
  'theme.css',
);
const CSS = fs.readFileSync(THEME_PATH, 'utf8');

interface Step {
  min: number;
  sizes: Record<string, number>;
  controls: Record<string, number>;
}

const STEPS: Step[] = [
  {
    min: 1920,
    sizes: {
      display: 28,
      'title-lg': 24,
      title: 18,
      subtitle: 16,
      body: 16,
      'body-sm': 14,
      small: 13,
      caption: 12,
      mono: 13,
    },
    controls: { sm: 32, md: 40 },
  },
  {
    min: 2560,
    sizes: {
      display: 32,
      'title-lg': 28,
      title: 20,
      subtitle: 18,
      body: 18,
      'body-sm': 16,
      small: 14,
      caption: 13,
      mono: 14,
    },
    controls: { sm: 34, md: 44 },
  },
  {
    min: 3200,
    sizes: {
      display: 36,
      'title-lg': 32,
      title: 24,
      subtitle: 20,
      body: 20,
      'body-sm': 18,
      small: 16,
      caption: 14,
      mono: 16,
    },
    controls: { sm: 36, md: 48 },
  },
];

/** 取媒体块正文：块内 :root 以两个空格缩进收尾，块自身以行首 } 收尾。 */
function mediaBlock(min: number): string {
  const start = CSS.indexOf(`@media (min-width: ${min}px) {`);
  expect(start, `缺少 ${min}px 大屏密度档`).toBeGreaterThanOrEqual(0);
  const rest = CSS.slice(start);
  const end = rest.indexOf('\n}');
  expect(end, `${min}px 档没有闭合`).toBeGreaterThan(0);
  return rest.slice(0, end);
}

function tokenValue(block: string, name: string): number {
  const match = block.match(new RegExp(`--${name}:\\s*(\\d+)px;`));
  expect(match, `缺少 --${name}`).not.toBeNull();
  return Number(match![1]);
}

test.describe('大屏密度阶梯（720p → 2160p）', () => {
  test('三档媒体查询按 1920 / 2560 / 3200 升序出现，且位于基础 :root 之后', () => {
    const baseAt = CSS.indexOf(':root {');
    const first = CSS.indexOf('@media (min-width: 1920px)');
    const second = CSS.indexOf('@media (min-width: 2560px)');
    const third = CSS.indexOf('@media (min-width: 3200px)');
    expect(baseAt).toBeGreaterThanOrEqual(0);
    expect(first, '缺少 1920 档').toBeGreaterThan(baseAt);
    expect(second, '缺少 2560 档').toBeGreaterThan(first);
    expect(third, '缺少 3200 档').toBeGreaterThan(second);
  });

  test('每档字号与控件高度精确命中（整体 +1 步，层级不塌陷）', () => {
    for (const step of STEPS) {
      const block = mediaBlock(step.min);
      for (const [role, px] of Object.entries(step.sizes)) {
        expect(
          tokenValue(block, `ui-font-size-${role}`),
          `${step.min}px --ui-font-size-${role}`,
        ).toBe(px);
      }
      for (const [size, px] of Object.entries(step.controls)) {
        expect(tokenValue(block, `ui-control-${size}`), `${step.min}px --ui-control-${size}`).toBe(
          px,
        );
      }
    }
  });

  test('每一档都保持 caption < small < body-sm < body < title < title-lg < display', () => {
    for (const step of STEPS) {
      const order = [
        'ui-font-size-caption',
        'ui-font-size-small',
        'ui-font-size-body-sm',
        'ui-font-size-body',
        'ui-font-size-title',
        'ui-font-size-title-lg',
        'ui-font-size-display',
      ].map((name) => tokenValue(mediaBlock(step.min), name));
      for (let i = 1; i < order.length; i += 1) {
        expect(order[i]!, `${step.min}px 第 ${i} 档字号必须严格递增`).toBeGreaterThan(
          order[i - 1]!,
        );
      }
    }
  });

  test('字号仍走固定 px：全文件 font-size 不得出现 clamp()/calc()/vw', () => {
    for (const match of CSS.matchAll(/font-size:\s*([^;]+);/g)) {
      const value = match[1]!.trim();
      expect(value, `theme.css 出现流体字号：${value}`).not.toMatch(
        /clamp\(|calc\(|\dvw|\dvh|rem\b/,
      );
    }
  });

  test('角色工具类消费令牌（覆盖变量即可全站生效）', () => {
    for (const [utility, token] of [
      ['display', 'display'],
      ['title-lg', 'title-lg'],
      ['title', 'title'],
      ['body', 'body'],
      ['body-sm', 'body-sm'],
      ['small', 'small'],
      ['caption', 'caption'],
    ]) {
      const block = CSS.slice(CSS.indexOf(`@utility text-ui-${utility} {`));
      expect(block.slice(0, 200)).toContain(`var(--ui-font-size-${token})`);
    }
  });
});
