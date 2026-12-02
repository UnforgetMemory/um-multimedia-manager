import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 模板静态一致性（两个「静默」bug 类的守卫）：
 *
 * 1. **组件漏 import**：R107 迁移 UiIcon 时 `Select.vue` 模板用了 `<UiIcon>` 却没导入 ——
 *    Vue 只打 warn、图标静默消失；类型检查/axe/几何断言全绿，25 轮没人发现。
 * 2. **死 CSS 类**：模板写了 `mv-spacer` 但样式表没有该规则（靠内联 style 撑着）——
 *    拼错或残留的类名同样静默无效。
 */
const REPO_ROOT = path.resolve(process.cwd(), '..', '..');
const WEB_UI_SRC = path.join(REPO_ROOT, 'packages', 'web-ui', 'src');
const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');
/** 扩展 SPA（options/popup/feature + 薄适配层）同样消费 @umm/web-ui，纳入模板守卫。 */
const EXT_SRC = path.join(REPO_ROOT, 'apps', 'extension', 'src');
const EXT_UI_DIRS = [
  path.join(EXT_SRC, 'entrypoints', 'options'),
  path.join(EXT_SRC, 'entrypoints', 'popup'),
  path.join(EXT_SRC, 'feature'),
  path.join(EXT_SRC, 'libraries', 'ui'),
];

/** 内建/框架组件：不需要 import。 */
const TEMPLATE_BUILTINS = new Set([
  'Teleport',
  'Transition',
  'TransitionGroup',
  'KeepAlive',
  'Suspense',
  'Component',
  'Fragment',
  'Slot',
]);

/** 应用自定义类前缀（Tailwind 工具类不在此列）。 */
const CUSTOM_CLASS_PREFIX =
  /^(mv-|records|filters|topbar|shell|layout|health|pager|table|stores|lang-picker|filter-|app-|skip-link|empty-)/;

function walkVue(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkVue(abs));
    else if (entry.name.endsWith('.vue')) out.push(abs);
  }
  return out;
}

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(abs));
    else if (entry.name.endsWith('.ts')) out.push(abs);
  }
  return out;
}

function templateOf(source: string): string {
  // `vapor` 等属性写在 template 开标签上（`<template vapor>`），必须容忍。
  return source.match(/<template[^>]*>([\s\S]*)<\/template>/)?.[1] ?? '';
}

function importedNames(source: string): Set<string> {
  const names = new Set<string>();
  for (const match of source.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,|from)/g)) {
    names.add(match[1] ?? '');
  }
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name) names.add(name);
    }
  }
  // `<script setup>` 的本地绑定同样可作为模板组件（如 defineAsyncComponent 的懒加载页签）。
  // 容忍类型注解（`const GalleryView: Component = ...`）——窄正则曾把带注解的绑定判成未导入（假红）。
  for (const match of source.matchAll(/^\s*(?:const|let)\s+([A-Z][\w$]*)\s*(?::[^=\n]+)?=/gm)) {
    names.add(match[1] ?? '');
  }
  return names;
}

/**
 * DOM/原生事件白名单：组件会把非声明事件透传到根元素（fallthrough），这些不算「死监听」。
 * 出现在别的事件（如 @bogus）说明父组件监听了一个子组件永远不会发出的名字 —— 静默无效。
 */
const NATIVE_LISTENERS = new Set([
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'mouseenter',
  'mouseleave',
  'mousemove',
  'mouseover',
  'mouseout',
  'focus',
  'blur',
  'focusin',
  'focusout',
  'keydown',
  'keyup',
  'keypress',
  'input',
  'change',
  'submit',
  'scroll',
  'wheel',
  'contextmenu',
  'pointerdown',
  'pointerup',
  'pointerenter',
  'pointerleave',
  'pointermove',
  'pointerover',
  'pointerout',
]);

