/**
 * 把 Sehuatang overlay 的静态 CSS 模板提取为 publicDir 资源（ADR-116）。
 *
 * 源仍是 `src/scenario/sehuatang/styles.ts`（测试直接 import 常量）；构建前生成
 * `icons/sehuatang-css/overlay.css`，运行时 fetch 一次，不再把 26 KiB CSS 打进
 * 每个内容脚本。`uslVarsForHost()` 仍在运行时拼在最前面（主题变量依赖代码）。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'src/scenario/sehuatang/styles.ts');
const OUT_DIR = join(ROOT, 'icons/sehuatang-css');
const OUT_FILE = join(OUT_DIR, 'overlay.css');

const CHUNKS = [
  'GRID_CSS',
  'CONTROLS_CSS',
  'EFFECTS_CSS',
  'HOME_CSS',
  'SEARCH_CSS',
  'RISK_CSS',
  'EMPTY_CSS',
];

const source = readFileSync(SOURCE, 'utf8');
const parts = [];
for (const name of CHUNKS) {
  const match = source.match(new RegExp(`export const ${name} = \`([\\s\\S]*?)\`;\\n`));
  if (!match) throw new Error(`styles.ts: ${name} not found`);
  const css = match[1];
  if (css.includes('${')) throw new Error(`styles.ts: ${name} has runtime interpolation`);
  parts.push(`/* === ${name} === */\n${css.trim()}`);
}
const css = `${parts.join('\n')}\n`;
if (css.length < 20 * 1024) throw new Error(`sehuatang overlay css too small: ${css.length}B`);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_FILE, css);
console.log(`[sehuatang-css] ${(css.length / 1024).toFixed(1)} KiB → ${OUT_FILE}`);
