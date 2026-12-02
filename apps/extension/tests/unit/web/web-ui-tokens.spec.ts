import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 令牌主题对称性守卫。
 *
 * `packages/web-ui/src/theme.css` 有两套令牌：`:root`（亮色 + 主题无关量）与
 * `:root[data-theme='dark']`（只写**需要翻转**的值）。两条不变式：
 *  1. dark 块里的每个 `--ui-*` 都必须在 light 块存在（防止拼错/孤儿令牌）；
 *  2. light 块里的每个 `--ui-*` 要么在 dark 有覆盖，要么在 THEME_INVARIANT 白名单里
 *     （防止新增颜色令牌只加亮色、深色漏配）。
 *
 * 白名单是**枚举**而非前缀匹配：新增主题无关令牌必须显式登记，登记项一旦在 dark 出现覆盖即报红。
 */
const THEME_CSS = fileURLToPath(
  new URL('../../../../../packages/web-ui/src/theme.css', import.meta.url),
);

/** 主题无关令牌（动画时长/曲线、控件尺寸、圆角）：两套主题共用一套值。 */
const THEME_INVARIANT = [
  'dur-fast',
  'dur-base',
  'dur-slow',
  'delay-enter',
  'ease-standard',
  'ease-emphasized',
  'ease-exit',
  'control-sm',
  'control-md',
  'radius-control',
  'radius-popover',
  'radius-panel',
  // 应用壳最大宽度（ADR-076）：与主题无关，只随密度阶梯变化
  'shell-max',
  // 品牌实心底色上的墨色：白墨对品牌色（浅色 4.87:1 / 深色同值），两套主题一致（ADR-078）
  'brand-solid-ink',
  'z-sticky',
  'z-overlay',
  'z-dialog',
  'z-toast',
  'z-popover',
  'z-skip',
  'shadow-press',
  'shadow-row-selected',
  'shadow-badge',
  'shadow-press-soft',
  // 材质（iOS Vibrancy）：值引用主题令牌，自带明暗翻转
  'material-chrome',
  'blur-chrome',
  // 排版刻度：双主题同一套固定 px 字号/行高（字体族与主题无关）
  'font-size-display',
  'font-size-title-lg',
  'font-size-title',
  'font-size-subtitle',
  'font-size-body',
  'font-size-body-sm',
  'font-size-small',
  'font-size-caption',
  'font-size-mono',
  'line-height-display',
  'line-height-title-lg',
  'line-height-title',
  'line-height-subtitle',
  'line-height-body',
  'line-height-body-sm',
  'line-height-small',
  'line-height-caption',
  'line-height-mono',
];

interface ThemeTokens {
  light: Set<string>;
  dark: Set<string>;
}

function parseTokens(source: string): ThemeTokens {
  const keys = (block: string): Set<string> =>
    new Set([...block.matchAll(/--ui-([a-z0-9-]+):/g)].map((match) => match[1] ?? ''));
  const darkStart = source.indexOf(":root[data-theme='dark'] {");
  expect(darkStart, 'theme.css 必须有 dark 令牌块').toBeGreaterThan(0);
  const lightBlock = source.slice(0, darkStart);
  const darkBlock = source.slice(darkStart, source.indexOf('\n}', darkStart));
  return { light: keys(lightBlock), dark: keys(darkBlock) };
}

test.describe('令牌主题对称性', () => {
  test('dark 块的每个令牌都在 light 有定义；light 的每个令牌要么有 dark 覆盖、要么在主题无关白名单', () => {
    const tokens = parseTokens(readFileSync(THEME_CSS, 'utf8'));
    expect(tokens.light.size, 'light 令牌数量').toBeGreaterThan(30);

    const onlyInLight = [...tokens.light].filter(
      (key) => !tokens.dark.has(key) && !THEME_INVARIANT.includes(key),
    );
    expect(
      onlyInLight,
      `这些令牌只有亮色值、深色漏配（若确实是主题无关，请登记到 THEME_INVARIANT）：${onlyInLight
        .map((key) => `--ui-${key}`)
        .join(', ')}`,
    ).toEqual([]);

    const onlyInDark = [...tokens.dark].filter((key) => !tokens.light.has(key));
    expect(
      onlyInDark,
      `dark 块里的孤儿令牌（light 没有定义）：${onlyInDark.map((key) => `--ui-${key}`).join(', ')}`,
    ).toEqual([]);
  });

  test('主题无关白名单没有失效项（令牌一旦有了 dark 覆盖就必须出列）', () => {
    const tokens = parseTokens(readFileSync(THEME_CSS, 'utf8'));
    const stale = THEME_INVARIANT.filter((key) => tokens.dark.has(key));
    expect(
      stale,
      `以下令牌已在 dark 块定义，应从 THEME_INVARIANT 删除：${stale
        .map((key) => `--ui-${key}`)
        .join(', ')}`,
    ).toEqual([]);
  });
});

/**
 * 死令牌守卫：定义出来却没人用的令牌 = 设计系统里的噪声（文档也解释不清它该何时用）。
 *
 * 用法判定按「真的被消费」算：
 *  - `var(--ui-x)` 出现在任意源码（含 theme.css 的 @theme 映射段）；
 *  - 但 @theme 映射行里的 var() 只有在**对应工具类真的出现**时才计数 —— 否则
 *    「映射存在但没人用工具类」的死链会被误当成在用（page-deep / st-*-soft 就是这样漏的）。
 */
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const WEB_UI_SRC = path.join(REPO_ROOT, 'packages', 'web-ui', 'src');
const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');
const THEME = path.join(WEB_UI_SRC, 'theme.css');

