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
// ADR-064：过渡时长（--umm-dur-*）与主题无关——深色不需要更慢/更快的动效，
// 因此在 THEME_VARS 里定义一次即可，不要求 THEME_VARS_DARK 成对出现。
// ADR-065：缓动曲线（--umm-ease-*）同理——深色不改手感，只改颜色/阴影。
const THEME_INVARIANT_UMM = new Set([
  '--umm-ink-on-fill',
  '--umm-dur-fast',
  '--umm-dur-base',
  '--umm-dur-slow',
  '--umm-dur-slower',
  '--umm-ease-standard',
  '--umm-ease-emphasized',
  '--umm-ease-out-soft',
  '--umm-ease-spring',
]);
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

// ---------- 大屏密度档完整性（ADR-046 D1）----------
// theme.css 的 1920/2560/3200 三档必须与基准 :root 定义**同一组**排版/控件角色。
// 少了某角色 = 该角色在 1080p+ 停止缩放（文档写死规则、e2e 只覆盖已列的几档，
// 新增角色漏抄没有任何静态信号）。
// 只收「随档位缩放」的角色：字号档与控件尺寸。`--ui-control-line` 是**控件描边颜色**
// （geometric 无关），颜色档由暗色翻转覆盖，不该在每档重复——所以不在此集合。
const DENSITY_ROLE_RE = /--ui-(?:font-size-[a-z0-9-]+|control-(?:sm|md))(?=\s*:)/g;
const roleSet = (body) => new Set([...body.matchAll(DENSITY_ROLE_RE)].map((m) => m[0]));
const DENSITY_TIER_WIDTHS = [1920, 2560, 3200];
/** 从 css[start] 的首个 `{` 起取配对块内文；无 `{` 返回 null。 */
function braceBlock(css, start) {
  const open = css.indexOf('{', start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return null;
}
/**
 * 纯函数：返回失败信息（空数组 = 通过）与档位统计。自检与主流程共用。
 * 基准档 = 首个 `@media (min-width: …)` 之前的 `:root` 块（含 --ui-font-size-*）。
 */
function checkDensityTiers(themeCss, expectedWidths = DENSITY_TIER_WIDTHS) {
  const out = [];
  const firstTier = themeCss.search(/@media\s*\(min-width:/);
  const basePart = firstTier < 0 ? themeCss : themeCss.slice(0, firstTier);
  let base = new Set();
  for (let i = basePart.indexOf(':root'); i >= 0; i = basePart.indexOf(':root', i + 1)) {
    const body = braceBlock(basePart, i);
    if (body && body.includes('--ui-font-size-')) base = new Set([...base, ...roleSet(body)]);
  }
  if (base.size === 0) {
    out.push('theme.css: failed to parse base :root typography roles for density check');
    return { failures: out, tiers: 0, roles: 0 };
  }
  const tiers = [];
  for (const m of themeCss.matchAll(/@media\s*\(min-width:\s*(\d+)px\)/g)) {
    const body = braceBlock(themeCss, m.index + m[0].length);
    if (!body || !body.includes('--ui-font-size-')) continue;
    tiers.push({ width: Number(m[1]), roles: roleSet(body) });
  }
  if (tiers.length === 0) {
    out.push('theme.css: no @media (min-width) tier overrides themed typography');
    return { failures: out, tiers: 0, roles: base.size };
  }
  const expected = [...expectedWidths].sort((a, b) => a - b);
  const actual = tiers.map((tier) => tier.width).sort((a, b) => a - b);
  const missingTiers = expected.filter((width) => !actual.includes(width));
  const extraTiers = actual.filter((width) => !expected.includes(width));
  const duplicateTiers = actual.filter((width, index) => index > 0 && actual[index - 1] === width);
  if (missingTiers.length > 0)
    out.push(
      `theme.css: missing density tier(s) ${missingTiers.join(',')}px (expected ${expected.join('/')})`,
    );
  if (extraTiers.length > 0)
    out.push(
      `theme.css: unexpected density tier(s) ${extraTiers.join(',')}px (expected ${expected.join('/')})`,
    );
  if (duplicateTiers.length > 0)
    out.push(`theme.css: duplicate density tier(s) ${[...new Set(duplicateTiers)].join(',')}px`);
  for (const tier of tiers) {
    for (const role of base)
      if (!tier.roles.has(role))
        out.push(
          `theme.css: ${tier.width}px tier missing ${role} — that role stops scaling above 1080p`,
        );
    for (const role of tier.roles)
      if (!base.has(role))
        out.push(`theme.css: ${tier.width}px tier defines ${role} with no base :root value`);
  }
  return { failures: out, tiers: tiers.length, roles: base.size };
}

// ---------- web app 排版必须走角色令牌（ADR-046 D2）----------
// 文档规则「禁止写死 px」原先只由 8 分钟的 web:e2e 密度矩阵兜底；这里做成静态门禁：
// font-size 只接受 var(--ui-font-size-*)（keyword/百分比除外），否则红。
const TYPO_ALLOWED = /^(?:var\(--ui-font-size-[a-z0-9-]+\)|inherit|unset|revert|100%|1em)$/;
/** 纯函数：files = [{ name, css }]，返回失败信息与声明数。 */
function checkAppTypography(files) {
  const out = [];
  let decls = 0;
  for (const { name, css } of files) {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of stripped.matchAll(/font-size:\s*([^;{}]+)/g)) {
      decls++;
      const value = m[1].trim();
      if (TYPO_ALLOWED.test(value)) continue;
      out.push(`${name}: font-size ${value} must use var(--ui-font-size-*) (ADR-046 D2)`);
    }
  }
  if (decls === 0) out.push('apps/web typography check matched nothing (glob or regex drift)');
  return { failures: out, decls };
}

// ---------- 原语里的排版字面量（ADR-048 D2）----------
// CSS 守卫看不到 Vue 模板/脚本里的 Tailwind 任意值：`text-[15px]` 既不在 iOS 刻度上，
// 又会在 1080p+ 停止缩放（Rating 的星形字形就是这样漂的）。这里按**类名**再守一层：
// 字号必须用 `text-ui-*` 角色类或 `text-[var(--ui-font-size-*)]`，禁止 `text-[<数字>px]`。
const TYPO_ARBITRARY = /\btext-\[\d+(?:\.\d+)?(?:px|rem)\]/g;
/** 纯函数：files = [{ name, source }]（.vue/.ts 原文），返回失败信息与命中数。 */
function checkVueTypography(files) {
  const out = [];
  let literals = 0;
  for (const { name, source } of files) {
    for (const m of source.matchAll(TYPO_ARBITRARY)) {
      literals++;
      out.push(`${name}: class ${m[0]} — 字号必须走 text-ui-* 角色类（ADR-048 D2）`);
    }
  }
  if (files.length === 0) out.push('vue typography check matched no files (glob drift)');
  return { failures: out, literals };
}

/**
 * Role typography already owns line-height per density tier. Fixed `leading-*`
 * utilities pin it to a px value and collapse the role to 1.0 at 4K (ADR-095).
 * `leading-none` is allowed for icon-only glyphs; every other scale is banned.
 */
function checkRoleLineHeight(files) {
  const out = [];
  let matches = 0;
  for (const { name, source } of files) {
    for (const m of source.matchAll(/class="[^"]*"/g)) {
      const classes = m[0];
      if (!/\btext-ui-[a-z0-9-]+\b/.test(classes)) continue;
      const fixed = classes.match(/\bleading-(?!none\b)[a-z0-9-]+/g) ?? [];
      for (const utility of fixed) {
        matches++;
        out.push(`${name}: ${utility} overrides role line-height — remove it (ADR-095)`);
      }
    }
  }
  if (files.length === 0) out.push('role line-height check matched no files (glob drift)');
  return { failures: out, matches };
}

// ---------- 扩展 SPA 层的流式字号禁令（ADR-054）----------
// 覆盖缺口：原先只有 `scenario/douban/styles` 受 fluid 禁令保护，SPA（libraries/styles）
// 的 clamp 刻度一直在漏。2026-12-01 清掉最后一批（21 个流式令牌 + 7 个零引用工具类）后
// 立**零基线棘轮**：SPA 层再出现 clamp/vw 字号、`.umm-font-*` 工具类或 `--umm-font-*-size`
// 令牌，一律失败（字号只能走 `text-ui-*` 角色类 / `--ui-font-size-*`）。
function checkSpaFluidTypography(cssFiles) {
  const out = [];
  let decls = 0;
  const legacyClass = /\.umm-font-(?:display|h1|h2|h3|body|caption|mono)\b/g;
  const legacyToken = /--umm-font-(?:display|h1|h2|h3|body|caption|mono)-size\s*:/g;
  for (const { name, css } of cssFiles) {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of stripped.matchAll(/font-size:\s*([^;{}]+)/g)) {
      decls++;
      const value = m[1].trim();
      if (/clamp\(|vw\b|vmin\b|vmax\b/.test(value)) {
        out.push(
          `${name}: fluid font-size ${value} banned by ADR-054 (use text-ui-* / --ui-font-size-*)`,
        );
      }
    }
    for (const m of stripped.matchAll(legacyClass)) {
      out.push(`${name}: legacy ${m[0]} utility banned by ADR-054 (use text-ui-*)`);
    }
    for (const m of stripped.matchAll(legacyToken)) {
      out.push(`${name}: legacy ${m[0].replace(/\s*:$/, '')} token banned by ADR-054`);
    }
  }
  if (cssFiles.length === 0) out.push('spa fluid typography check matched no files (glob drift)');
  return { failures: out, decls };
}

// ---------- 扩展 SPA 层的 shadcn 动画工具类禁令（ADR-060）----------
// 背景：SPA 早期沿用 shadcn 的 `.animate-in/.animate-out/.fade-in-*/.zoom-*/.slide-in-from-*`
// 工具类与它们的 `--animate-*` 主题变量、`@keyframes umm-enter/umm-exit`，以及「三级文字色」
// `.text-{primary,secondary,tertiary}-content`。迁到 `Ui*` 原语后这些**全部零引用**（实测
// class 命中 0），2026-12-01 整块删除并立零基线棘轮：动效只能走 Vue `<Transition>` +
// `--ui-dur-*`/`--ui-ease-*`，文字层级只能走 `text-ui-ink / -soft / -muted`。
const SPA_BANNED_PATTERNS = [
  { re: /\.(?:animate-(?:in|out))(?![\w-])/g, why: 'shadcn 动画工具类（改用 <Transition>）' },
  {
    re: /\.(?:fade|zoom|slide)-(?:in|out)(?:-[a-z0-9]+)?(?![\w-])/g,
    why: 'shadcn 动画工具类（改用 <Transition>）',
  },
  {
    re: /--animate-(?:in|out|fade-in|slide-up|scale-in|accordion-(?:down|up))\s*:/g,
    why: 'shadcn 动画主题变量（ADR-060）',
  },
  { re: /@keyframes\s+(?:umm-enter|umm-exit)\b/g, why: 'shadcn 动画帧（ADR-060）' },
  {
    re: /\.text-(?:primary|secondary|tertiary)-content(?![\w-])/g,
    why: '旧三级文字色类（改用 text-ui-ink/-soft/-muted）',
  },
  {
    re: /\.bg-brand-gradient(?![\w-])/g,
    why: '旧品牌渐变工具类（改用 UiButton variant="primary"）',
  },
];
function checkSpaLegacyAnimationUtilities(cssFiles) {
  const out = [];
  let decls = 0;
  for (const { name, css } of cssFiles) {
    // 去掉注释：ADR 说明里会引用这些类名
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    decls += [...stripped.matchAll(/\.[a-zA-Z][^{},]*\{/g)].length;
    for (const { re, why } of SPA_BANNED_PATTERNS) {
      for (const hit of stripped.matchAll(re)) {
        out.push(`${name}: ${hit[0].replace(/\s*:$/, '')} banned by ADR-060 → ${why}`);
      }
    }
  }
  if (cssFiles.length === 0) out.push('spa legacy animation check matched no files (glob drift)');
  return { failures: out, decls };
}

// ---------- 旧式 `rgba(r, g, b, a)` 语法禁令（ADR-061）----------
// 背景：注入层与 SPA 的样式里曾有 260 处四参 `rgba()`（CSS Color 3 语法）。仓库自 2026-11 起统一
// 用 space-separated 形式（`rgb(0 0 0 / 8%)`，见 web-ui 令牌），二者计算值相同但混用会让
// 「颜色写法」再次分叉。2026-12-01 一次性转换完成并立零基线棘轮。
// 注释里的说明文字不算（文档会引用旧语法作为历史），因此先剥离 `/* */` 与 `//` 注释。
const LEGACY_RGBA_RE = /rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,/g;
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}
function checkLegacyRgba(entries) {
  const out = [];
  let scanned = 0;
  for (const { name, text } of entries) {
    scanned++;
    const stripped = stripComments(text);
    for (const m of stripped.matchAll(LEGACY_RGBA_RE)) {
      out.push(`${name}: legacy rgba(r, g, b, a) banned by ADR-061 → rgb(r g b / a)`);
      if (m) break; // 每个文件报一次即可（一次转换会带出整片）
    }
  }
  if (entries.length === 0) out.push('legacy rgba check matched no files (glob drift)');
  return { failures: out, scanned };
}

// ---------- 断点必须取自 13 档阶梯（ADR-083）----------
// 现状（ADR-083 之前）：`breakpoints.css` 与 `style.css` 都把阶梯定义成
// 320/375/480/640/768/1024/1280/1536/1920/2560/3200（+ 注入层超宽 3840/5120），
// 但实际代码里还有 1440px（4 个文件）与 1400px（1 个文件）这类**阶梯外的临时断点**——
// 它们既不属于阶梯、又让「同一页在不同文件里于不同宽度跳变」。
//
// 规则：任何 `@media (min-width|max-width: Npx)` 的 N 必须在阶梯内。
const BREAKPOINT_STEPS = [320, 375, 480, 640, 768, 1024, 1280, 1536, 1920, 2560, 3200, 3840, 5120];
/*
 * 允许 `max-width: <step - 1>`：CSS 里表达「小于某一档」只能用 `max-width: N-1`（如 374 / 767），
 * 这与阶梯是同一回事 —— 不是新断点。
 * 容器查询（`@container … (max-width: …)`）走另一条轴（ADR-070 组件宽度），本规则不涉及。
 */
const BREAKPOINT_LADDER = new Set([0, ...BREAKPOINT_STEPS, ...BREAKPOINT_STEPS.map((v) => v - 1)]);

/** 纯函数：找出阶梯外的断点（返回逐条说明）。 */
function checkBreakpointLadder(entries) {
  const failures = [];
  let scanned = 0;
  for (const entry of entries) {
    const text = String(entry.text ?? entry.css ?? '');
    // 先剥注释（**保留行号**：把注释内容换成空格但保留换行），避免被文档里的示例骗到
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));
    const lines = stripped.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (!line.includes('@media')) return; // 只扫视口断点；`@container` 属组件宽度（ADR-070）
      for (const match of line.matchAll(/\(\s*(?:min|max)-width:\s*(\d+)px\s*\)/g)) {
        scanned += 1;
        const value = Number(match[1]);
        if (!BREAKPOINT_LADDER.has(value)) {
          failures.push(
            `${entry.name}:${index + 1} 阶梯外断点 ${value}px —— 只用 13 档阶梯` +
              `（320/375/480/640/768/1024/1280/1536/1920/2560/3200）+ 注入层超宽 3840/5120；` +
              `就近归档，不要新增临时断点`,
          );
        }
      }
    });
  }
  return { failures, scanned };
}

