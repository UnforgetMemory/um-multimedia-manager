/**
 * Sync overlay CSS into WXT's public directory (ADR-086, corrected by umreview).
 *
 * WXT only copies files present in `publicDir` (`icons`) into the build output.
 * A post-build copy therefore bypassed `wxt zip`, direct `wxt build`, and Firefox
 * builds. Syncing **before** every WXT entry point makes the assets part of the
 * build itself, so every artifact (dev, Chrome, Firefox, store ZIP, release) has
 * the same `douban-css/*.css` files.
 *
 * Generated output is gitignored; `src/` remains the single source of truth.
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const STYLES = join(ROOT, 'src', 'scenario', 'douban', 'styles');
const SHARED_STYLES = join(ROOT, 'src', 'libraries', 'styles');
const TARGET = join(ROOT, 'icons', 'douban-css');

const cssNames = readdirSync(STYLES)
  .filter((name) => name.endsWith('.css'))
  .sort();
if (cssNames.length === 0) throw new Error(`No overlay CSS found in ${STYLES}`);

rmSync(TARGET, { recursive: true, force: true });
mkdirSync(TARGET, { recursive: true });

const copied = [];
for (const name of cssNames) {
  copyFileSync(join(STYLES, name), join(TARGET, name));
  copied.push(name);
}
const staticTokens = 'tokens.static.css';
copyFileSync(join(SHARED_STYLES, staticTokens), join(TARGET, staticTokens));
copied.push(staticTokens);

const total = copied.reduce((sum, name) => sum + statSync(join(TARGET, name)).size, 0);
console.log(
  `✓ 注入层 CSS 公共资源：${copied.length} 个文件 / ${(total / 1024).toFixed(0)} KiB → publicDir/douban-css/`,
);
