#!/usr/bin/env node

/**
 * i18n Translation Completeness Checker
 *
 * Checks translation completeness across all locale files.
 * Outputs percentage and missing keys for each locale.
 *
 * Usage: node scripts/check-i18n.js [--strict]
 *   --strict: Exit with error if any locale is below 100%
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = join(__dirname, '../src/libraries/locales');
const CONTENT_LOCALES_DIR = join(__dirname, '../src/entrypoints/content/i18n/locales');

const isStrict = process.argv.includes('--strict');
const isSelfTest = process.argv.includes('--self-test');

/**
 * 纯函数：从 locale 源文本提取字符串键。
 * `skipLocaleTags`（SPA 顶层文件的 'en-US': 块标签）剔除「含 '-' 且不含 '.'」的串；
 * 内容脚本 locale 文件内部无 locale 标识符，故不剔除（历史行为，两者不对称是有意的）。
 */
function extractKeysFromText(content, { skipLocaleTags = false } = {}) {
  const keys = new Set();
  // Match 'key': or "key": patterns
  const regex = /['"]([^'"]+)['"]\s*:/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    const key = match[1];
    if (!skipLocaleTags) {
      keys.add(key);
      continue;
    }
    // Skip non-key patterns (e.g., 'en-US', 'zh-CN')
    if (!key.includes('-') || key.includes('.')) {
      keys.add(key);
    }
  }
  return keys;
}

/** 纯函数：各 locale 键集 vs 全集（union）比对。返回 { union, missingByLocale }。 */
function findAsymmetries(blocks) {
  const union = new Set();
  for (const keys of blocks.values()) for (const key of keys) union.add(key);
  const missingByLocale = new Map();
  for (const [locale, keys] of blocks) {
    missingByLocale.set(
      locale,
      [...union].filter((k) => !keys.has(k)),
    );
  }
  return { union, missingByLocale };
}

// Extract keys from TypeScript locale file (SPA 顶层文件：跳过 locale 标签)
function extractKeys(filePath) {
  return extractKeysFromText(readFileSync(filePath, 'utf-8'), { skipLocaleTags: true });
}

/**
 * 内容脚本 locale 文件（聚合目录：一文件一语言；index.ts 为聚合入口，跳过）。
 * 2026-09-25 起由单一 646 行 locales.ts 拆为目录，故这里改为逐文件读取——
 * 原先「按 `'<locale>': {` 块标记切分单文件」的脆弱逻辑随之退役。
 */
function getContentLocaleFiles() {
  return readdirSync(CONTENT_LOCALES_DIR)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .map((f) => join(CONTENT_LOCALES_DIR, f));
}

/**
 * 单文件键集。支持 `export default { ...zhTW, ... }` 的基底派生（zh-HK，ADR-113）：
 * 合并被 import 且被 spread 的基底文件键集；其他 locale 行为不变。
 */