// ---------- 禁止 JS 侧断点判定（ADR-080）----------
// 布局响应式必须由 CSS 拥有（ADR-026/ADR-070：13 档断点是唯一事实源，组件内用容器查询）。
// JS 里做 `innerWidth < 768` 这类判定会把断点搬进运行时：SSR/测试/JSDOM 下 innerWidth 为 0，
// 且与 CSS 断点在缩放/多显示器下不同步。
//
// 允许：几何计算（`rect.left > globalThis.innerWidth`，右边不是字面量）
//       媒体特性查询（`prefers-color-scheme` / `prefers-reduced-motion` / `prefers-contrast`）
// 禁止：`innerWidth/innerHeight` 与 ≥320 的数字字面量比较；`matchMedia('(min-width: …)')`
const VIEWPORT_LITERAL_RE =
  /\b(?:window\.|globalThis\.)?(?:innerWidth|innerHeight)\s*[<>]=?\s*(\d{2,4})\b|\b(\d{2,4})\s*[<>]=?\s*(?:window\.|globalThis\.)?(?:innerWidth|innerHeight)\b/g;
const LAYOUT_MEDIA_QUERY_RE = /matchMedia\(\s*['"`]\(\s*(?:min|max)-width/g;

/** 纯函数：找出 JS 侧的断点判定（返回逐条说明）。 */
function checkJsBreakpoints(entries) {
  const failures = [];
  let scanned = 0;
  for (const entry of entries) {
    const lines = String(entry.text ?? '').split(/\r?\n/);
    lines.forEach((line, index) => {
      // 跳过注释行，避免文档/示例被误判
      if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) return;
      scanned += 1;
      for (const match of line.matchAll(VIEWPORT_LITERAL_RE)) {
        const literal = Number(match[1] ?? match[2]);
        if (!Number.isFinite(literal) || literal < 320) continue;
        failures.push(
          `${entry.name}:${index + 1} 视口字面量断点（${match[0].trim()}）—— 布局响应式交给 CSS` +
            `（13 档断点 + 容器查询，ADR-026/070）；JS 只在几何计算里读 innerWidth`,
        );
      }
      if (LAYOUT_MEDIA_QUERY_RE.test(line)) {
        failures.push(
          `${entry.name}:${index + 1} JS 里的 (min|max)-width 媒体查询 —— ` +
            `断点判定应在 CSS（ADR-080）；媒体特性查询（prefers-*）不受此限`,
        );
      }
    });
  }
  return { failures, scanned };
}

// ---------- 自定义属性「同值重复声明」（ADR-077）----------
// 背景：`style.css` 里 `--breakpoint-*` 13 个值在 @theme 与 @layer base 各写一遍，
// 另一批（`--warning`/`--chart-2`/`--umm-color-surface` …）在 `.dark` 块里重复了与亮色相同的值。
// 这些重复**不改任何计算值**，只会让「改一处」变成「要记得改两处」。
//
// 规则：同一文件内，同一个 `--prop` 声明 ≥2 次且**值完全相同** → 失败（不同值 = 主题/密度覆盖，合法）。
/*
 * ADR-078：范围从 style.css 扩到**全部 CSS**（54 个文件）。判据不变：同文件内同一 `--prop` 声明
 * ≥2 次且值完全相同 → 失败；不同值（主题/密度覆盖）放行。
 */
const DUP_TOKEN_DIRS = [
  path.join(root, 'src'),
  path.join(root, '../../packages/web-ui/src'),
  path.join(root, '../../apps/web/src'),
];

function checkDuplicateTokenDeclarations(entries) {
  const failures = [];
  let scanned = 0;
  for (const entry of entries) {
    const css = (entry.css ?? entry.text ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const byName = new Map();
    for (const match of css.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/g)) {
      const name = match[1];
      const value = match[2].trim();
      scanned += 1;
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(value);
    }
    for (const [name, values] of byName) {
      if (values.length < 2) continue;
      if (new Set(values).size !== 1) continue;
      failures.push(
        `${entry.name}: ${name} 声明了 ${values.length} 次且值相同（${values[0]}）—— ` +
          `同值重复不改计算值，只会制造「改一处忘另一处」；主题/密度覆盖请用不同值`,
      );
    }
  }
  return { failures, scanned };
}

// ---------- SPA 禁用「裸像素/色值的 Tailwind 任意值」（ADR-076）----------
// 背景：Tailwind 的任意值（`max-w-[1920px]`、`min-h-[60px]`、`rounded-[8px]`）能绕开设计系统——
// 同一个「壳宽」在 main 与 footer 各写一遍、跨 4 档共 8 处；`rounded-[8px]` 更是绕开了
// --ui-radius-* 的三档刻度（10/12/16）。
//
// 规则：任意值里出现 **px/rem/em 长度**或**颜色字面量**时，必须写成 `var(--…)`
// （例如 `max-w-[var(--ui-shell-max)]`）。纯布局模板不受影响（`grid-cols-[auto_1fr]`、
// `minmax(0,1fr)` 之类不含长度单位与颜色，放行）。
const ARBITRARY_VALUE_RE = /\b[a-z-]+-\[([^\]]+)\]/g;
const RAW_LENGTH_OR_COLOR_RE =
  /(?:^|[^\w-])\d*\.?\d+(?:px|rem|em)\b|#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;