function declaredEmitsOf(source: string): Set<string> {
  const emits = new Set<string>();
  for (const match of source.matchAll(/defineEmits<\s*\{([\s\S]*?)\}\s*>/g)) {
    for (const event of (match[1] ?? '').matchAll(/([A-Za-z_$][\w$]*)\s*\??\s*:/g)) {
      emits.add(event[1] ?? '');
    }
  }
  for (const match of source.matchAll(/defineEmits\(\s*\[([\s\S]*?)\]/g)) {
    for (const event of (match[1] ?? '').matchAll(/'([^']+)'|"([^"]+)"/g)) {
      emits.add(event[1] ?? event[2] ?? '');
    }
  }
  for (const match of source.matchAll(/defineModel(?:<[^>]*>)?\(\s*(?:'([^']+)'|"([^"]+)")?/g)) {
    emits.add('update:' + (match[1] ?? match[2] ?? 'modelValue'));
  }
  for (const match of source.matchAll(/emit\(\s*'([^']+)'/g)) emits.add(match[1] ?? '');
  return emits;
}

function componentBase(file: string): string {
  return path.basename(file, '.vue');
}

test.describe('模板静态一致性', () => {
  test('模板里用到的组件都真的导入了', () => {
    const problems: string[] = [];
    const files = [
      ...walkVue(WEB_UI_SRC),
      ...walkVue(WEB_SRC),
      ...EXT_UI_DIRS.flatMap((dir) => walkVue(dir)),
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      const template = templateOf(source);
      const used = new Set(
        [...template.matchAll(/<([A-Z][A-Za-z0-9]*)/g)].map((match) => match[1] ?? ''),
      );
      const imported = importedNames(source);
      const missing = [...used].filter((tag) => !imported.has(tag) && !TEMPLATE_BUILTINS.has(tag));
      if (missing.length > 0) {
        problems.push(`${path.relative(REPO_ROOT, file)} -> ${missing.join(', ')}`);
      }
    }
    expect(problems, `以下组件在模板里用了但没 import：\n${problems.join('\n')}`).toEqual([]);
  });

  /**
   * SFC 顶层结构守卫：import 若被写在 `<script setup>` 块**之外**（例如脚本化改动插到文件首行），
   * Vue 编译器把它当块外文本忽略 —— 组件变成未解析标签、样式只剩 UA 默认，而
   * `vue-tsc` 与构建都可能照常通过（实测：Card→UiCard 迁移时 5 个 SFC 就这样静默丢样子）。
   */
  test('SFC 首个块之前没有游离内容（块外 import 会被静默忽略）', () => {
    const problems: string[] = [];
    for (const file of [
      ...walkVue(WEB_UI_SRC),
      ...walkVue(WEB_SRC),
      ...EXT_UI_DIRS.flatMap((dir) => walkVue(dir)),
    ]) {
      const source = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      const firstBlock = source.search(/<(script|template|style)\b/);
      if (firstBlock < 0) continue;
      const head = source
        .slice(0, firstBlock)
        .replace(/<!--[\s\S]*?-->/g, '')
        .trim();
      if (head.length > 0) {
        problems.push(`${path.relative(REPO_ROOT, file)} -> ${head.slice(0, 60)}`);
      }
    }
    expect(problems, `以下 SFC 在首个块之前有游离内容：\n${problems.join('\n')}`).toEqual([]);
  });

  /**
   * ADR-035：SPA 已收敛为单一无前缀 Tailwind 入口 —— 模板/组件类字符串里不得再出现
   * `umm:` 前缀（`style.css` 的 prefix(umm) 构建已删除，写了也不会有样式）。
   * 存储键（`umm:appearance` 等）不是 Tailwind 前缀，白名单放行。
   */
  test('SPA 不再使用 umm: Tailwind 前缀（ADR-035）', () => {
    const ALLOWED_KEY = /^umm:(appearance|locale|settings|cache|theme|records|debug|ptId)/;
    const problems: string[] = [];
    for (const file of EXT_UI_DIRS.flatMap((dir) => walkVue(dir)).concat(
      EXT_UI_DIRS.flatMap((dir) => walkTs(dir)),
    )) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/umm:[a-z][a-z0-9-]*/g)) {
        if (ALLOWED_KEY.test(match[0])) continue;
        problems.push(`${path.relative(REPO_ROOT, file)} -> ${match[0]}`);
      }
    }
    expect(
      problems,
      `以下位置仍在使用已删除的 umm: 前缀：\n${problems.slice(0, 10).join('\n')}`,
    ).toEqual([]);
  });
  test('模板里的自定义 CSS 类都在样式表里有定义', () => {
    const css = [path.join(WEB_SRC, 'styles.css'), path.join(WEB_SRC, 'movies', 'movies.css')]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    const problems: string[] = [];
    for (const file of walkVue(WEB_SRC)) {
      const template = templateOf(readFileSync(file, 'utf8'));
      const tokens = new Set<string>();
      for (const match of template.matchAll(/(?:class="([^"]*)"|:class="([^"]*)")/g)) {
        const literalClass = match[1] ?? '';
        if (literalClass) {
          for (const token of literalClass.split(/\s+/)) {
            if (CUSTOM_CLASS_PREFIX.test(token)) tokens.add(token);
          }
        }
        // 绑定表达式里的字符串字面量（如 :class="[cond ? 'mv-a' : 'mv-b']"）
        for (const quoted of (match[2] ?? '').matchAll(/'([^']+)'|"([^"]+)"/g)) {
          for (const token of (quoted[1] ?? quoted[2] ?? '').split(/\s+/)) {
            if (CUSTOM_CLASS_PREFIX.test(token)) tokens.add(token);
          }
        }
      }
      for (const token of tokens) {
        const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const defined = new RegExp(`(^|[\\s,{>])\\.${escaped}(?![\\w-])`, 'm').test(css);
        if (!defined) problems.push(`${path.relative(REPO_ROOT, file)} -> .${token}`);
      }
    }
    expect(problems, `以下 CSS 类在模板里用了但样式表没有定义：\n${problems.join('\n')}`).toEqual(
      [],
    );
  });

  test('监听的事件都是子组件真的会发的（防 @keydown.enter 类静默无效）', () => {
    const files = [...walkVue(WEB_UI_SRC), ...walkVue(WEB_SRC)];
    const allBases = new Set(files.map(componentBase));
    // 组件别名解析：index.ts 的 "default as UiX" + app 内 import X from './.../Y.vue'
    const aliasToBase = new Map<string, string>();
    for (const line of readFileSync(path.join(WEB_UI_SRC, 'index.ts'), 'utf8').split(/\r?\n/)) {
      const match = line.match(/default as (Ui\w+)[^']*'\.\/([^/']+)\/(\w+)\.vue'/);
      if (match) aliasToBase.set(match[1] ?? '', match[3] ?? '');
    }
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(
        /import\s+([A-Z]\w*)\s+from\s+['"][^'"]*\/(\w+)\.vue['"]/g,
      )) {
        aliasToBase.set(match[1] ?? '', match[2] ?? '');
      }
    }
    const emitsByBase = new Map<string, Set<string>>();
    for (const file of files)
      emitsByBase.set(componentBase(file), declaredEmitsOf(readFileSync(file, 'utf8')));
    const problems: string[] = [];
    for (const file of files) {
      const template = templateOf(readFileSync(file, 'utf8'));
      for (const tag of template.matchAll(/<([A-Za-z][A-Za-z0-9]*)([\s\S]*?)\/?>/g)) {
        const name = tag[1] ?? '';
        const attrs = tag[2] ?? '';
        const target = aliasToBase.get(name) ?? (allBases.has(name) ? name : null);
        if (!target) continue;
        const declared = emitsByBase.get(target) ?? new Set<string>();
        for (const listener of attrs.matchAll(/@([A-Za-z][\w:-]*)=/g)) {
          const event = listener[1] ?? '';
          const camel = event.replace(/-([a-z])/g, (_all, ch: string) => ch.toUpperCase());
          if (declared.has(event) || declared.has(camel) || NATIVE_LISTENERS.has(event)) continue;
          problems.push(
            `${path.relative(REPO_ROOT, file)} -> <${name} @${event}>（${target} 只声明 ${[...declared].join('/') || '无'}）`,
          );
        }
      }
    }
    expect(problems, `以下监听的事件子组件不会发出：\n${problems.join('\n')}`).toEqual([]);
  });

  test('App 样式里的字号都在排版刻度内（契约第 6 条）', () => {
    // 可见文本字号刻度：11/12/13/14/16/18/20/24/26/48；15/17 只给图标字形，
    // 而图标尺寸由 UiIcon 的 size 属性表达 —— 因此 app 样式表里不允许出现 15/17 文本字号。
    const ALLOWED = new Set([11, 12, 13, 14, 16, 18, 20, 24, 26, 48]);
    const problems: string[] = [];
    for (const file of [
      path.join(WEB_SRC, 'styles.css'),
      path.join(WEB_SRC, 'movies', 'movies.css'),
    ]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const match = line.match(/font-size\s*:\s*([\d.]+)px\s*;/);
        if (!match) return;
        const size = Number(match[1]);
        if (!ALLOWED.has(size)) {
          problems.push(`${path.relative(REPO_ROOT, file)}:${index + 1} → ${size}px`);
        }
      });
    }
    expect(problems, `以下字号的字面量不在排版刻度内：\n${problems.join('\n')}`).toEqual([]);
  });

  test('App 样式里的圆角都在刻度内（契约第 2 条）', () => {
    // 主刻度：控件 10 / 浮层 12 / 面板 16 / 胶囊 999；微型元素与内嵌图片允许 2/6/8。
    const ALLOWED = new Set([2, 4, 6, 8, 10, 12, 16, 999]);
    const problems: string[] = [];
    for (const file of [
      path.join(WEB_SRC, 'styles.css'),
      path.join(WEB_SRC, 'movies', 'movies.css'),
    ]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const match = line.match(/border-radius\s*:\s*([^;]+);/);
        if (!match) return;
        for (const part of (match[1] ?? '').trim().split(/\s+/)) {
          if (!part) continue;
          if (part.startsWith('var(') || part === '50%' || part === 'inherit') continue;
          const px = part.endsWith('px') ? Number.parseFloat(part) : Number.NaN;
          if (!ALLOWED.has(px)) {
            problems.push(`${path.relative(REPO_ROOT, file)}:${index + 1} → ${part}`);
          }
        }
      });
    }
    expect(problems, `以下圆角字面量不在刻度内：\n${problems.join('\n')}`).toEqual([]);
  });

  test('App 样式间距在 4/8 栅格内（契约第 5 条，微间距白名单）', () => {
    // 块级节奏 4/8 栅格；微间距（图标与文字、断行补偿）允许 1/2/3/5/6/10。
    const ALLOWED = new Set([
      0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80,
    ]);
    const props =
      /^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left)(?:-[a-z]+)?$/;
    const problems: string[] = [];
    for (const file of [
      path.join(WEB_SRC, 'styles.css'),
      path.join(WEB_SRC, 'movies', 'movies.css'),
    ]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const match = line.match(/^\s*([a-z-]+)\s*:\s*([^;]+);/);
        if (!match || !props.test(match[1] ?? '')) return;
        const value = match[2] ?? '';
        if (/var\(|calc\(|%|em\b|rem\b|auto|inherit/.test(value)) return;
        for (const px of value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
          const size = Math.abs(Number(px[1]));
          if (!ALLOWED.has(size)) {
            problems.push(
              `${path.relative(REPO_ROOT, file)}:${index + 1} → ${match[1]}: ${value.trim()}`,
            );
          }
        }
      });
    }
    expect(problems, `以下间距不在 4/8 栅格内：\n${problems.join('\n')}`).toEqual([]);
  });

  test('App 样式行高/字距在排版刻度内（契约第 6 条）', () => {
    const ALLOWED_LINE_HEIGHT = new Set(['1.1', '1.25', '1.35', '1.4', '1.75']);
    const ALLOWED_TRACKING = new Set(['0', '-0.015em', '0.02em', '0.06em', '0.1em']);
    const problems: string[] = [];
    for (const file of [
      path.join(WEB_SRC, 'styles.css'),
      path.join(WEB_SRC, 'movies', 'movies.css'),
    ]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const where = `${path.relative(REPO_ROOT, file)}:${index + 1}`;
        const lineHeight = line.match(/line-height\s*:\s*([^;]+);/);
        if (lineHeight) {
          const value = (lineHeight[1] ?? '').trim();
          if (!/var\(|calc\(|normal|inherit/.test(value) && !ALLOWED_LINE_HEIGHT.has(value)) {
            problems.push(`${where} → line-height: ${value}`);
          }
        }
        const tracking = line.match(/letter-spacing\s*:\s*([^;]+);/);
        if (tracking) {
          const value = (tracking[1] ?? '').trim();
          if (!/var\(|calc\(|normal|inherit/.test(value) && !ALLOWED_TRACKING.has(value)) {
            problems.push(`${where} → letter-spacing: ${value}`);
          }
        }
      });
    }
    expect(problems, `以下行高/字距不在刻度内：\n${problems.join('\n')}`).toEqual([]);
  });

  test('App 样式动效/字体族只走令牌（契约 #3 / #6）', () => {
    const problems: string[] = [];
    for (const file of [
      path.join(WEB_SRC, 'styles.css'),
      path.join(WEB_SRC, 'movies', 'movies.css'),
    ]) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const where = `${path.relative(REPO_ROOT, file)}:${index + 1}`;
        const fontFamily = line.match(/font-family\s*:\s*([^;]+);/);
        if (fontFamily && !/var\(/.test(fontFamily[1] ?? '')) {
          problems.push(`${where} → font-family: ${(fontFamily[1] ?? '').trim()}`);
        }
        const motion = line.match(
          /(?:transition|transition-duration|animation|animation-duration)\s*:\s*([^;]+);/,
        );
        if (motion) {
          // 去掉 var(...) 后再找时长字面量：0.15s / 200ms 这类一律视为未令牌化
          const stripped = (motion[1] ?? '').replace(/var\([^)]*\)/g, 'var()');
          if (/(^|[^\w.])\d+(?:\.\d+)?m?s\b/.test(stripped)) {
            problems.push(`${where} → 未令牌化时长: ${(motion[1] ?? '').trim()}`);
          }
        }
      });
    }
    expect(problems, `以下动效/字体族没走令牌：\n${problems.join('\n')}`).toEqual([]);
  });

  test('原语里的任意值都在刻度/令牌内（text/rounded/shadow）', () => {
    const ALLOWED_TEXT = new Set([11, 12, 13, 14, 15, 16, 17, 18, 20, 24, 26, 48]);
    const ALLOWED_RADIUS = new Set([2, 4, 6, 8, 10, 12, 16, 999]);
    const problems: string[] = [];
    for (const file of walkVue(WEB_UI_SRC)) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        const where = `${path.relative(REPO_ROOT, file)}:${index + 1}`;
        for (const match of line.matchAll(/\btext-\[(\d+(?:\.\d+)?)px\]/g)) {
          const size = Number(match[1]);
          if (!ALLOWED_TEXT.has(size)) problems.push(`${where} → text-[${match[1]}px]`);
        }
        for (const match of line.matchAll(/\brounded(?:-[a-z]+)?-\[([^\]]+)\]/g)) {
          const value = (match[1] ?? '').trim();
          const px = value.endsWith('px') ? Number.parseFloat(value) : Number.NaN;
          if (!value.includes('var(') && !ALLOWED_RADIUS.has(px) && value !== '50%') {
            problems.push(`${where} → rounded-[${value}]`);
          }
        }
        for (const match of line.matchAll(/\bshadow-\[([^\]]+)\]/g)) {
          if (!(match[1] ?? '').includes('var(')) {
            problems.push(`${where} → shadow-[${(match[1] ?? '').slice(0, 40)}]`);
          }
        }
      });
    }
    expect(problems, `以下原语任意值不在刻度/令牌内：\n${problems.join('\n')}`).toEqual([]);
  });

  test('原语库不得内嵌中文文案（默认值/模板文本都算，本地化由消费方传入）', () => {
    // 背景：UiPagination 曾把「首页/尾页」当默认值，英文界面直接泄漏中文；随后又发现
    // Input/Table/Toaster 也有中文默认。组件库是语言中立的：默认文案必须是符号/英文兜底，
    // 真正文案由消费方（App）传 t(...)。注释不计入（先把注释剥掉再扫）。
    const problems: string[] = [];
    const stripComments = (source: string): string =>
      source
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/[^\n]*/g, '$1');
    const CJK = /[\u4e00-\u9fff]/;
    for (const file of [...walkVue(WEB_UI_SRC), ...walkTs(WEB_UI_SRC)]) {
      const lines = stripComments(readFileSync(file, 'utf8')).split(/\r?\n/);
      lines.forEach((line, index) => {
        if (CJK.test(line)) {
          problems.push(
            `${path.relative(REPO_ROOT, file)}:${index + 1} → ${line.trim().slice(0, 60)}`,
          );
        }
      });
    }
    expect(
      problems,
      `原语库出现中文文案（应改为语言中性默认、由消费方传入本地化文案）：\n${problems.join('\n')}`,
    ).toEqual([]);
  });

  test('探针计数在 README/QUALITY/AGENTS/CI 四处一致（且总和=逐行之和）', () => {
    // 数字是最容易漂的文档：每个探针的断言数、总数、四个文档的引用都必须是同一份事实。
    const readme = readFileSync(path.join(WEB_UI_SRC, '..', 'README.md'), 'utf8');
    const quality = readFileSync(path.join(WEB_UI_SRC, '..', 'QUALITY.md'), 'utf8');
    const agents = readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8');
    const ci = readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

    const readmeRows = new Map<string, number>();
    for (const line of readme.split(/\r?\n/)) {
      const match = line.match(/\| `(ui-[a-z-]+\.mjs)`\s+\| (\d+)\s+\|/);
      if (match) readmeRows.set(match[1] ?? '', Number(match[2]));
    }
    const qualityRows = new Map<string, number>();
    for (const line of quality.split(/\r?\n/)) {
      const match = line.match(/\| `(ui-[a-z-]+)`\s+\| (\d+)\s+\|/);
      if (match) qualityRows.set(match[1] ?? '', Number(match[2]));
    }

    /*
     * 行数不再写死 22：探针是会被拆分/合并的（ADR-067 把 ui-states 拆成 4 条）。
     * 判据改成「文档表 = 磁盘上的探针文件集合」——新增探针忘记登记、或删了探针留死行，都会红。
     */
    const probeFiles = readdirSync(path.join(REPO_ROOT, 'apps/web/tests/probes'))
      .filter((name) => /^ui-[a-z-]+\.mjs$/.test(name))
      .sort();
    expect(readmeRows.size, 'README 探针表行数').toBe(probeFiles.length);
    expect(qualityRows.size, 'QUALITY 探针表行数').toBe(probeFiles.length);
    expect([...readmeRows.keys()].sort(), 'README 表行与探针文件不一致').toEqual(probeFiles);
    expect(
      [...qualityRows.keys()].map((key) => `${key}.mjs`).sort(),
      'QUALITY 表行与探针文件不一致',
    ).toEqual(probeFiles);
    for (const [file, count] of readmeRows) {
      const qualityKey = file.replace(/\.mjs$/, '');
      expect(qualityRows.get(qualityKey), `QUALITY 缺 ${qualityKey} 行或计数不同`).toBe(count);
    }

    const total = [...readmeRows.values()].reduce((sum, count) => sum + count, 0);
    for (const [name, text] of [
      ['README', readme],
      ['QUALITY', quality],
      ['AGENTS', agents],
      ['ci.yml', ci],
    ] as const) {
      const mentionsTotal = text.includes(`${total} 条断言`) || text.includes(`${total} 断言`);
      expect(mentionsTotal, `${name} 未标注总数 ${total}`).toBe(true);
    }
  });
});