function extractKeysFromContentFile(filePath, seen = new Set()) {
  if (seen.has(filePath)) return new Set();
  seen.add(filePath);
  const source = readFileSync(filePath, 'utf-8');
  const keys = extractKeysFromText(source);
  for (const match of source.matchAll(/import\s+(\w+)\s+from\s+['"]\.\/([\w-]+)['"]/g)) {
    const [, binding, baseName] = match;
    if (!new RegExp(`\\.\\.\\.${binding}\\b`).test(source)) continue;
    const basePath = join(dirname(filePath), `${baseName}.ts`);
    if (!existsSync(basePath)) continue;
    for (const key of extractKeysFromContentFile(basePath, seen)) keys.add(key);
  }
  return keys;
}

// Per-locale block-aware key extraction: every locale file must carry the
// identical key set (union == intersection).
function extractContentBlocks() {
  const blocks = new Map();
  for (const file of getContentLocaleFiles()) {
    const locale = file.split(/[\\/]/).pop().replace(/\.ts$/, '');
    blocks.set(locale, extractKeysFromContentFile(file));
  }
  return blocks;
}

// Get all locale files
function getLocaleFiles() {
  const files = readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .map((f) => join(LOCALES_DIR, f));
  return files;
}

// Main check
function check() {
  console.log('\n📊 i18n Translation Completeness Report\n');
  console.log('─'.repeat(60));

  const localeFiles = getLocaleFiles();
  const allKeys = new Set();
  const results = [];

  // Collect all keys from all files
  for (const file of localeFiles) {
    const keys = extractKeys(file);
    keys.forEach((k) => allKeys.add(k));
  }

  // Check each locale
  for (const file of localeFiles) {
    const fileName = file.split('/').pop().replace('.ts', '');
    const keys = extractKeys(file);
    const missing = [];

    for (const key of allKeys) {
      if (!keys.has(key)) {
        missing.push(key);
      }
    }

    const total = allKeys.size;
    const translated = total - missing.length;
    const percentage = ((translated / total) * 100).toFixed(1);

    results.push({
      locale: fileName,
      total,
      translated,
      missing: missing.length,
      percentage: parseFloat(percentage),
      missingKeys: missing,
    });
  }

  // Output results
  for (const result of results) {
    const bar =
      '█'.repeat(Math.floor(result.percentage / 5)) +
      '░'.repeat(20 - Math.floor(result.percentage / 5));
    const emoji = result.percentage === 100 ? '✅' : result.percentage >= 90 ? '🟡' : '🔴';

    console.log(`\n${emoji} ${result.locale}`);
    console.log(`   ${bar} ${result.percentage}%`);
    console.log(`   Translated: ${result.translated}/${result.total} (${result.missing} missing)`);

    if (result.missingKeys.length > 0) {
      console.log(`   Missing keys:`);
      result.missingKeys.slice(0, 10).forEach((key) => {
        console.log(`     - ${key}`);
      });
      if (result.missingKeys.length > 10) {
        console.log(`     ... and ${result.missingKeys.length - 10} more`);
      }
    }
  }

  // Content script check
  console.log('\n' + '─'.repeat(60));
  console.log('\n📝 Content Script i18n');
  const blocks = extractContentBlocks();
  const { union: contentKeys, missingByLocale } = findAsymmetries(blocks);
  console.log(`   Keys: ${contentKeys.size}`);
  let contentMismatch = false;
  for (const [locale, keys] of blocks) {
    const missing = missingByLocale.get(locale) ?? [];
    const status = missing.length === 0 ? '✅' : '❌';
    console.log(`   ${status} ${locale}: ${keys.size}/${contentKeys.size}`);
    if (missing.length > 0) {
      contentMismatch = true;
      console.log(
        `     Missing: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' …' : ''}`,
      );
    }
  }
  if (contentMismatch) {
    console.log(
      '\n❌ Content locales are NOT symmetric (every locale must carry the same key set).',
    );
    process.exit(1);
  }
  console.log('   Status: Block-wise complete (symmetric key sets) ✓');

  // Summary
  console.log('\n' + '─'.repeat(60));
  console.log('\n📈 Summary');
  const avgPercentage = results.reduce((sum, r) => sum + r.percentage, 0) / results.length;
  console.log(`   Average completeness: ${avgPercentage.toFixed(1)}%`);
  console.log(`   Total keys: ${allKeys.size}`);
  console.log(`   Locales: ${results.length}`);

  const allComplete = results.every((r) => r.percentage === 100);
  if (allComplete) {
    console.log('\n✅ All locales are 100% complete!');
  } else {
    console.log('\n⚠️  Some locales have missing translations.');
    if (isStrict) {
      console.log('\n❌ Strict mode: Exiting with error.');
      process.exit(1);
    }
  }

  console.log('');
}

// ---------- self-test：纯合成语料（先于真实检查，不依赖工作树状态） ----------
// 防「提取正则被改坏 ⇒ 两侧同空 ⇒ 静默空过」（无种子守卫类缺陷）。
if (isSelfTest) {
  let failed = 0;
  const t = (label, cond) => {
    if (cond) console.log(`  ok  ${label}`);
    else {
      failed++;
      console.error(`  ✗   ${label}`);
    }
  };
  const spaSample = `export default { 'en-US': { 'a.b': 'x', 'c.d': 'y' } };`;
  const spaKeys = extractKeysFromText(spaSample, { skipLocaleTags: true });
  t(
    'SPA 模式：提取点号键、剔除 locale 标签',
    spaKeys.size === 2 && spaKeys.has('a.b') && spaKeys.has('c.d') && !spaKeys.has('en-US'),
  );
  const contentSample = `export default { 'm.n': 'x', 'en-US': 'y' };`;
  const contentKeys = extractKeysFromText(contentSample);
  t(
    '内容模式：不做标签剔除',
    contentKeys.size === 2 && contentKeys.has('m.n') && contentKeys.has('en-US'),
  );
  const sym = findAsymmetries(
    new Map([
      ['zh-CN', new Set(['k.1', 'k.2'])],
      ['en', new Set(['k.1'])],
    ]),
  );
  t(
    '对称检测：缺键 locale 被点出且含键名',
    sym.missingByLocale.get('en')?.includes('k.2') === true &&
      sym.missingByLocale.get('zh-CN')?.length === 0,
  );
  t('种子非空（防判据瞎）', spaKeys.size > 0 && contentKeys.size > 0);
  if (failed > 0) {
    console.error(`i18n self-test FAILED (${failed}/4)`);
    process.exit(1);
  }
  console.log('i18n self-test OK (4 cases)');
  process.exit(0);
}

check();