/** 纯函数：找出「任意值里写死长度/颜色」的位置（逐条报告）。 */
function checkSpaArbitraryValues(entries) {
  const failures = [];
  let scanned = 0;
  for (const entry of entries) {
    const text = entry.text ?? entry.css ?? '';
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const match of line.matchAll(ARBITRARY_VALUE_RE)) {
        scanned += 1;
        const value = match[1];
        if (value.includes('var(--')) continue;
        if (!RAW_LENGTH_OR_COLOR_RE.test(value)) continue;
        failures.push(
          `${entry.name}:${index + 1} ${match[0]} —— 任意值里写死长度/色值会绕开设计令牌；` +
            `请改用 var(--…)、标准刻度（如 min-h-15）或令牌工具类（如 rounded-control）`,
        );
      }
    });
  }
  return { failures, scanned };
}

// ---------- 抽屉内组件禁用视口断点（ADR-070）----------
// 背景（ADR-068 的真实 bug）：`.mv-season-row` 只存在于抽屉里，却用 `@media (max-width:480px)`
// 切紧凑布局。抽屉宽度与视口无关（560px 上限、内容盒≈512px），1440px 桌面下这条断点永不命中，
// 于是 6 列固定轨道把按钮压成 50px，且被 axe 判 target-size(serious)。
//
// 规则：这些「只在抽屉/浮层里渲染」的组件前缀，禁止出现在 `@media (max-width: …)` 里，
// 必须改用 `@container mv-drawer (max-width: …)`。判据简单到不需要解析 CSS 语义，也不会误报：
// 列表本身就是契约的一部分——新增抽屉内组件时把前缀加进来。
const DRAWER_SCOPED_CLASS_PREFIXES = [
  'mv-season-', // 季编辑行/特殊季标签（TvSeasonsEditor）
  'mv-episode-', // 分集编辑行/分页（TvEpisodesEditor）
  'tv-series-', // 剧集层级浏览（季/集海报墙）
];
/*
 * 刻意**不**包含 `.mv-drawer` 自身与 `.mv-drawer-actions`：抽屉在 ≤720px 视口会变成全宽
 * （`width: 100vw` + 更小内边距），这是「容器自身的尺寸」——容器查询没法查询自己，只能按视口。
 * 规则针对的是**抽屉内部的组件**：它们的可用宽度由抽屉决定，与视口无关。
 */

