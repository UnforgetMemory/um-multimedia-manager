#!/usr/bin/env node
/**
 * Design token consistency gate (ADR-018).
 *
 * Verifies the three-tier token model stays aligned:
 *   Tier 1  src/libraries/styles/tokens.static.css      — the ONLY raw palette
 *   Tier 2  src/libraries/styles/style.css              — alias layer (no literals)
 *           src/scenario/douban/styles/design-tokens.css — alias layer (no palette literals)
 *   Tier 3  src/entrypoints/content/styles/tokens.ts — derived constants (spot-checked)
 *
 * Usage: npm run ds:check   (exit 1 on any violation)
 *        node scripts/check-design-tokens.cjs --self-test  (纯合成自检：CRLF 宽容 + 判据有牙)
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const failures = [];
const ok = (msg) => console.log(`  ok  ${msg}`);

// ---------- --umm-* light/dark key symmetry 机制（global.ts overlay tiers）----------
// --umm-ink-on-fill is theme-invariant by design (white ink on colored fills).
const THEME_INVARIANT_UMM = new Set(['--umm-ink-on-fill']);
const ummKeysIn = (block) =>
  new Set([...block.matchAll(/--umm-([a-z0-9-]+):/g)].map((m) => `--umm-${m[1]}`));
// `;?(?:\r?\n)+ tolerates formatter choices (trailing semicolon after template
// literal, blank-line count) AND CRLF checkouts (`core.autocrlf`): `\n+` alone
// chokes on `\r\n` runs (blank lines), which used to fail-open to "0 pairs" +
// parse error and give a WRONG verdict on a valid checkout.
const lightRe = new RegExp(
  'export const THEME_VARS = `([\\s\\S]*?)`;?(?:\\r?\\n)+export const THEME_VARS_DARK',
  's',
);
const darkRe = new RegExp('export const THEME_VARS_DARK = `([\\s\\S]*?)`;?(?:\\r?\\n)+/', 's');

/** 纯函数：返回失败信息（空数组 = 通过）与 light 侧键数。自检与主流程共用，防判据漂移。 */
function checkUmmSymmetry(globalTs) {
  const out = [];
  const lightBlock = globalTs.match(lightRe)?.[1] ?? '';
  const darkBlock = globalTs.match(darkRe)?.[1] ?? '';
  const lightUmm = ummKeysIn(lightBlock);
  const darkUmm = ummKeysIn(darkBlock);
  for (const k of lightUmm)
    if (!darkUmm.has(k) && !THEME_INVARIANT_UMM.has(k))
      out.push(`global.ts: --umm key ${k} missing dark flip (THEME_VARS_DARK)`);
  for (const k of darkUmm)
    if (!lightUmm.has(k) && !THEME_INVARIANT_UMM.has(k))
      out.push(`global.ts: --umm key ${k} has dark flip but no light definition`);
  if (lightUmm.size === 0)
    out.push('global.ts: failed to parse THEME_VARS block for --umm symmetry check');
  return { failures: out, pairs: lightUmm.size };
}

// ---------- self-test：纯合成语料（先于实树检查，不依赖工作树状态）----------
// 把「CRLF 宽容 + 判据有牙」固化为常驻见证（inc42 的四象限）。
if (process.argv.includes('--self-test')) {
  const sample = (eol, dropDarkKey) => {
    const keys = ['--umm-ink-a', '--umm-fill-b'];
    const block = (ks) => `html {\n${ks.map((k) => `  ${k}: #fff;`).join('\n')}\n}\n`;
    const text =
      'export const THEME_VARS = `\n' +
      block(keys) +
      '`;\n\nexport const THEME_VARS_DARK = `\n' +
      block(dropDarkKey ? keys.slice(0, 1) : keys) +
      '`;\n\n/* tail */\n';
    return eol === 'crlf' ? text.replaceAll('\n', '\r\n') : text;
  };
  let failed = 0;
  const expectPass = (label, text) => {
    const r = checkUmmSymmetry(text);
    if (r.failures.length === 0 && r.pairs === 2) console.log(`  ok  ${label}`);
    else {
      failed++;
      console.error(`  ✗   ${label}: ${JSON.stringify(r)}`);
    }
  };
  const expectFail = (label, text, needle) => {
    const r = checkUmmSymmetry(text);
    if (r.failures.some((f) => f.includes(needle))) console.log(`  ok  ${label}`);
    else {
      failed++;
      console.error(`  ✗   ${label}: ${JSON.stringify(r)}`);
    }
  };
  expectPass('LF 完好：2 对通过', sample('lf', false));
  expectPass('CRLF 完好：2 对通过（inc42 回归钉）', sample('crlf', false));
  expectFail('LF 破坏：缺 dark flip 变红', sample('lf', true), 'missing dark flip');
  expectFail('CRLF 破坏：缺 dark flip 变红', sample('crlf', true), 'missing dark flip');
  if (failed > 0) {
    console.error(`ds self-test FAILED (${failed}/4)`);
    process.exit(1);
  }
  console.log('ds self-test OK (4 cases)');
  process.exit(0);
}

// ---------- 1. Tier-1 static palette parses ----------
const staticCss = read('src/libraries/styles/tokens.static.css');
const staticVars = new Map();
for (const m of staticCss.matchAll(/--umm-static-([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})/g)) {
  staticVars.set(`--umm-static-${m[1]}`, m[2].toLowerCase());
}
// Motion statics: durations/easings carry non-color values (ms / cubic-bezier)
for (const m of staticCss.matchAll(
  /--umm-static-(duration-[a-z0-9-]+|ease-[a-z0-9-]+):\s*([^;]+);/g,
)) {
  staticVars.set(`--umm-static-${m[1]}`, m[2].trim());
}
// Font stacks (ADR-033 D9): multi-line family lists, no color payload
for (const m of staticCss.matchAll(/--umm-static-(font-[a-z0-9-]+):\s*([^;]+);/g)) {
  staticVars.set(`--umm-static-${m[1]}`, m[2].trim());
}
// Overlay statics: white-alpha / ink-tint / wish-dark carry rgba()/rgb() values
for (const m of staticCss.matchAll(
  /--umm-static-(white-a\d+|ink(?:-island)?-[a-z0-9-]+|wish-[a-z0-9-]+):\s*([^;]+);/g,
)) {
  staticVars.set(`--umm-static-${m[1]}`, m[2].trim());
}
if (staticVars.size < 80)
  failures.push(`tokens.static.css: expected >=80 static vars, parsed ${staticVars.size}`);
else ok(`tokens.static.css parsed (${staticVars.size} vars)`);

// Duplicate definitions inside static file = drift risk
const seen = new Set();
for (const m of staticCss.matchAll(/(--umm-static-[a-z0-9-]+):/g)) {
  if (seen.has(m[1])) failures.push(`tokens.static.css: duplicate definition ${m[1]}`);
  seen.add(m[1]);
}
ok('tokens.static.css: no duplicate definitions');

