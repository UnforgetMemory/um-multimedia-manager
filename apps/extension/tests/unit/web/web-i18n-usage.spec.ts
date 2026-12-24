import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * i18n 使用一致性守卫（`apps/web`）。
 *
 * `i18n:check` 只保证三语**键集合对齐**；这里补两个使用面的不变式：
 *  1. **用了的键必须存在**：源码里 `t('x')` 的静态键必须在本语系里定义
 *     （否则运行时会直接把键名渲染到界面上——e2e 只能覆盖碰巧断言到的那几处）。
 *  2. **定义了就必须被用**：每个键要么被 `t('…')` 静态引用、要么落在 `` t(`前缀.${…}`) `` 的
 *     模板前缀下、要么作为字符串字面量出现在源码里（`labelKey: 'theme.auto'` 这类数据驱动用法）。
 *
 * 扫描源时排除 `locales/` 目录本身，否则每个键都会「在 locale 文件里出现过」而恒真。
 */
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');
const LOCALES_DIR = path.join(WEB_SRC, 'locales');
const LOCALE_FILES = ['zh-CN.ts', 'zh-TW.ts', 'en.ts'];

/**
 * 视图级词典（ADR-120）：`apps/web/src/<view>/locales.ts` 一文件含三语。
 * 静态使用面检查把它们的键并入「可用键」；逐语键集一致性由各自视图 spec 负责。
 */
function viewLocaleFiles(): string[] {
  return readdirSync(WEB_SRC, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(WEB_SRC, entry.name, 'locales.ts'))
    .filter((file) => existsSync(file));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (abs === LOCALES_DIR) continue;
      walk(abs, out);
    } else if (/\.(vue|ts)$/.test(entry.name)) {
      // 视图词典自身不算「使用面」：否则「每个键都有引用」会恒真。
      if (entry.name === 'locales.ts') continue;
      out.push(abs);
    }
  }
  return out;
}

function parseLocaleKeys(file: string): string[] {
  const source = readFileSync(path.join(LOCALES_DIR, file), 'utf8');
  return [...source.matchAll(/^\s*'([a-zA-Z0-9_.]+)':/gm)].map((match) => match[1] ?? '');
}

function parseViewLocaleKeys(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/^\s*'([a-zA-Z0-9_.]+)':/gm)].map((match) => match[1] ?? '');
}

function scanSource(): {
  staticKeys: Set<string>;
  prefixes: string[];
  literalSource: string;
} {
  const staticKeys = new Set<string>();
  const prefixes = new Set<string>();
  let literalSource = '';
  for (const file of walk(WEB_SRC)) {
    const source = readFileSync(file, 'utf8');
    literalSource += `\n${source}`;
    for (const match of source.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
      staticKeys.add(match[1] ?? '');
    }
    for (const match of source.matchAll(/\bt\(\s*`([^`]+)`/g)) {
      const template = match[1] ?? '';
      const prefix = template.match(/^([^$]*)\$\{/);
      if (prefix) prefixes.add(prefix[1] ?? '');
    }
  }
  return { staticKeys, prefixes: [...prefixes], literalSource };
}

test.describe('i18n 使用一致性', () => {
  test('源码里 t() 用到的键在三种语言里都存在', () => {
    const { staticKeys } = scanSource();
    expect(staticKeys.size, '静态 t() 引用数量').toBeGreaterThan(100);
    const viewKeys = new Set(viewLocaleFiles().flatMap(parseViewLocaleKeys));
    expect(viewKeys.size, '视图级词典键数量').toBeGreaterThan(40);
    for (const file of LOCALE_FILES) {
      const keys = new Set([...parseLocaleKeys(file), ...viewKeys]);
      const missing = [...staticKeys].filter((key) => key !== '' && !keys.has(key));
      expect(missing, `${file} 缺少被引用的键：${missing.join(', ')}`).toEqual([]);
    }
  });

  test('三语键集合一致（i18n:check 的同口径本地兜底）', () => {
    const counts = LOCALE_FILES.map((file) => parseLocaleKeys(file).length);
    expect(
      new Set(counts).size,
      `三语键数量应一致，实际 ${LOCALE_FILES.join('/')} = ${counts.join('/')}`,
    ).toBe(1);
  });

  test('每个键都有引用（静态 / 模板前缀 / 字面量数据驱动）', () => {
    const { staticKeys, prefixes, literalSource } = scanSource();
    const unused: string[] = [];
    const definedKeys = [
      ...parseLocaleKeys('zh-CN.ts'),
      ...viewLocaleFiles().flatMap(parseViewLocaleKeys),
    ];
    for (const key of definedKeys) {
      if (staticKeys.has(key)) continue;
      if (prefixes.some((prefix) => key.startsWith(prefix))) continue;
      // 数据驱动用法：键作为字符串字面量出现在源码里（如 labelKey: 'theme.auto'）
      const escaped = key.replace(/\./g, '\\.');
      if (new RegExp(`['"\`]${escaped}['"\`]`).test(literalSource)) continue;
      unused.push(key);
    }
    expect(unused, `以下键定义了但没有任何引用，请删除或补用：${unused.join(', ')}`).toEqual([]);
  });

  test('英文用户文案不得出现内部数据叙事词（collection/legacy row/linkedIds）', () => {
    // 真实回归：锁定的英文文案曾把「采集」直译成 collection（易读成“收藏集”），
    // 详情标签曾直接写 linkedIds 字段名与 legacy row 迁移叙事。
    const source = readFileSync(path.join(LOCALES_DIR, 'en.ts'), 'utf8');
    for (const name of ['mv.card.locked', 'mv.detail.lockToggle']) {
      const match = source.match(new RegExp(`'${name}':\\s*'([^']*)'`));
      expect(match, `en.ts 存在 ${name}`).not.toBeNull();
      expect(match![1], `${name} 不出现 collection 歧义`).not.toContain('collection');
    }
    // 面向用户的值里不出现字段名/迁移术语
    const values = [...source.matchAll(/^\s*'[a-zA-Z0-9_.]+':\s*'([^']*)'/gm)].map(
      (m) => m[1] ?? '',
    );
    const offenders = values.filter((value) => /linkedIds|legacy row/i.test(value));
    expect(offenders, '用户文案不含内部术语').toEqual([]);
  });

  test('英文标注术语统一（marks 而非 tags）且冲突文案不与 schema 版本混淆', () => {
    const source = readFileSync(path.join(LOCALES_DIR, 'en.ts'), 'utf8');
    const valueOf = (name: string): string => {
      const match = source.match(new RegExp(`'${name}':\\s*'([^']*)'`));
      return match?.[1] ?? '';
    };
    for (const name of ['mv.hero.statMarks', 'mv.hero.desc', 'mv.marks.create']) {
      expect(valueOf(name), `${name} 用 marks 术语（不出现 tag）`).not.toMatch(/tag/i);
    }
    const conflict = valueOf('mv.conflict.body');
    expect(conflict, '冲突文案给出最新版本号').toContain('v{version}');
    expect(conflict, '冲突文案不写 Server is at（易与 schema 版本混淆）').not.toContain(
      'Server is at',
    );
  });
});