/** 纯函数：找出「在 max-width 媒体查询里使用抽屉内组件选择器」的违规（逐块报告）。 */
function checkDrawerScopedMediaQueries(cssFiles) {
  const failures = [];
  let scanned = 0;
  for (const entry of cssFiles) {
    const name = entry.name;
    const css = (entry.css ?? entry.text ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    // 逐个媒体查询块扫描（括号计数），块外内容不看
    const re = /@media\s*\(([^)]*)\)\s*\{/g;
    let match;
    while ((match = re.exec(css)) !== null) {
      const condition = match[1];
      if (!/max-width|width\s*<=/.test(condition)) continue;
      // 找块结束（配平花括号）
      let depth = 1;
      let index = re.lastIndex;
      while (index < css.length && depth > 0) {
        if (css[index] === '{') depth += 1;
        else if (css[index] === '}') depth -= 1;
        index += 1;
      }
      const block = css.slice(re.lastIndex, index - 1);
      scanned += 1;
      for (const prefix of DRAWER_SCOPED_CLASS_PREFIXES) {
        if (new RegExp(`\\.${prefix}[a-z0-9-]*`).test(block)) {
          failures.push(
            `${name}: @media (${condition}) 里出现抽屉内组件选择器 .${prefix}* —— ` +
              `抽屉宽度与视口无关，请改用 @container mv-drawer (max-width: …)（ADR-070）`,
          );
        }
      }
    }
  }
  if (scanned === 0 && cssFiles.length === 0)
    failures.push('drawer media 检查没有匹配到文件（glob 漂移）');
  return { failures, scanned };
}

// ---------- 浮层阴影令牌化棘轮（ADR-063）----------
// 背景：注入浮层的卡片/磁贴阴影曾在 19 个页面样式里逐处写死，并且每处还要再写一遍
// `:host(.umm-theme--dark)` 覆盖。2026-12-01 把 4 个语义（card / card-hover / tile / tile-hover）
// 收成 `--umm-shadow-*`，删掉 17 条 dark 覆盖规则；剩余一次性阴影按 `scripts/overlay-shadow-baseline.json`
// 记基线，只可下降不可上升。
function countLiteralShadows(cssFiles) {
  let count = 0;
  const perFile = [];
  for (const entry of cssFiles) {
    const name = entry.name;
    // 调用方可能传 `css:`（真实文件映射）或 `text:`（自检语料），两者都接受
    const css = entry.css ?? entry.text ?? '';
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    let n = 0;
    for (const m of stripped.matchAll(/box-shadow:\s*([^;{}]+);/g)) {
      const value = m[1];
      // 逐「颜色字面量」计数：`var(--x), 0 4px rgb(...)` 这种混写也要计入，
      // 否则「令牌 + 手写阴影」会从棘轮缝里漏过去（bite 时实测过）。
      const literals = [...value.matchAll(/rgb\(|#[0-9a-fA-F]{3,8}\b/g)].length;
      n += literals;
    }
    if (n > 0) {
      count += n;
      perFile.push(`${name} (${n})`);
    }
  }
  return { count, perFile };
}
function checkOverlayShadowBaseline(cssFiles, baseline) {
  const { count, perFile } = countLiteralShadows(cssFiles);
  const out = [];
  if (cssFiles.length === 0)
    out.push('overlay shadow baseline check matched no files (glob drift)');
  if (count > baseline)
    out.push(
      `overlay box-shadow 字面量 ${count} 处，超过基线 ${baseline}：新增阴影请用 var(--umm-shadow-*) ` +
        `（或 color-mix 到 Tier-1 令牌），确认后再下调 scripts/overlay-shadow-baseline.json`,
    );
  return { failures: out, count, baseline, perFile };
}

// ---------- 过渡时长令牌化棘轮（ADR-064）----------
// 背景：注入层 + SPA 的 `transition` 里曾有 0.15s/0.2s/0.25s/0.3s 共 316 处散写（46 文件）。
// 2026-12-01 收成 4 档 `--umm-dur-*`（150/200/250/300ms，三层同值），剩余一次性时长（0.5s/0.38s…）
// 走基线棘轮，只可下降不可上升。
function countLiteralDurations(entries) {
  let count = 0;
  for (const entry of entries) {
    const css = entry.css ?? entry.text ?? '';
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of stripped.matchAll(/transition(?:-duration)?:\s*([^;{}]+);/g)) {
      const value = m[1];
      // 逐「时长字面量」计数：var() 混写（`color var(--umm-dur-fast), opacity 0.4s`）也要计入
      const literals = [...value.matchAll(/(?<![\w.-])(?:\d*\.\d+|\d+)(?:ms|s)(?![\w])/g)].filter(
        (hit) => !hit[0].startsWith('0ms'),
      ).length;
      count += literals;
    }
  }
  return count;
}
function checkDurationBaseline(entries, baseline) {
  const count = countLiteralDurations(entries);
  const out = [];
  if (entries.length === 0) out.push('duration baseline check matched no files (glob drift)');
  if (count > baseline)
    out.push(
      `transition 时长字面量 ${count} 处，超过基线 ${baseline}：请用 var(--umm-dur-fast|base|slow|slower) ` +
        `（150/200/250/300ms），确认后再下调 scripts/overlay-duration-baseline.json`,
    );
  return { failures: out, count, baseline };
}

// ---------- 缓动曲线令牌化棘轮（ADR-065）----------
// 背景：注入层有 11 条自造 `cubic-bezier` 曲线（同一「手感」在多个页面各写一遍）。
// 2026-12-01 把最高的 3 条收成 `--umm-ease-{emphasized,out-soft,spring}`；
// `ease` 这类关键字等于标准曲线，不强制改写（284 处，改写只会增加噪声）。
// 剩余自定义曲线按 scripts/overlay-easing-baseline.json 记基线，只可下降不可上升。
function countLiteralCurves(entries) {
  let count = 0;
  for (const entry of entries) {
    const css = entry.css ?? entry.text ?? '';
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of stripped.matchAll(
      /(?:transition(?:-timing-function)?|animation(?:-timing-function)?|animation):\s*([^;{}]+);/g,
    )) {
      count += [...m[1].matchAll(/cubic-bezier\(/g)].length;
    }
  }
  return count;
}
function checkEasingBaseline(entries, baseline) {
  const count = countLiteralCurves(entries);
  const out = [];
  if (entries.length === 0) out.push('easing baseline check matched no files (glob drift)');
  if (count > baseline)
    out.push(
      `自定义 cubic-bezier 字面量 ${count} 处，超过基线 ${baseline}：请用 ` +
        `var(--umm-ease-emphasized|out-soft|spring)（或直接写 ease），确认后再下调 ` +
        `scripts/overlay-easing-baseline.json`,
    );
  return { failures: out, count, baseline };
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
  // 密度档完整性（ADR-046 D1）
  const tierCss = (dropRole) =>
    [
      ':root {',
      '  --ui-font-size-title: 16px;',
      '  --ui-control-md: 36px;',
      '  --ui-control-line: #8a8a8e;',
      '}',
      '@media (min-width: 1920px) {',
      '  :root {',
      '    --ui-font-size-title: 18px;',
      dropRole ? '' : '    --ui-control-md: 40px;',
      '  }',
      '}',
    ].join('\n');
  const tierPass = checkDensityTiers(tierCss(false), [1920]);
  if (tierPass.failures.length === 0 && tierPass.tiers === 1 && tierPass.roles === 2)
    console.log('  ok  密度档完好：角色齐全通过（描边颜色不计入缩放角色）');
  else {
    failed++;
    console.error(`  ✗   密度档完好：${JSON.stringify(tierPass)}`);
  }
  const tierFail = checkDensityTiers(tierCss(true), [1920]);
  if (tierFail.failures.some((f) => f.includes('tier missing --ui-control-md')))
    console.log('  ok  密度档破坏：漏抄角色变红（1900px 以上停止缩放的根因）');
  else {
    failed++;
    console.error(`  ✗   密度档破坏：${JSON.stringify(tierFail)}`);
  }
  const noTier = checkDensityTiers(':root {\n  --ui-font-size-title: 16px;\n}');
  if (noTier.failures.some((f) => f.includes('no @media (min-width)')))
    console.log('  ok  密度档缺失：整档没有覆盖也红（防静默跳过）');
  else {
    failed++;
    console.error(`  ✗   密度档缺失：${JSON.stringify(noTier)}`);
  }
  const missingTier = checkDensityTiers(tierCss(false));
  if (missingTier.failures.some((f) => f.includes('missing density tier(s) 2560,3200px')))
    console.log('  ok  密度档集合破坏：缺 2560/3200 档变红（不再靠角色齐全兜底）');
  else {
    failed++;
    console.error(`  ✗   密度档集合缺失：${JSON.stringify(missingTier)}`);
  }
  const extraTier = checkDensityTiers(
    `${tierCss(false)}\n@media (min-width: 3840px) { :root { --ui-font-size-title: 22px; --ui-control-md: 44px; } }`,
    [1920],
  );
  if (extraTier.failures.some((f) => f.includes('unexpected density tier(s) 3840px')))
    console.log('  ok  密度档集合破坏：额外 3840 档变红（必须显式修订契约）');
  else {
    failed++;
    console.error(`  ✗   密度档集合额外：${JSON.stringify(extraTier)}`);
  }
  const duplicateTier = checkDensityTiers(
    `${tierCss(false)}\n@media (min-width: 1920px) { :root { --ui-font-size-title: 18px; --ui-control-md: 40px; } }`,
    [1920],
  );
  if (duplicateTier.failures.some((f) => f.includes('duplicate density tier(s) 1920px')))
    console.log('  ok  密度档集合破坏：重复 1920 档变红');
  else {
    failed++;
    console.error(`  ✗   密度档集合重复：${JSON.stringify(duplicateTier)}`);
  }
  // web app 排版令牌化（ADR-046 D2）
  const typoPass = checkAppTypography([
    { name: 'ok.css', css: '.a { font-size: var(--ui-font-size-title); }' },
    { name: 'ok2.css', css: '.b { font-size: inherit; /* 注释里的 18px 不计 */ }' },
  ]);
  if (typoPass.failures.length === 0 && typoPass.decls === 2)
    console.log('  ok  app 排版令牌化：var()/inherit 通过（注释内字面量不计）');
  else {
    failed++;
    console.error(`  ✗   app 排版令牌化：${JSON.stringify(typoPass)}`);
  }
  const typoFail = checkAppTypography([{ name: 'bad.css', css: '.c { font-size: 18px; }' }]);
  if (typoFail.failures.some((f) => f.includes('must use var(--ui-font-size-*)')))
    console.log('  ok  app 排版令牌化：字面量 px 变红');
  else {
    failed++;
    console.error(`  ✗   app 排版令牌化：${JSON.stringify(typoFail)}`);
  }
  const typoEmpty = checkAppTypography([]);
  if (typoEmpty.failures.some((f) => f.includes('matched nothing')))
    console.log('  ok  app 排版令牌化：空语料也红（glob 漂移不放过）');
  else {
    failed++;
    console.error(`  ✗   app 排版令牌化：${JSON.stringify(typoEmpty)}`);
  }
  // 原语里的 Tailwind 任意字号（ADR-048 D2）
  const vuePass = checkVueTypography([
    { name: 'ok.vue', source: `<span class="text-ui-body text-ui-title-lg" />` },
    { name: 'ok2.vue', source: `<span class="text-[var(--ui-font-size-body)]" />` },
    { name: 'ok3.vue', source: `<span class="max-w-[560px] h-[2px]" />` },
  ]);
  if (vuePass.failures.length === 0 && vuePass.literals === 0)
    console.log('  ok  原语排版：角色类/var()/非字号任意值通过');
  else {
    failed++;
    console.error(`  ✗   原语排版：${JSON.stringify(vuePass)}`);
  }
  const vueFail = checkVueTypography([{ name: 'bad.vue', source: `<span class="text-[15px]" />` }]);
  if (vueFail.failures.some((f) => f.includes('text-ui-*')))
    console.log('  ok  原语排版：text-[15px] 这类字面量变红');
  else {
    failed++;
    console.error(`  ✗   原语排版：${JSON.stringify(vueFail)}`);
  }
  const leadingPass = checkRoleLineHeight([
    { name: 'ok.vue', source: `<span class="text-ui-body" />` },
    { name: 'icon.vue', source: `<span class="text-ui-body leading-none" />` },
  ]);
  const leadingFail = checkRoleLineHeight([
    { name: 'bad.vue', source: `<span class="text-ui-small leading-4" />` },
  ]);
  if (
    leadingPass.failures.length === 0 &&
    leadingFail.failures.some((f) => f.includes('leading-4'))
  )
    console.log('  ok  角色行高：固定 leading 变红（leading-none 图标例外）');
  else {
    failed++;
    console.error(`  ✗   角色行高：${JSON.stringify({ leadingPass, leadingFail })}`);
  }
  // 旧式 rgba() 禁令（ADR-061）
  const rgbaPass = checkLegacyRgba([
    { name: 'ok.css', text: '.a { color: rgb(0 0 0 / 8%); }' },
    { name: 'ok2.css', text: '/* rgba(0,0,0,.25) 是历史写法 */ .b { color: red; }' },
  ]);
  if (rgbaPass.failures.length === 0 && rgbaPass.scanned === 2)
    console.log('  ok  颜色语法：space-separated 通过，注释不算违规');
  else {
    failed++;
    console.error(`  ✗   颜色语法：${JSON.stringify(rgbaPass)}`);
  }
  const rgbaFail = checkLegacyRgba([
    { name: 'bad.css', text: '.c { box-shadow: 0 1px 2px rgba(0,0,0,.3); }' },
  ]);
  if (rgbaFail.failures.some((f) => f.includes('ADR-061')))
    console.log('  ok  颜色语法：四参 rgba() 变红');
  else {
    failed++;
    console.error(`  ✗   颜色语法 rgba：${JSON.stringify(rgbaFail)}`);
  }
  // 缓动曲线基线棘轮（ADR-065）
  const easePass = checkEasingBaseline(
    [{ name: 'ok.css', text: '.a { transition: color var(--umm-ease-emphasized); }' }],
    0,
  );
  if (easePass.failures.length === 0 && easePass.count === 0)
    console.log('  ok  缓动基线：令牌引用不计入字面量');
  else {
    failed++;
    console.error(`  ✗   缓动基线：${JSON.stringify(easePass)}`);
  }
  const easeFail = checkEasingBaseline(
    [{ name: 'bad.css', text: '.b { transition: color 200ms cubic-bezier(0.1, 0.2, 0.3, 0.4); }' }],
    0,
  );
  if (easeFail.failures.some((f) => f.includes('超过基线')))
    console.log('  ok  缓动基线：自定义曲线超基线变红');
  else {
    failed++;
    console.error(`  ✗   缓动基线超限：${JSON.stringify(easeFail)}`);
  }
  // 过渡时长基线棘轮（ADR-064）
  const durPass = checkDurationBaseline(
    [{ name: 'ok.css', text: '.a { transition: color var(--umm-dur-fast); }' }],
    0,
  );
  if (durPass.failures.length === 0 && durPass.count === 0)
    console.log('  ok  时长基线：令牌引用不计入字面量');
  else {
    failed++;
    console.error(`  ✗   时长基线：${JSON.stringify(durPass)}`);
  }
  const durFail = checkDurationBaseline(
    [{ name: 'bad.css', text: '.b { transition: color 0.4s ease; }' }],
    0,
  );
  if (durFail.failures.some((f) => f.includes('超过基线')))
    console.log('  ok  时长基线：字面量超基线变红');
  else {
    failed++;
    console.error(`  ✗   时长基线超限：${JSON.stringify(durFail)}`);
  }
  // 同值重复声明（ADR-077）
  const dupPass = checkDuplicateTokenDeclarations([
    { name: 'ok.css', text: ':root { --a: 1px; } .dark { --a: 2px; }' },
  ]);
  if (dupPass.failures.length === 0) console.log('  ok  重复声明：不同值（主题覆盖）放行');
  else {
    failed++;
    console.error(`  ✗   重复声明误报：${JSON.stringify(dupPass)}`);
  }
  const dupFail = checkDuplicateTokenDeclarations([
    { name: 'bad.css', text: ':root { --bp: 1920px; } @layer base { :root { --bp: 1920px; } }' },
  ]);
  if (dupFail.failures.some((f) => f.includes('值相同')))
    console.log('  ok  重复声明：同值两处被抓到');
  else {
    failed++;
    console.error(`  ✗   重复声明未拦截：${JSON.stringify(dupFail)}`);
  }
  // 断点阶梯（ADR-083）
  const bpLadderPass = checkBreakpointLadder([
    { name: 'ok.css', text: '@media (min-width: 1024px) { a { b: c } }' },
    { name: 'ok2.css', text: '/* 1440 只是注释 */\n@media (max-width: 768px) { a { b: c } }' },
  ]);
  if (bpLadderPass.failures.length === 0 && bpLadderPass.scanned === 2)
    console.log('  ok  断点阶梯：阶梯内 + 注释里的数值都放行');
  else {
    failed++;
    console.error(`  ✗   断点阶梯误报：${JSON.stringify(bpLadderPass)}`);
  }
  const bpLadderFail = checkBreakpointLadder([
    { name: 'bad.css', text: '@media (min-width: 1440px) { a { b: c } }' },
  ]);
  if (bpLadderFail.failures.some((f) => f.includes('阶梯外断点 1440px')))
    console.log('  ok  断点阶梯：1440px 被抓到');
  else {
    failed++;
    console.error(`  ✗   断点阶梯未拦截：${JSON.stringify(bpLadderFail)}`);
  }
  // JS 侧断点判定（ADR-080）
  const bpPass = checkJsBreakpoints([
    {
      name: 'ok.vue',
      text: 'const flip = rect.left > globalThis.innerWidth;\nmatchMedia("(prefers-color-scheme: dark)");',
    },
  ]);
  if (bpPass.failures.length === 0) console.log('  ok  JS 断点：几何比较与 prefers-* 放行');
  else {
    failed++;
    console.error(`  ✗   JS 断点误报：${JSON.stringify(bpPass)}`);
  }
  const bpFail = checkJsBreakpoints([
    {
      name: 'bad.vue',
      text: 'const narrow = window.innerWidth < 768;\nmatchMedia("(min-width: 1024px)");',
    },
  ]);
  if (bpFail.failures.length === 2)
    console.log('  ok  JS 断点：字面量比较与 min-width 查询都被抓到');
  else {
    failed++;
    console.error(`  ✗   JS 断点未拦截：${JSON.stringify(bpFail)}`);
  }
  // SPA 裸像素任意值禁用（ADR-076）
  const arbitraryPass = checkSpaArbitraryValues([
    {
      name: 'ok.vue',
      text: '<div class="max-w-[var(--ui-shell-max)] min-h-15 grid-cols-[auto_1fr]" />',
    },
  ]);
  if (arbitraryPass.failures.length === 0 && arbitraryPass.scanned === 2)
    console.log('  ok  任意值：令牌/间距刻度/布局模板放行');
  else {
    failed++;
    console.error(`  ✗   任意值误报：${JSON.stringify(arbitraryPass)}`);
  }
  const arbitraryFail = checkSpaArbitraryValues([
    { name: 'bad.vue', text: '<div class="max-w-[1920px] rounded-[8px] bg-[#fff]" />' },
  ]);
  if (arbitraryFail.failures.length === 3) console.log('  ok  任意值：裸 px/hex 三处全被抓到');
  else {
    failed++;
    console.error(`  ✗   任意值未拦截：${JSON.stringify(arbitraryFail)}`);
  }
  // 抽屉内组件禁用视口断点（ADR-070）
  const drawerMediaPass = checkDrawerScopedMediaQueries([
    {
      name: 'ok.css',
      text: '@container mv-drawer (max-width: 540px) { .mv-season-row { gap: 8px; } }',
    },
  ]);
  if (drawerMediaPass.failures.length === 0) console.log('  ok  抽屉断点：@container 放行');
  else {
    failed++;
    console.error(`  ✗   抽屉断点误报：${JSON.stringify(drawerMediaPass)}`);
  }
  const drawerMediaFail = checkDrawerScopedMediaQueries([
    { name: 'bad.css', text: '@media (max-width: 480px) { .mv-season-row { gap: 8px; } }' },
  ]);
  if (drawerMediaFail.failures.some((f) => f.includes('@container mv-drawer')))
    console.log('  ok  抽屉断点：@media 里写抽屉组件变红');
  else {
    failed++;
    console.error(`  ✗   抽屉断点未拦截：${JSON.stringify(drawerMediaFail)}`);
  }
  // 浮层阴影基线棘轮（ADR-063）
  const shadowPass = checkOverlayShadowBaseline(
    [
      {
        name: 'ok.css',
        text: '.a { box-shadow: var(--umm-shadow-card); } .b { box-shadow: none; }',
      },
    ],
    0,
  );
  if (shadowPass.failures.length === 0 && shadowPass.count === 0)
    console.log('  ok  阴影基线：令牌引用不计入字面量');
  else {
    failed++;
    console.error(`  ✗   阴影基线：${JSON.stringify(shadowPass)}`);
  }
  const shadowFail = checkOverlayShadowBaseline(
    [{ name: 'bad.css', text: '.c { box-shadow: 0 4px 16px rgb(0 0 0 / 0.1); }' }],
    0,
  );
  if (shadowFail.failures.some((f) => f.includes('超过基线')))
    console.log('  ok  阴影基线：字面量超基线变红');
  else {
    failed++;
    console.error(`  ✗   阴影基线超限：${JSON.stringify(shadowFail)}`);
  }
  // SPA 旧 shadcn 动画工具类禁令（ADR-060）
  const animPass = checkSpaLegacyAnimationUtilities([
    { name: 'ok.css', css: '.a { animation: fade 200ms var(--ui-ease-out); }' },
  ]);
  if (animPass.failures.length === 0) console.log('  ok  SPA 动效：Transition/令牌写法通过');
  else {
    failed++;
    console.error(`  ✗   SPA 动效：${JSON.stringify(animPass)}`);
  }
  const animFail = checkSpaLegacyAnimationUtilities([
    { name: 'bad.css', css: '.animate-in { animation-name: umm-enter; }' },
  ]);
  if (animFail.failures.some((f) => f.includes('ADR-060')))
    console.log('  ok  SPA 动效：shadcn .animate-in 变红');
  else {
    failed++;
    console.error(`  ✗   SPA 动效 animate-in：${JSON.stringify(animFail)}`);
  }
  const textTierFail = checkSpaLegacyAnimationUtilities([
    { name: 'tier.css', css: '.text-secondary-content { color: red; }' },
  ]);
  if (textTierFail.failures.some((f) => f.includes('text-secondary-content')))
    console.log('  ok  SPA 动效：旧三级文字色类变红');
  else {
    failed++;
    console.error(`  ✗   SPA 文字色：${JSON.stringify(textTierFail)}`);
  }
  // SPA 流式字号禁令（ADR-054）
  const spaPass = checkSpaFluidTypography([
    { name: 'ok.css', css: '.a { font-size: var(--ui-font-size-body); }' },
    { name: 'ok2.css', css: '.b { font-size: 12px; }' },
  ]);
  if (spaPass.failures.length === 0 && spaPass.decls === 2)
    console.log('  ok  SPA 字号：固定 px / 角色令牌通过');
  else {
    failed++;
    console.error(`  ✗   SPA 字号：${JSON.stringify(spaPass)}`);
  }
  const spaFail = checkSpaFluidTypography([
    { name: 'bad.css', css: '.c { font-size: clamp(1rem, 1vw, 2rem); }' },
  ]);
  if (spaFail.failures.some((f) => f.includes('fluid font-size')))
    console.log('  ok  SPA 字号：clamp() 流式变红');
  else {
    failed++;
    console.error(`  ✗   SPA 字号 clamp：${JSON.stringify(spaFail)}`);
  }
  const legacyFail = checkSpaFluidTypography([
    { name: 'legacy.css', css: '.umm-font-h1 { color: red; }' },
  ]);
  if (legacyFail.failures.some((f) => f.includes('legacy .umm-font-h1')))
    console.log('  ok  SPA 字号：旧 .umm-font-* 工具类变红');
  else {
    failed++;
    console.error(`  ✗   SPA 字号 legacy：${JSON.stringify(legacyFail)}`);
  }
  if (failed > 0) {
    console.error(`ds self-test FAILED (${failed} failing cases)`);
    process.exit(1);
  }
  console.log('ds self-test OK (39 cases)');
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
  // Custom-property bypass: `font-size: var(--umm-star-font)` used to skip the
  // scale check entirely even when the property held 22/30/34/38/42/46px.
  for (const m of css.matchAll(/(--umm-[\w-]*font[\w-]*):\s*(\d+(?:\.\d+)?px)\s*;/g)) {
    ratchetDecls++;
    const value = m[2];
    if (!ALLOWED_FONTS.has(value)) {
      failures.push(
        `${name}: ${m[1]} ${value} is off the iOS font scale (allowed: 11/12/13/14/16/20/24/28/48)`,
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

// ---------- 5. 大屏密度档完整性 + web app 排版令牌化（ADR-046）----------
const webUiSrcDir = path.resolve(root, '../../packages/web-ui/src');
const density = checkDensityTiers(fs.readFileSync(path.join(webUiSrcDir, 'theme.css'), 'utf8'));
for (const f of density.failures) failures.push(f);
if (density.failures.length === 0)
  ok(`theme.css density tiers complete (${density.tiers} tiers × ${density.roles} roles)`);

const webAppSrcDir = path.resolve(root, '../../apps/web/src');
/** 递归收集 .css（apps/web 无 SFC `<style>` 块，故只需扫样式文件）。 */
function collectCss(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectCss(full, acc);
    else if (entry.name.endsWith('.css')) acc.push(full);
  }
  return acc;
}
const webAppCss = collectCss(webAppSrcDir)
  .map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    css: fs.readFileSync(full, 'utf8'),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const typography = checkAppTypography(webAppCss);
for (const f of typography.failures) failures.push(f);
if (typography.failures.length === 0)
  ok(
    `web app typography on role tokens (${typography.decls} font-size decls, ${webAppCss.length} files)`,
  );

// 扩展 SPA 层（libraries/styles）的流式字号禁令（ADR-054）：零基线棘轮。
const spaStylesDir = path.join(root, 'src/libraries/styles');
const spaCss = collectCss(spaStylesDir)
  .map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    css: fs.readFileSync(full, 'utf8'),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const spaLegacyAnim = checkSpaLegacyAnimationUtilities(spaCss);
for (const f of spaLegacyAnim.failures) failures.push(f);
if (spaLegacyAnim.failures.length === 0)
  ok(`SPA motion: no shadcn animation utilities (${spaLegacyAnim.decls} rules scanned)`);

// 旧式 rgba() 语法：扫注入层 + SPA + 标记模板里的样式（含 .ts 里的样式模板字符串与 .vue 的 <style>）。
const rgbaSources = [];
const collectTextFiles = (dir, acc = []) => {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTextFiles(full, acc);
    else if (/\.(css|vue|ts)$/.test(entry.name)) acc.push(full);
  }
  return acc;
};
for (const full of [
  ...collectTextFiles(path.join(root, 'src/scenario')),
  ...collectTextFiles(path.join(root, 'src/entrypoints/content')),
  ...collectTextFiles(path.join(root, 'src/libraries/styles')),
]) {
  rgbaSources.push({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    text: fs.readFileSync(full, 'utf8'),
  });
}
const legacyRgba = checkLegacyRgba(rgbaSources);
for (const f of legacyRgba.failures) failures.push(f);
if (legacyRgba.failures.length === 0)
  ok(`color syntax: no legacy rgba(r, g, b, a) (${legacyRgba.scanned} files)`);

// 浮层阴影令牌化棘轮（ADR-063）：只统计「注入层」的样式文件。
const overlayShadowFiles = collectCss(path.join(root, 'src/scenario/douban/styles'))
  .map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    text: fs.readFileSync(full, 'utf8'),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const shadowBaselinePath = path.join(root, 'scripts/overlay-shadow-baseline.json');
const shadowBaseline = JSON.parse(fs.readFileSync(shadowBaselinePath, 'utf8')).literalShadows;
const shadowCheck = checkOverlayShadowBaseline(overlayShadowFiles, shadowBaseline);
for (const f of shadowCheck.failures) failures.push(f);
if (shadowCheck.failures.length === 0)
  ok(
    `overlay shadows: ${shadowCheck.count} literals (baseline ${shadowCheck.baseline}, tokenised rest)`,
  );

// 过渡时长令牌化棘轮（ADR-064）：三层样式一起扫（浮层 / legacy 注入 / SPA）。
const durationSources = [];
const collectMotionFiles = (dir, acc = []) => {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMotionFiles(full, acc);
    else if (/\.(css|vue|ts)$/.test(entry.name)) acc.push(full);
  }
  return acc;
};
for (const full of [
  ...collectMotionFiles(path.join(root, 'src/scenario')),
  ...collectMotionFiles(path.join(root, 'src/entrypoints/content')),
  ...collectMotionFiles(path.join(root, 'src/libraries/styles')),
]) {
  durationSources.push({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    text: fs.readFileSync(full, 'utf8'),
  });
}
const durationBaseline = JSON.parse(
  fs.readFileSync(path.join(root, 'scripts/overlay-duration-baseline.json'), 'utf8'),
).literalDurations;
const durationCheck = checkDurationBaseline(durationSources, durationBaseline);
for (const f of durationCheck.failures) failures.push(f);
if (durationCheck.failures.length === 0)
  ok(
    `transition durations: ${durationCheck.count} literals (baseline ${durationCheck.baseline}, tokenised rest)`,
  );

// 缓动曲线令牌化棘轮（ADR-065）：与时长同一批文件（三层样式）。
const easingBaseline = JSON.parse(
  fs.readFileSync(path.join(root, 'scripts/overlay-easing-baseline.json'), 'utf8'),
).literalCurves;
const easingCheck = checkEasingBaseline(durationSources, easingBaseline);
for (const f of easingCheck.failures) failures.push(f);
if (easingCheck.failures.length === 0)
  ok(
    `transition easings: ${easingCheck.count} literal cubic-bezier (baseline ${easingCheck.baseline})`,
  );

// 抽屉内组件禁用视口断点（ADR-070）：抽屉在 apps/web（`webAppCss`），不是扩展 SPA。
const drawerMedia = checkDrawerScopedMediaQueries(webAppCss);
for (const f of drawerMedia.failures) failures.push(f);
if (drawerMedia.failures.length === 0)
  ok(`drawer-scoped breakpoints: 0 viewport @media in ${drawerMedia.scanned} max-width blocks`);

/**
 * 就近的 .vue/.ts 收集器（ADR-076）：本段在文件前段执行，不能依赖后段定义的 `collectVueSources`
 * （const 会触发 TDZ：`Cannot access 'collectVueSources' before initialization`）。
 */
function collectArbitrarySources(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectArbitrarySources(full, acc);
    else if (/\.(vue|ts)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

// SPA 裸像素/色值任意值禁令（ADR-076）：扫 apps/web + 扩展 SPA 的 .vue/.ts。
const spaArbitrary = checkSpaArbitraryValues([
  ...webAppCss.map((entry) => ({ name: entry.name, text: entry.css })),
  ...[
    ...collectArbitrarySources(path.join(root, 'src/entrypoints')),
    ...collectArbitrarySources(webAppSrcDir),
  ].map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    text: fs.readFileSync(full, 'utf8'),
  })),
]);
for (const f of spaArbitrary.failures) failures.push(f);
if (spaArbitrary.failures.length === 0)
  ok(`SPA arbitrary values: 0 raw length/color (${spaArbitrary.scanned} arbitrary values scanned)`);

// 断点阶梯（ADR-083）：全部 CSS（注入层 + SPA + web-ui + web）。
const bpLadder = checkBreakpointLadder(
  DUP_TOKEN_DIRS.flatMap((dir) =>
    collectCss(dir).map((full) => ({
      name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
      css: fs.readFileSync(full, 'utf8'),
    })),
  ),
);
for (const f of bpLadder.failures) failures.push(f);
if (bpLadder.failures.length === 0)
  ok(`breakpoint ladder: 0 off-ladder breakpoints (${bpLadder.scanned} media queries)`);

// JS 侧断点判定（ADR-080）：扫 web-ui 原语、web 应用、扩展 SPA。
const jsBreakpoints = checkJsBreakpoints(
  [
    ...collectArbitrarySources(webAppSrcDir),
    ...collectArbitrarySources(path.join(root, '../../packages/web-ui/src')),
    ...collectArbitrarySources(path.join(root, 'src/entrypoints')),
  ].map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    text: fs.readFileSync(full, 'utf8'),
  })),
);
for (const f of jsBreakpoints.failures) failures.push(f);
if (jsBreakpoints.failures.length === 0)
  ok(`JS breakpoints: 0 viewport-literal decisions (${jsBreakpoints.scanned} lines scanned)`);