// ---------- 2. Tier-2 layers contain no raw palette literals ----------
const styleCss = read('src/libraries/styles/style.css');
const designTokens = read('src/scenario/douban/styles/design-tokens.css');

const hexIn = (name, css) => [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
const styleHex = hexIn('style.css', styleCss);
if (styleHex.length)
  failures.push(`style.css: raw hex literals not allowed (Tier-2): ${styleHex.join(', ')}`);
else ok('style.css: zero raw hex');

const dtHex = hexIn('design-tokens.css', designTokens);
if (dtHex.length)
  failures.push(`design-tokens.css: raw hex literals not allowed (Tier-2): ${dtHex.join(', ')}`);
else ok('design-tokens.css: zero raw hex');

const dtHsl = [...designTokens.matchAll(/hsla?\(/g)];
if (dtHsl.length)
  failures.push(
    `design-tokens.css: hsl() literals not allowed (${dtHsl.length}) — use var(--umm-static-*)`,
  );
else ok('design-tokens.css: zero hsl() literals');

const rgbCount = (css) => [...css.matchAll(/rgba?\(/g)].length;
const styleRgb = rgbCount(styleCss);
if (styleRgb)
  failures.push(`style.css: rgb() literals not allowed (${styleRgb}) — use var(--umm-static-*)`);
else ok('style.css: zero rgb() literals');
const dtRgb = rgbCount(designTokens);
if (dtRgb)
  failures.push(
    `design-tokens.css: rgb() literals not allowed (${dtRgb}) — use var(--umm-static-*)`,
  );
else ok('design-tokens.css: zero rgb() literals');

// Every var() a Tier-2 file references must exist (static, local, or reka runtime).
// ADR-033 D9: the SPA (popup/options) imports @umm/web-ui/theme.css via webui.css, so its
// Layer-1 alias file may reference --ui-* so legacy shadcn surfaces share the web-ui
// component language. Resolve those names from the real theme file — typos still fail.
// Scope: style.css ONLY. Layer-2 (design-tokens.css, Douban Shadow DOM) never loads the
// web-ui theme, so allowing --ui-* there would bless a var that resolves to nothing at
// runtime. Font stacks stay Tier-1 (--umm-static-font-body), not @theme variables.
const webuiThemeVars = new Set(
  [
    ...fs
      .readFileSync(path.resolve(root, '../../packages/web-ui/src/theme.css'), 'utf8')
      .matchAll(/(--ui-[a-z0-9-]+):/g),
  ].map((m) => m[1]),
);
const runtimeVars = new Set([
  '--reka-accordion-content-height',
  '--tw-enter-opacity',
  '--tw-exit-opacity',
  '--tw-enter-scale',
  '--tw-exit-scale',
  '--tw-enter-translate-x',
  '--tw-enter-translate-y',
  '--tw-enter-rotate',
  '--tw-exit-translate-x',
  '--tw-exit-translate-y',
  '--tw-exit-rotate',
]);
const checkRefs = (name, css, allowWebuiTheme = false) => {
  const localVars = new Set([...css.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]));
  for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) {
    const v = m[1];
    const known =
      staticVars.has(v) ||
      localVars.has(v) ||
      runtimeVars.has(v) ||
      (allowWebuiTheme && webuiThemeVars.has(v));
    if (!known) failures.push(`${name}: unresolved var reference ${v}`);
  }
};
checkRefs('style.css', styleCss, true);
checkRefs('design-tokens.css', designTokens);
ok('Tier-2 var() references all resolve');

// ---------- 3. Tier-3 tokens.ts spot-check against static ----------
// SPOT_CHECKS resolve names from staticVars. DARK_OVERRIDES pin intentional
// hex (5.16.0 dark tuning) so drift is still caught without forcing static.
const tokensTs = read('src/entrypoints/content/styles/tokens.ts');
const SPOT_CHECKS = [
  // ADR-037：legacy 注入层 primary 改 iOS systemBlue solid pair（旧 indigo 白字仅 4.28:1，
  // 且与已并入 iOS 的 SPA/浮层不同族）。实底档 fill/strong 配白墨。
  ['COLOR_PRIMARY_START', 'ios-brand-fill'],
  ['COLOR_PRIMARY_END', 'ios-brand-strong'],
  ['COLOR_PRIMARY_START_DARK', 'ios-brand-fill-dark'],
  // ADR-036 P2（补正）：wish 实底 = violet 渐变 × 白墨；fill 三档与浅色面文字档
  // （ios-st-wish）分开命名——文字档当实底墨曾致 1.0:1（同色叠同色）。
  ['COLOR_WISH_START', 'ios-st-wish-fill-top'],
  ['COLOR_WISH_END', 'ios-st-wish-fill'],
  ['COLOR_WISH_TEXT', 'neutral-00'],
  ['COLOR_WISH_FILL_DARK', 'ios-st-wish-fill-dark'],
  ['COLOR_WISH_INK_DARK', 'neutral-00'],
  ['COLOR_DOING_START', 'blue-600'],
  ['COLOR_MINUS_START', 'amber-600'],
  ['COLOR_MINUS_END', 'amber-700'],
  ['COLOR_PLUS_START', 'green-600'],
  ['COLOR_PLUS_END', 'green-700'],
  ['COLOR_ORIGINAL_START', 'indigo-600'],
  ['COLOR_ORIGINAL_END', 'indigo-700'],
  ['COLOR_RATING_TEXT', 'neutral-950'],
  ['COLOR_RATING_TEXT_DARK', 'neutral-25'],
  // Overlay surfaces / text / borders / accent (ADR-036 P2: iOS Grouped 表面阶梯)
  ['COLOR_OVERLAY_SURFACE', 'ios-page'],
  ['COLOR_OVERLAY_SURFACE_RAISED', 'ios-surface'],
  ['COLOR_OVERLAY_SURFACE_HOVER', 'ios-surface-2'],
  ['COLOR_OVERLAY_SURFACE_DARK', 'vibrancy-0'],
  // ADR-044：暗面并入 iOS Grouped（legacy 注入层）；色花堂 compat 覆盖见 sehuatang/styles.ts。
  ['COLOR_OVERLAY_SURFACE_RAISED_DARK', 'ios-surface-2-dark'],
  ['COLOR_OVERLAY_SURFACE_HOVER_DARK', 'vibrancy-2'],
  ['COLOR_OVERLAY_BORDER', 'ios-line'],
  ['COLOR_OVERLAY_BORDER_STRONG', 'ios-line-strong'],
  ['COLOR_OVERLAY_BORDER_DARK', 'white-a10'],
  ['COLOR_OVERLAY_BORDER_STRONG_DARK', 'white-a12'],
  ['COLOR_OVERLAY_TEXT_PRIMARY', 'ios-ink'],
  ['COLOR_OVERLAY_TEXT_SECONDARY', 'ios-ink-soft'],
  ['COLOR_OVERLAY_TEXT_MUTED', 'ios-muted'],
  ['COLOR_OVERLAY_TEXT_PRIMARY_DARK', 'neutral-100'],
  // ADR-044：暗面文字 = iOS dark ink-soft/muted（web-ui theme.css 同值）。
  ['COLOR_OVERLAY_TEXT_SECONDARY_DARK', 'ios-ink-soft-dark'],
  ['COLOR_OVERLAY_TEXT_MUTED_DARK', 'ios-muted-dark'],
  // ACCENT_DARK 自 ADR-036 P2 对齐 --ui-brand dark 档。
  ['COLOR_OVERLAY_ACCENT', 'ios-brand'],
  ['COLOR_OVERLAY_ACCENT_DARK', 'ios-brand-dark'],
  // Status small-text tiers on overlay surfaces (ADR-037: iOS st-*/danger 档)
  ['COLOR_STATUS_TEXT_DONE', 'ios-st-done'],
  ['COLOR_STATUS_TEXT_NONE', 'ios-danger'],
  ['COLOR_STATUS_TEXT_DONE_DARK', 'ios-st-done-dark'],
  ['COLOR_STATUS_TEXT_NONE_DARK', 'ios-danger-dark'],
  // Exact static aliases for the remaining opaque Tier-3 values.
  ['COLOR_DONE_TEXT', 'green-50'],
  ['COLOR_DONE_TEXT_DARK', 'green-50'],
  ['COLOR_DOING_END', 'blue-700'],
  ['COLOR_DOING_TEXT', 'blue-50'],
  ['COLOR_DOING_START_DARK', 'blue-600'],
  ['COLOR_DOING_TEXT_DARK', 'blue-50'],
  ['COLOR_NONE_TEXT', 'red-50'],
  ['COLOR_NONE_TEXT_DARK', 'red-50'],
  ['COLOR_SURFACE_DARK', 'vibrancy-0'],
  ['COLOR_SURFACE_LIGHT', 'ios-page'],
  ['COLOR_ACCENT_APPLE', 'apple-blue'],
  ['COLOR_SHELL_PAGE_LIGHT', 'ios-page'],
  ['COLOR_SHELL_INK_LIGHT', 'ios-ink'],
  ['COLOR_SHELL_MUTED_LIGHT', 'ios-muted'],
  ['COLOR_SHELL_ACCENT_LIGHT', 'ios-brand'],
  ['COLOR_SHELL_INK_DARK', 'neutral-00'],
  ['COLOR_SHELL_MUTED_DARK', 'ios-muted-dark'],
];

// Explicit Tier-3 exceptions: these values intentionally add alpha/compositing or
// are pre-paint/compat values with no one-to-one static palette token. Every
// exception must carry a reason so a new token cannot silently evade the gate.
const TOKEN_EXCEPTIONS = [
  ['COLOR_PRIMARY_SHADOW', 'composited primary shadow alpha is consumed by box-shadow'],
  ['COLOR_PRIMARY_SHADOW_DARK', 'composited dark primary shadow alpha is consumed by box-shadow'],
  ['COLOR_DONE_START', 'success fill is composited with a deliberate alpha for injected badges'],
  ['COLOR_DONE_END', 'success gradient endpoint is composited with a deliberate alpha'],
  ['COLOR_DONE_BORDER', 'success border is a translucent overlay edge'],
  ['COLOR_DONE_SHADOW', 'success shadow is a composited elevation value'],
  ['COLOR_DONE_START_DARK', 'dark success fill is composited with a deliberate alpha'],
  ['COLOR_DONE_BORDER_DARK', 'dark success border is a translucent overlay edge'],
  ['COLOR_DONE_SHADOW_DARK', 'dark success shadow is a composited elevation value'],
  ['COLOR_WISH_BORDER', 'wish border is a translucent violet overlay edge'],
  ['COLOR_WISH_SHADOW', 'wish shadow is a composited violet elevation value'],
  ['COLOR_WISH_BORDER_DARK', 'dark wish border is a translucent violet overlay edge'],
  ['COLOR_WISH_SHADOW_DARK', 'dark wish shadow is a composited black elevation value'],
  ['COLOR_DOING_BORDER', 'doing border is a translucent blue overlay edge'],
  ['COLOR_DOING_SHADOW', 'doing shadow is a composited blue elevation value'],
  ['COLOR_DOING_BORDER_DARK', 'dark doing border is a translucent blue overlay edge'],
  ['COLOR_DOING_SHADOW_DARK', 'dark doing shadow is a composited blue elevation value'],
  ['COLOR_NONE_START', 'none fill is composited with a deliberate alpha for injected badges'],
  ['COLOR_NONE_BORDER', 'none border is a translucent danger overlay edge'],
  ['COLOR_NONE_SHADOW', 'none shadow is a composited danger elevation value'],
  ['COLOR_NONE_START_DARK', 'dark none fill is composited with a deliberate alpha'],
  ['COLOR_NONE_BORDER_DARK', 'dark none border is a translucent danger overlay edge'],
  ['COLOR_NONE_SHADOW_DARK', 'dark none shadow is a composited danger elevation value'],
  ['COLOR_MINUS_SHADOW', 'minus shadow is a composited amber elevation value'],
  ['COLOR_MINUS_SHADOW_DARK', 'dark minus shadow is a composited amber elevation value'],
  ['COLOR_PLUS_SHADOW', 'plus shadow is a composited green elevation value'],
  ['COLOR_PLUS_SHADOW_DARK', 'dark plus shadow is a composited green elevation value'],
  ['COLOR_ORIGINAL_SHADOW', 'original-link shadow is a composited indigo elevation value'],
  [
    'COLOR_ORIGINAL_SHADOW_DARK',
    'dark original-link shadow is a composited indigo elevation value',
  ],
  ['COLOR_NEOGLOW_BASE', 'NeoDB glow is an intentionally translucent effect color'],
  ['COLOR_NEOGLOW_BRIGHT', 'NeoDB glow highlight is an intentionally translucent effect color'],
  [
    'COLOR_NEOGLOW_SHADOW_1',
    'NeoDB glow shadow layer is an intentionally translucent effect color',
  ],
  [
    'COLOR_NEOGLOW_SHADOW_2',
    'NeoDB glow shadow layer is an intentionally translucent effect color',
  ],
  [
    'COLOR_NEOGLOW_SHADOW_3',
    'NeoDB glow shadow layer is an intentionally translucent effect color',
  ],
  ['COLOR_NEOGLOW_BASE_DARK', 'dark NeoDB glow is an intentionally translucent effect color'],
  [
    'COLOR_NEOGLOW_SHADOW_1_DARK',
    'dark NeoDB glow shadow is an intentionally translucent effect color',
  ],
  [
    'COLOR_NEOGLOW_SHADOW_2_DARK',
    'dark NeoDB glow shadow is an intentionally translucent effect color',
  ],
  [
    'COLOR_NEOGLOW_SHADOW_3_DARK',
    'dark NeoDB glow shadow is an intentionally translucent effect color',
  ],
  ['COLOR_CHIP_SHADOW', 'chip shadow is a composited neutral elevation value'],
  ['COLOR_CHIP_SHADOW_HOVER', 'chip hover shadow is a composited neutral elevation value'],
  ['COLOR_CHIP_BORDER', 'chip border is a translucent neutral edge'],
  ['COLOR_RATING_BG', 'rating background is a translucent surface overlay'],
  ['COLOR_RATING_BG_DARK', 'dark rating background is a translucent surface overlay'],
  ['COLOR_NONE_END', 'none gradient endpoint keeps the injected badge alpha treatment'],
];
// Intentional dark-theme overrides (5.16.0 Radix low-saturation tuning).
// These deliberately diverge from tokens.static.css names; pin exact hex so
// silent drift is still caught. Do not "fix" them back to the static palette.
const DARK_OVERRIDES = [
  // （wish 三档已从「钉值」升级为 static 别名，见 SPOT_CHECKS；钉值只留真正无 static 的项。）
];
// Normalize for comparison: hex compares verbatim; rgb()/rgba() compare by
// numeric signature (tokens.ts uses rgba() commas, static uses rgb() spaces).
const normValue = (s) =>
  s.startsWith('#')
    ? s.toLowerCase()
    : (s.match(/[\d.]+/g) || []).map((n) => parseFloat(n).toString()).join(',');
for (const [name, staticName] of SPOT_CHECKS) {
  const re = new RegExp(`export const ${name} = '([^']+)'`);
  const m = tokensTs.match(re);
  const expected = staticVars.get(`--umm-static-${staticName}`);
  if (!expected) {
    failures.push(`spot-check: unknown static ${staticName}`);
    continue;
  }
  if (!m) {
    failures.push(`tokens.ts: missing export ${name}`);
    continue;
  }
  if (normValue(m[1]) !== normValue(expected))
    failures.push(`tokens.ts: ${name}=${m[1]} != static ${staticName} (${expected})`);
}
const coveredTokenNames = new Set([
  ...SPOT_CHECKS.map(([name]) => name),
  ...DARK_OVERRIDES.map(([name]) => name),
  ...TOKEN_EXCEPTIONS.map(([name]) => name),
]);
const tokenExports = [...tokensTs.matchAll(/^export const ([A-Z0-9_]+)\s*=/gm)].map((m) => m[1]);
const uncoveredTokens = tokenExports.filter((name) => !coveredTokenNames.has(name));
if (uncoveredTokens.length > 0) {
  failures.push(`tokens.ts: uncovered exports (${uncoveredTokens.join(', ')})`);
} else {
  ok(
    `tokens.ts coverage (${tokenExports.length} exports; ${TOKEN_EXCEPTIONS.length} explicit exceptions)`,
  );
}
ok(`tokens.ts spot-checks (${SPOT_CHECKS.length})`);
for (const [name, expectedHex, why] of DARK_OVERRIDES) {
  const re = new RegExp(`export const ${name} = '([^']+)'`);
  const m = tokensTs.match(re);
  if (!m) {
    failures.push(`tokens.ts: missing export ${name}`);
    continue;
  }
  if (normValue(m[1]) !== normValue(expectedHex)) {
    failures.push(
      `tokens.ts: ${name}=${m[1]} != intentional dark override ${expectedHex} (${why})`,
    );
  }
}
ok(`tokens.ts dark overrides pinned (${DARK_OVERRIDES.length})`);

// Semantic map guard (ADR-036 P2 反转)：wish 必须是紫系，不得回退 amber/blue。
// 紫系 = violet 家族（9a5bc0/8944ab/6b3d99）或 systemPurple 文字档；amber 回退 = 红。
if (
  /COLOR_WISH_START\s*=\s*'#(fbbf24|f59e0b|f5c211|451a03|3b82f6|2563eb|1d4ed8)'/i.test(tokensTs)
) {
  failures.push(
    'tokens.ts: COLOR_WISH_* regressed to amber/blue — wish semantic is violet (ADR-036 P2)',
  );
}
if (!/COLOR_WISH_START\s*=\s*'#(9a5bc0|8944ab)'/i.test(tokensTs)) {
  failures.push('tokens.ts: COLOR_WISH_START must be violet family (ADR-036 P2)');
}
ok('wish=violet semantic guard (ADR-036 P2)');

// ADR-036 P2 补正：实底墨必须与填充可区分——同色叠同色 = 1.0:1 不可读（本轮真实缺陷）。
// 同时锁住「白墨」而不是「紫墨」：wish 实底只有白墨达到 AA（4.53/6.04/7.63）。
{
  const pick = (name) => tokensTs.match(new RegExp(`export const ${name} = '([^']+)'`))?.[1];
  const ink = pick('COLOR_WISH_TEXT');
  const fillEnd = pick('COLOR_WISH_END');
  const fillDarkInk = pick('COLOR_WISH_INK_DARK');
  if (ink && fillEnd && ink.toLowerCase() === fillEnd.toLowerCase()) {
    failures.push(
      `tokens.ts: wish ink (${ink}) equals the fill endpoint — label renders at 1:1 (P2 regression)`,
    );
  }
  if (ink && ink.toLowerCase() !== '#ffffff') {
    failures.push(`tokens.ts: COLOR_WISH_TEXT must be white ink on the violet fill (got ${ink})`);
  }
  if (fillDarkInk && fillDarkInk.toLowerCase() !== '#ffffff') {
    failures.push(`tokens.ts: COLOR_WISH_INK_DARK must be white ink (got ${fillDarkInk})`);
  }
}
ok('wish ink != fill guard (ADR-036 P2 补正)');

// ADR-037：legacy 注入层 primary 必须是 iOS systemBlue 实底档（fill/strong），
// 回退 indigo 家族（#4f6ef7/#3a55ec/...）即红——旧档白字仅 4.28:1，且与 SPA/浮层不同族。
if (/COLOR_PRIMARY_(START|END)\s*=\s*'#(4f6ef7|3a55ec|3e63dd|7e9bf9)'/i.test(tokensTs)) {
  failures.push(
    'tokens.ts: COLOR_PRIMARY_* regressed to indigo — legacy primary is iOS systemBlue (ADR-037)',
  );
}
if (!/COLOR_PRIMARY_START\s*=\s*'#0066cc'/.test(tokensTs)) {
  failures.push('tokens.ts: COLOR_PRIMARY_START must be ios-brand-fill #0066cc (ADR-037)');
}
ok('legacy primary=iOS systemBlue solid pair guard (ADR-037)');

// ADR-037：legacy toast（全站注入）底色改 iOS 反馈实底档；旧 indigo/blue 梯度回退即红。
const toastTs = read('src/libraries/styles/toast-css.ts');
for (const [re, why] of [
  [/linear-gradient\(180deg, #1b7a3d, #0f5c2c\)/, 'success = ios-st-done'],
  [/linear-gradient\(180deg, #c7001c, #8a0014\)/, 'error = ios-danger'],
  [/linear-gradient\(180deg, #0066cc 0%, #0057ad 100%\)/, 'info = ios brand solid pair'],
  [/linear-gradient\(180deg, #0a6fdb 0%, #0060c7 100%\)/, 'loading = ios brand solid dark'],
]) {
  if (!re.test(toastTs)) failures.push(`toast-css.ts: missing iOS palette (${why}, ADR-037)`);
}
if (/(#3a55ec|#2f43cf|#2563eb|#1d4ed8|rgba\(17, 111, 70|rgba\(164, 43, 60)/.test(toastTs)) {
  failures.push('toast-css.ts: pre-iOS toast palette regressed (ADR-037)');
}
ok('toast iOS palette guard (ADR-037)');

// ADR-040：视频浮层（Bilibili/YouTube）与列表徽章的状态色板 = iOS 状态族。
// 旧 slate/amber/green-700/blue-600 调色板回退即红；深卡文字档必须成对存在。
const videoPureTs = read('src/entrypoints/content/ui/video-overlay-pure.ts');
if (!/STATUS_COLORS = \['#69696e', '#8944ab', '#1b7a3d', '#0066cc'\]/.test(videoPureTs)) {
  failures.push(
    'video-overlay-pure.ts: STATUS_COLORS must be the iOS status fill family (ADR-040)',
  );
}
if (/(#4d5870|#b45309|#047857|#2563eb)/.test(videoPureTs)) {
  failures.push('video-overlay-pure.ts: pre-iOS video status palette regressed (ADR-040)');
}
if (!/STATUS_TEXT_COLORS_DARK = \['#98989d', '#bf8be0', '#4cd07d', '#64b5ff'\]/.test(videoPureTs)) {
  failures.push(
    'video-overlay-pure.ts: STATUS_TEXT_COLORS_DARK must be the iOS dark status text tiers (ADR-040)',
  );
}
ok('video overlay iOS status palette guard (ADR-040)');

// ---------- 4. WCAG contrast assertions on key role pairs (ADR-019 D2) ----------
// Fail-closed: only 6-digit hex reaches lum(); anything else is a failure.
function lum(hex) {
  const h = hex.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return NaN;
  const ch = [0, 2, 4].map((i) => {
    let c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(fg, bg) {
  const l1 = lum(fg);
  const l2 = lum(bg);
  if (Number.isNaN(l1) || Number.isNaN(l2)) return NaN;
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
const S = (n) => {
  const v = staticVars.get(n);
  if (!v) failures.push(`contrast module: missing static ${n}`);
  return v;
};
const PAIRS = [
  ['L primary/on-primary', '--umm-static-neutral-00', '--umm-static-brand-600', 4.5],
  ['L on-surface/surface', '--umm-static-neutral-900', '--umm-static-neutral-50', 4.5],
  ['L muted-fg/card', '--umm-static-neutral-600', '--umm-static-neutral-00', 4.5],
  ['L success-text/surface', '--umm-static-green-700', '--umm-static-neutral-50', 4.5],
  ['L warning-text/surface', '--umm-static-amber-700', '--umm-static-neutral-50', 4.5],
  ['L error-text/surface', '--umm-static-red-700', '--umm-static-neutral-50', 4.5],
  ['L info-text/surface', '--umm-static-blue-700', '--umm-static-neutral-50', 4.5],
  ['D primary/on-primary', '--umm-static-brand-400', '--umm-static-neutral-1000', 4.5],
  ['D on-surface/surface', '--umm-static-neutral-100', '--umm-static-neutral-900', 4.5],
  ['D muted-fg/card', '--umm-static-neutral-400', '--umm-static-neutral-850', 4.5],
  ['D success-text/card', '--umm-static-green-300', '--umm-static-neutral-850', 4.5],
  ['D warning-text/card', '--umm-static-amber-300', '--umm-static-neutral-850', 4.5],
  ['D error-text/card', '--umm-static-red-300', '--umm-static-neutral-850', 4.5],
  ['D info-text/card', '--umm-static-blue-300', '--umm-static-neutral-850', 4.5],
  // ADR-020 D1/D2/D3: on-accent flips & deepened light accents & bright-fill ink
  ['L on-accent/brand600', '--umm-static-neutral-00', '--umm-static-brand-600', 4.5],
  ['L on-accent/indigo600', '--umm-static-neutral-00', '--umm-static-indigo-600', 4.5],
  ['L on-accent/rose600', '--umm-static-neutral-00', '--umm-static-rose-600', 4.5],
  ['D on-accent/brand400', '--umm-static-neutral-1000', '--umm-static-brand-400', 4.5],
  ['D on-accent/indigo400', '--umm-static-neutral-1000', '--umm-static-indigo-400', 4.5],
  ['D on-accent/rose400', '--umm-static-neutral-1000', '--umm-static-rose-400', 4.5],
  ['ink/amber500-solid', '--umm-static-neutral-1000', '--umm-static-amber-500', 4.5],
  // Status badge ink (2026-08-30 C1): all four badges carry WHITE ink on
  // AA-dark fills; wish = violet-600→700 gradient (light) / flat violet-700
  // (dark). CIEDE2000 proof: all warm fills are red-adjacent (ΔE 30-41);
  // violet reaches ΔE 42-43 vs red. Deep ink on amber, the v6 gold strip,
  // and warm amber/gold fills are all user-rejected and banned.
  ['L white/violet700-badge', '--umm-static-neutral-00', '--umm-static-violet-700', 4.5],
  ['L white/violet600-badge-top', '--umm-static-neutral-00', '--umm-static-violet-600', 4.5],
  ['L white/red600-badge', '--umm-static-neutral-00', '--umm-static-red-600', 4.5],
  ['D white/red700-badge', '--umm-static-neutral-00', '--umm-static-red-700', 4.5],
  // ADR-036 P2：wish 改紫系后 wish-ink 不再对 amber 填充（amber chips 由 wish-ink 静态值
  // 之外的 UI_COMPONENT fallback 保留；wish 语义对位改为紫系，见下 P2 块）。
  // Gold TEXT tier (ADR-019 D2 / ADR-034 P2): small gold text must clear AA.
  // Light stays gold-800 (iOS star light #b26b00 是 4.20 的图形填充档，不达小字 AA)；
  // dark 并入 iOS systemYellow #ffd60a（web-ui dark star 同值，Vibrancy 面上 ≥9.87）。
  ['L gold-text/white', '--umm-static-gold-800', '--umm-static-neutral-00', 4.5],
  ['D gold-text/vibrancy1', '--umm-static-ios-star-dark', '--umm-static-vibrancy-1', 4.5],
  ['D gold-text/neutral850', '--umm-static-ios-star-dark', '--umm-static-neutral-850', 4.5],
  ['ink/gold500-solid', '--umm-static-neutral-1000', '--umm-static-gold-500', 4.5],
  ['L gold-text/surface', '--umm-static-gold-800', '--umm-static-neutral-50', 4.5],
  ['L muted-fg/white-card', '--umm-static-neutral-550', '--umm-static-neutral-00', 4.5],
  ['D muted-fg/card', '--umm-static-neutral-400', '--umm-static-neutral-850', 4.5],
  ['L ink-white/amber700-btn', '--umm-static-neutral-00', '--umm-static-amber-700', 4.5],
  // macOS Vibrancy dark adoption (STYLEKIT macos-vibrancy / ADR-021)
  ['D link-apple/vibrancy0', '--umm-static-apple-blue', '--umm-static-vibrancy-0', 4.5],
  [
    'D link-apple-bright/vibrancy1',
    '--umm-static-apple-blue-bright',
    '--umm-static-vibrancy-1',
    4.5,
  ],
  ['D white/vibrancy2-btn', '--umm-static-neutral-00', '--umm-static-vibrancy-2', 4.5],
  // NeoDB dark buttons — Primer/Radix desaturated fills x WHITE ink (Wave-F)
  ['D white/neodb-amber-dark', '--umm-static-neutral-00', '--umm-static-neodb-amber-dark', 4.5],
  ['D white/neodb-green-dark', '--umm-static-neutral-00', '--umm-static-neodb-green-dark', 4.5],
  ['D white/neodb-indigo-dark', '--umm-static-neutral-00', '--umm-static-neodb-indigo-dark', 4.5],
  ['D white/neodb-violet-dark', '--umm-static-neutral-00', '--umm-static-neodb-violet-dark', 4.5],
  // ADR-034 P2：Douban 浮层已并入 iOS 语言（design-tokens.css 只引用这组 Tier-1 值）。
  // 实测：15.25 / 8.18 / 5.99 / 5.57 / 5.80 / 5.14 / 6.18 / 7.19 —— 全部 ≥5.14。
  ['L ios-ink/page', '--umm-static-ios-ink', '--umm-static-ios-page', 4.5],
  ['L ios-ink-soft/page', '--umm-static-ios-ink-soft', '--umm-static-ios-page', 4.5],
  ['L ios-muted/surface', '--umm-static-ios-muted', '--umm-static-ios-surface', 4.5],
  ['L white/ios-brand-fill', '--umm-static-neutral-00', '--umm-static-ios-brand-fill', 4.5],
  ['L ios-brand/surface', '--umm-static-ios-brand', '--umm-static-ios-surface', 4.5],
  ['L ios-brand/brand-soft', '--umm-static-ios-brand', '--umm-static-ios-brand-soft', 4.5],
  ['D ios-brand-dark/vibrancy0', '--umm-static-ios-brand-dark', '--umm-static-vibrancy-0', 4.5],
  ['D deep-ink/ios-brand-dark', '--umm-static-neutral-1000', '--umm-static-ios-brand-dark', 4.5],
  // ADR-034 P2（状态/反馈族并入 iOS，web-ui theme.css 同源档）：
  // 亮色落 iOS surface/page；暗色落 Vibrancy panel（ADR-021 表面纪律不变）。
  ['L ios-st-done/surface', '--umm-static-ios-st-done', '--umm-static-ios-surface', 4.5],
  ['L ios-st-done/page', '--umm-static-ios-st-done', '--umm-static-ios-page', 4.5],
  ['L ios-st-wish/surface', '--umm-static-ios-st-wish', '--umm-static-ios-surface', 4.5],
  ['L ios-danger/surface', '--umm-static-ios-danger', '--umm-static-ios-surface', 4.5],
  ['L st-done/success-soft', '--umm-static-ios-st-done', '--umm-static-ios-success-soft', 4.5],
  ['L wish/st-wish-soft', '--umm-static-ios-st-wish', '--umm-static-ios-st-wish-soft', 4.5],
  ['D ios-st-done/vibrancy1', '--umm-static-ios-st-done-dark', '--umm-static-vibrancy-1', 4.5],
  ['D ios-st-wish/vibrancy1', '--umm-static-ios-st-wish-dark', '--umm-static-vibrancy-1', 4.5],
  ['D ios-st-doing/vibrancy1', '--umm-static-ios-st-doing-dark', '--umm-static-vibrancy-1', 4.5],
  ['D ios-danger/vibrancy1', '--umm-static-ios-danger-dark', '--umm-static-vibrancy-1', 4.5],
  [
    'D st-done-dark/success-soft-dark',
    '--umm-static-ios-st-done-dark',
    '--umm-static-ios-success-soft-dark',
    4.5,
  ],
  [
    'D wish-dark/st-wish-soft-dark',
    '--umm-static-ios-st-wish-dark',
    '--umm-static-ios-st-wish-soft-dark',
    4.5,
  ],
  // ADR-036 P2：sehuatang 注入层改 iOS Grouped 表面 + wish 紫系（面板裁决 2026-11-24）。
  // 亮色落 iOS Grouped（page/surface/surface-2），暗色落 Vibrancy panel（ADR-021 保留）。
  ['L overlay-ink/ios-page', '--umm-static-ios-ink', '--umm-static-ios-page', 4.5],
  ['L overlay-ink-soft/ios-surface', '--umm-static-ios-ink-soft', '--umm-static-ios-surface', 4.5],
  ['L overlay-muted/ios-surface', '--umm-static-ios-muted', '--umm-static-ios-surface', 4.5],
  ['L overlay-muted/ios-page', '--umm-static-ios-muted', '--umm-static-ios-page', 4.5],
  ['L overlay-accent/ios-surface', '--umm-static-ios-brand', '--umm-static-ios-surface', 4.5],
  ['L overlay-accent/ios-page', '--umm-static-ios-brand', '--umm-static-ios-page', 4.5],
  ['L wish-violet/ios-surface', '--umm-static-ios-st-wish', '--umm-static-ios-surface', 4.5],
  ['L wish-violet/ios-page', '--umm-static-ios-st-wish', '--umm-static-ios-page', 4.5],
  // ADR-036 P2 补正：实底对位必须测「白墨 × 渐变两端 / 暗色实底」，不是白墨×文字档。
  ['L white/wish-fill-top', '--umm-static-neutral-00', '--umm-static-ios-st-wish-fill-top', 4.5],
  ['L white/wish-fill', '--umm-static-neutral-00', '--umm-static-ios-st-wish-fill', 4.5],
  [
    'D overlay-accent-dark/vibrancy0',
    '--umm-static-ios-brand-dark',
    '--umm-static-vibrancy-0',
    4.5,
  ],
  ['D white/wish-fill-dark', '--umm-static-neutral-00', '--umm-static-ios-st-wish-fill-dark', 4.5],
  // ADR-037：legacy 注入层并入 iOS——primary 实底白字 + 状态文字档落在 iOS 表面。
  // 实测 primary：light fill 5.57 / strong 7.08 / dark fill 4.87；
  // done/none 文字档：白卡 5.39/6.10、page 4.83/5.46、vibrancy-0 8.61/6.03。
  ['L white/primary-fill', '--umm-static-neutral-00', '--umm-static-ios-brand-fill', 4.5],
  ['L white/primary-strong', '--umm-static-neutral-00', '--umm-static-ios-brand-strong', 4.5],
  ['D white/primary-fill-dark', '--umm-static-neutral-00', '--umm-static-ios-brand-fill-dark', 4.5],
  ['L donetext/ios-surface', '--umm-static-ios-st-done', '--umm-static-ios-surface', 4.5],
  ['L donetext/ios-page', '--umm-static-ios-st-done', '--umm-static-ios-page', 4.5],
  ['L nonetext/ios-surface', '--umm-static-ios-danger', '--umm-static-ios-surface', 4.5],
  ['L nonetext/ios-page', '--umm-static-ios-danger', '--umm-static-ios-page', 4.5],
  ['D donetext-dark/vibrancy0', '--umm-static-ios-st-done-dark', '--umm-static-vibrancy-0', 4.5],
  ['D nonetext-dark/vibrancy0', '--umm-static-ios-danger-dark', '--umm-static-vibrancy-0', 4.5],
  // ADR-044：legacy 注入层暗面并入 iOS Grouped——中性文字档落在 page/surface-2/hover 上。
  // 实测：ink-soft 8.73/6.74、muted 4.51/5.22（全部 ≥AA）。
  [
    'D overlay-secondary/ios-surface-2-dark',
    '--umm-static-ios-ink-soft-dark',
    '--umm-static-ios-surface-2-dark',
    4.5,
  ],
  [
    'D overlay-secondary/vibrancy2',
    '--umm-static-ios-ink-soft-dark',
    '--umm-static-vibrancy-2',
    4.5,
  ],
  [
    'D overlay-muted/ios-surface-2-dark',
    '--umm-static-ios-muted-dark',
    '--umm-static-ios-surface-2-dark',
    4.5,
  ],
  ['D overlay-muted/vibrancy0', '--umm-static-ios-muted-dark', '--umm-static-vibrancy-0', 4.5],
];
for (const [label, fgN, bgN, min] of PAIRS) {
  const fg = S(fgN);
  const bg = S(bgN);
  if (!fg || !bg) continue;
  const r = contrast(fg, bg);
  if (r < min) failures.push(`contrast ${label}: ${r.toFixed(2)} < ${min} (${fg} on ${bg})`);
  else console.log(`  ok  contrast ${label}: ${r.toFixed(2)}:1`);
}
ok(`WCAG pair assertions (${PAIRS.length})`);

// ---------- 4b. Status badge ink source guard (2026-08-30 regression lock) ----------
// base.css badge variants must declare their ink token explicitly.
// FINAL design (round-4 matrix C1, user-approved 2026-08-30): wish = VIOLET —
// light = vertical violet-600→700 gradient, dark = flat violet-700, both x
// WHITE ink with the shared translucent-white border. Rationale (CIEDE2000):
// every warm fill (amber/gold) measures ΔE 30-41 vs the red none badge —
// "more similar than different"; violet reaches ΔE 42-43 (Primer
// merged-purple precedent). Supersedes the 2026-08-22 wish=amber decision
// (explicit user override). Banned for wish: warm amber/gold fills (ΔE-proven
// red-adjacent), deep ink text (rejected twice), the v6 90deg gold strip
// (family-breaking). none = RED (既定设计，锁死不可改).
const baseCssRaw = read('src/scenario/douban/styles/base.css');
// Strip comments BEFORE matching: a `}` inside a comment would truncate the
// [^}]* block capture, and comment text must never satisfy/trip a guard.
const baseCss = baseCssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const wishBlocks = [...baseCss.matchAll(/\.umm-status--wish\s*\{([^}]*)\}/gs)].map((m) => m[1]);
if (wishBlocks.length === 0) {
  failures.push('base.css: .umm-status--wish rule missing');
} else {
  const lightWish = wishBlocks.find(
    (b) =>
      /linear-gradient\(\s*180deg,\s*var\(--umm-static-violet-600\)/.test(b) &&
      /var\(--umm-static-violet-700\)/.test(b),
  );
  const darkWish = wishBlocks.find(
    (b) => /background:\s*var\(--umm-static-violet-700\)/.test(b) && !/linear-gradient/.test(b),
  );
  if (!lightWish || !/color:\s*var\(--umm-static-neutral-00\)/.test(lightWish)) {
    failures.push(
      'base.css: light .umm-status--wish must be vertical violet-600→700 gradient x WHITE ink (round-4 C1)',
    );
  }
  if (!darkWish || !/color:\s*var\(--umm-static-neutral-00\)/.test(darkWish)) {
    failures.push(
      'base.css: dark .umm-status--wish must be flat violet-700 x WHITE ink (dark family flat-solid convention)',
    );
  }
  if (wishBlocks.some((b) => /var\(--umm-static-(amber|gold)-/.test(b))) {
    failures.push(
      'base.css: .umm-status--wish must NOT use warm amber/gold fills (CIEDE2000-proven red-adjacent, user-rejected x3)',
    );
  }
  if (wishBlocks.some((b) => /90deg|var\(--umm-static-wish-ink-dark\)/.test(b))) {
    failures.push(
      'base.css: .umm-status--wish must NOT use the v6 90deg gold strip (user-rejected as family-breaking)',
    );
  }
  if (
    wishBlocks.some((b) =>
      /color:\s*var\(--umm-static-wish-ink\)|color:\s*var\(--umm-static-neutral-1000\)/.test(b),
    )
  ) {
    failures.push(
      'base.css: .umm-status--wish must NOT use deep ink text (user-rejected as 墨色-blends-with-fill)',
    );
  }
}
const noneBlocks = [...baseCss.matchAll(/\.umm-status--none\s*\{([^}]*)\}/gs)];
const redNoneLight = noneBlocks.some((m) =>
  /background:\s*linear-gradient\([^)]*var\(--umm-static-red-600\)/.test(m[1]),
);
const redNoneDark = noneBlocks.some((m) => /background:\s*var\(--umm-static-red-700\)/.test(m[1]));
if (noneBlocks.length === 0 || !redNoneLight || !redNoneDark) {
  failures.push(
    'base.css: .umm-status--none MUST stay red (light red-gradient / dark red-700) — 既定设计，禁止改动',
  );
}
for (const variant of ['done', 'none', 'wish', 'doing']) {
  const blocks = [
    ...baseCss.matchAll(new RegExp(`\\.umm-status--${variant}\\s*\\{([^}]*)\\}`, 'gs')),
  ].map((m) => m[1]);
  if (
    blocks.length === 0 ||
    blocks.some((b) => !/color:\s*var\(--umm-static-neutral-00\)/.test(b))
  ) {
    failures.push(
      `base.css: every .umm-status--${variant} block (light AND dark) must declare white ink explicitly (ink discipline)`,
    );
  }
}
ok('status badge ink source guards');

// Status chip theme adaptation (2026-08-29 sweep): series doing chip must keep
// its dark-theme override (translucent dark-amber fill x amber-300 ink) —
// a static light fill without a dark counterpart is the adaptation regression.
const seriesCss = read('src/scenario/douban/styles/series.css');
if (
  !/\.umm-series-status--doing\s*\{[^}]*\}/s.test(seriesCss) ||
  !/:host\(\.umm-theme--dark\)\s*\.umm-series-status--doing\s*\{[^}]*color:\s*var\(--umm-static-amber-300\)/s.test(
    seriesCss,
  )
) {
  failures.push(
    'series.css: .umm-series-status--doing must keep a dark-theme override with amber-300 ink',
  );
}
ok('series status chip dark-adaptation guard');

// Colored-TEXT tier guards (ADR-019 D2, 2026-08-29): light colored small text
// needs the 700+ ramp. gold-500/600/700 on white measure 2.70/3.22/4.18 — the
// shared rating badge must use the dedicated --umm-rating-gold-text token.
if (!/--umm-rating-gold-text:\s*var\(--umm-static-gold-800\)/.test(designTokens)) {
  failures.push('design-tokens.css: light --umm-rating-gold-text must be gold-800 (D2 text tier)');
}
if (!/--umm-rating-gold-text:\s*var\(--umm-static-ios-star-dark\)/.test(designTokens)) {
  failures.push(
    'design-tokens.css: dark --umm-rating-gold-text must be ios-star-dark (ADR-034 P2 text tier)',
  );
}
for (const m of baseCss.matchAll(/\.umm-rating-score\.umm-rating--gold-\w+\s*\{([^}]*)\}/g)) {
  if (!/color:\s*var\(--umm-rating-gold-text\)/.test(m[1])) {
    failures.push(
      'base.css: rating gold text classes must use var(--umm-rating-gold-text) (gold-500/600/700 fail AA on white)',
    );
    break;
  }
}
const personageCss = read('src/scenario/douban/styles/personage.css');
const personageLight = personageCss.match(/:host\s*\{([^}]*)\}/s);
if (
  personageLight &&
  /--umm-rating-score:\s*var\(--umm-static-gold-(4|5|6)00\)/.test(personageLight[1])
) {
  failures.push(
    'personage.css: light --umm-rating-score must be gold-800 (gold-500 measures 2.70:1 on white)',
  );
}
ok('colored-text tier guards (D2)');

// ---------- ADR-034 P4: overlay geometry/typography iOS-scale ratchet ----------
// All page CSS in scenario/douban/styles must keep border-radius and font-size
// on the iOS scale: radius = micro 2/4/6/8 + control/popover/panel 10/12/16 +
// capsule 999/9999（或 var()/50%）；font = web-ui 桌面刻度 11-24 + 图标字形 28 +
// 展示位 48，或 var(--umm-font-*)。fluid（clamp/calc/rem）字号一律违规（D3 固定刻度）。
const ALLOWED_RADII = new Set([
  '2px',
  '4px',
  '6px',
  '8px',
  '10px',
  '12px',
  '16px',
  '999px',
  '9999px',
]);
const ALLOWED_FONTS = new Set([
  '11px',
  '12px',
  '13px',
  '14px',
  '16px',
  '20px',
  '24px',
  '28px',
  '48px',
]);
const overlayCssDir = path.join(root, 'src/scenario/douban/styles');
const overlayCssFiles = fs
  .readdirSync(overlayCssDir)
  .filter((n) => n.endsWith('.css'))
  .sort();
let ratchetDecls = 0;
for (const name of overlayCssFiles) {
  const css = read(`src/scenario/douban/styles/${name}`).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/border-radius:\s*([^;]+);/g)) {
    ratchetDecls++;
    const v = m[1].trim();
    if (v.startsWith('var(') || v.endsWith('%') || v === 'inherit' || v === '0') continue;
    if (!ALLOWED_RADII.has(v)) {
      failures.push(
        `${name}: border-radius ${v} is off the iOS scale (allowed: 2/4/6/8/10/12/16/999/9999 or var()/%)`,
      );
    }
  }
  for (const m of css.matchAll(/font-size:\s*([^;]+);/g)) {
    ratchetDecls++;
    const v = m[1].trim();
    if (v.startsWith('var(') || v.endsWith('%') || v === 'inherit') continue;
    if (v.endsWith('rem') || v.startsWith('clamp(') || v.startsWith('calc(')) {
      failures.push(
        `${name}: fluid font-size ${v} banned by ADR-034 D3 (use var(--umm-font-*) or fixed px)`,
      );
    } else if (!ALLOWED_FONTS.has(v)) {
      failures.push(
        `${name}: font-size ${v} is off the iOS scale (allowed: 11/12/13/14/16/20/24/28/48 or var())`,
      );
    }
  }
}
if (overlayCssFiles.length === 0 || ratchetDecls === 0) {
  failures.push('overlay geometry ratchet matched nothing (styles dir empty or regex drift)');
}
ok(
  `overlay geometry/typography iOS ratchet (${ratchetDecls} decls, ${overlayCssFiles.length} files)`,
);

// ---------- 4. --umm-* light/dark key symmetry (global.ts overlay tiers) ----------
const globalTs = read('src/entrypoints/content/styles/global.ts');
const symmetry = checkUmmSymmetry(globalTs);
for (const f of symmetry.failures) failures.push(f);
ok(`--umm-* light/dark key symmetry (${symmetry.pairs} pairs)`);

// ---------- result ----------
if (failures.length) {
  console.error(`\n✗ ds:check FAILED (${failures.length})`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('\n✓ ds:check passed — token tiers aligned');