function walkFiles(dir: string, exts: RegExp): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (exts.test(entry.name)) out.push(abs);
    }
  };
  walk(dir);
  return out;
}

function readSources(): Array<{ file: string; source: string }> {
  const files = [
    ...walkFiles(WEB_UI_SRC, /\.(vue|ts|css)$/),
    ...walkFiles(WEB_SRC, /\.(vue|ts|css)$/),
    // ADR-076：扩展 SPA（Options/Popup）同样是设计系统的消费方——
    // `--ui-shell-max` 就是在 options/App.vue 里消费的；不纳入会误判为「死令牌」。
    ...walkFiles(
      path.join(REPO_ROOT, 'apps', 'extension', 'src', 'entrypoints'),
      /\.(vue|ts|css)$/,
    ),
    ...walkFiles(path.join(REPO_ROOT, 'apps', 'extension', 'src', 'libraries'), /\.(vue|ts|css)$/),
  ];
  return files.map((file) => ({ file, source: readFileSync(file, 'utf8') }));
}

/** @theme 映射行：`--<ns>-<util>: var(--ui-<token>)` */
const MAPPING_RE = /^\s*--(color|shadow)-([a-z0-9-]+):\s*var\(--ui-([a-z0-9-]+)\);/gm;

function consumedUiTokens(): Set<string> {
  const sources = readSources();
  const joined = sources.map((item) => item.source).join('\n');
  const themeSource = readFileSync(THEME, 'utf8');
  const used = new Set<string>();

  // 1) @theme 映射：仅当工具类真的出现时才算消费
  for (const match of themeSource.matchAll(MAPPING_RE)) {
    const [, namespace, utility, token] = match;
    const prefix =
      namespace === 'color'
        ? '(?:bg|text|border|from|via|to|fill|stroke|ring|outline|decoration)'
        : 'shadow';
    const utilityUsed = new RegExp(`${prefix}-${utility}(?![a-z0-9-])`).test(joined);
    if (utilityUsed) used.add(token ?? '');
  }

  // 2) 除映射行以外的所有 var(--ui-x) 引用
  for (const item of sources) {
    const source = item.file.endsWith('theme.css')
      ? item.source.replace(MAPPING_RE, '')
      : item.source;
    for (const match of source.matchAll(/var\(--ui-([a-z0-9-]+)/g)) {
      used.add(match[1] ?? '');
    }
  }
  return used;
}

test.describe('死令牌', () => {
  test('theme.css 里没有无人消费的 --ui-* 令牌', () => {
    const themeSource = readFileSync(THEME, 'utf8');
    const declared = [
      ...new Set([...themeSource.matchAll(/--ui-([a-z0-9-]+):/g)].map((m) => m[1] ?? '')),
    ];
    const used = consumedUiTokens();
    const dead = declared.filter((token) => !used.has(token));
    expect(
      dead,
      `以下 --ui-* 定义了但无人消费：${dead.map((d) => '--ui-' + d).join(', ')}`,
    ).toEqual([]);
  });

  test('应用层 --mv-* 别名都有引用', () => {
    const moviesCss = readFileSync(path.join(WEB_SRC, 'movies', 'movies.css'), 'utf8');
    const declared = [
      ...new Set([...moviesCss.matchAll(/--(mv-[a-z0-9-]+):/g)].map((m) => m[1] ?? '')),
    ];
    const sources = readSources()
      .map((item) => item.source)
      .join('\n');
    const dead = declared.filter((token) => !new RegExp(`var\\(--${token}(?:[,)])`).test(sources));
    expect(
      dead,
      `以下 --mv-* 别名定义了但无人引用：${dead.map((d) => '--' + d).join(', ')}`,
    ).toEqual([]);
  });
});

test.describe('叠层刻度', () => {
  test('跨组件叠层只走 --ui-z-* 令牌（组件内部 1–9 局部叠层允许）', () => {
    const files = [
      ...walkFiles(WEB_UI_SRC, /\.(vue|ts|css)$/),
      ...walkFiles(WEB_SRC, /\.(vue|ts|css)$/),
    ];
    const offenders: string[] = [];
    for (const file of files) {
      // 先剥注释：契约文档里会举例说明「裸写 z-50」这类反模式，不能被自己的例子误伤
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const lines = source.split(/\r?\n/);
      lines.forEach((line, index) => {
        const where = `${path.basename(file)}:${index + 1}`;
        // z-<digit> 工具类：10 及以上必须用令牌
        for (const match of line.matchAll(/\bz-(\d{2,})\b/g)) {
          offenders.push(`${where} → z-${match[1]}（改用 var(--ui-z-*)）`);
        }
        // z-[...] 任意值：只允许令牌或 1–9 的局部叠层
        for (const match of line.matchAll(/\bz-\[([^\]]+)\]/g)) {
          const value = (match[1] ?? '').trim();
          if (!value.includes('var(--ui-z-') && !/^[1-9]$/.test(value)) {
            offenders.push(`${where} → z-[${value}]（改用 var(--ui-z-*)）`);
          }
        }
        // CSS 的 z-index 字面量：1–9 视为组件内部局部叠层
        for (const match of line.matchAll(/z-index:\s*(\d+)/g)) {
          const value = Number(match[1]);
          if (value > 9) offenders.push(`${where} → z-index: ${value}（改用 var(--ui-z-*)）`);
        }
      });
    }
    expect(offenders, `以下跨组件叠层没走令牌：\n${offenders.join('\n')}`).toEqual([]);
  });
});