// 同值重复声明（ADR-077）：SPA 主样式文件。
const dupDecls = checkDuplicateTokenDeclarations(
  DUP_TOKEN_DIRS.flatMap((dir) =>
    collectCss(dir).map((full) => ({
      name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
      css: fs.readFileSync(full, 'utf8'),
    })),
  ),
);
for (const f of dupDecls.failures) failures.push(f);
if (dupDecls.failures.length === 0)
  ok(
    `custom properties: 0 same-value duplicates (${dupDecls.scanned} declarations in ${DUP_TOKEN_DIRS.length} roots)`,
  );

const spaTypography = checkSpaFluidTypography(spaCss);
for (const f of spaTypography.failures) failures.push(f);
if (spaTypography.failures.length === 0)
  ok(`SPA typography: no fluid font-size (${spaTypography.decls} decls, ${spaCss.length} files)`);

// 原语与应用 SFC 里的任意字号（Tailwind `text-[15px]`）：CSS 守卫看不到这一层。
const collectVueSources = (dir, acc = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectVueSources(full, acc);
    else if (entry.name.endsWith('.vue')) acc.push(full);
  }
  return acc;
};
const vueSources = [...collectVueSources(webUiSrcDir), ...collectVueSources(webAppSrcDir)]
  .map((full) => ({
    name: path.relative(path.resolve(root, '../..'), full).replaceAll('\\', '/'),
    source: fs.readFileSync(full, 'utf8'),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const vueTypography = checkVueTypography(vueSources);
for (const f of vueTypography.failures) failures.push(f);
if (vueTypography.failures.length === 0)
  ok(`primitive/app SFC typography on roles (${vueSources.length} files, 0 arbitrary text-[..px])`);
const roleLineHeight = checkRoleLineHeight(vueSources);
for (const f of roleLineHeight.failures) failures.push(f);
if (roleLineHeight.failures.length === 0)
  ok(
    `role line-height not pinned (${vueSources.length} files, ${roleLineHeight.matches} fixed leading)`,
  );

// ---------- result ----------
if (failures.length) {
  console.error(`\n✗ ds:check FAILED (${failures.length})`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('\n✓ ds:check passed — token tiers aligned');
