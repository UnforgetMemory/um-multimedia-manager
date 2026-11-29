#!/usr/bin/env node
/**
 * 增强对比（`prefers-contrast: more`）实测探针。
 *
 * theme.css 里这组覆盖此前只是「手算过一次」的注释（muted 4.5:1、控件边界 3:1），
 * 没有任何自动化验证：令牌被改弱、或选择器写错（比如给 `:root` 而不是
 * `:root[data-theme='dark']`），用户开了系统「增强对比」却拿到更差的效果，测试也不会红。
 *
 * 做法：用 CDP 的 `Emulation.setEmulatedMedia.features` 模拟 `prefers-contrast: more`
 * （Playwright 的 emulateMedia 只暴露 colorScheme/reducedMotion/forcedColors），
 * 读取实际生效的令牌值并计算 WCAG 对比度：
 *  - 弱化文字 `--ui-muted` 对 `--ui-surface` ≥ 4.5:1（正文文本）
 *  - 控件边界 `--ui-line-strong` 对 `--ui-surface` ≥ 3:1（WCAG 1.4.11 非文本对比）
 * 浅色/深色两套主题分别验证。
 *
 * 运行：node apps/web/tests/probes/ui-contrast-modes.mjs
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';

const APP_URL = process.env.UMM_WEB_URL ?? 'http://127.0.0.1:5173/';

const failures = [];
const passes = [];
function check(ok, id, detail = '') {
  if (ok) passes.push({ id });
  else {
    failures.push({ id, detail });
    console.log(`  FAIL  ${id}${detail ? ' — ' + detail : ''}`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });

const cdp = await page.context().newCDPSession(page);

/** 切换模拟的媒体特性（contrast）：'more' | 'no-preference'。 */
async function emulateContrast(value) {
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-contrast', value }],
  });
  await page.waitForTimeout(150);
}

/** 读取当前主题下实际生效的令牌 + 计算对比度。 */
const readContrast = () =>
  page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const parse = (value) => {
      const match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (!match) return null;
      return {
        r: +match[1],
        g: +match[2],
        b: +match[3],
        a: match[4] === undefined ? 1 : +match[4],
      };
    };
    const luminance = ({ r, g, b }) => {
      const channel = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrast = (a, b) => {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    // 令牌可能是 hex/oklch 等任意写法：挂到隐藏元素上让浏览器归一成 rgb()
    const toRgb = (cssValue, property = 'color') => {
      const el = document.createElement('span');
      el.style[property] = cssValue;
      el.style.display = 'none';
      document.body.appendChild(el);
      const rgb = getComputedStyle(el)[property];
      el.remove();
      return rgb;
    };
    const muted = parse(toRgb(style.getPropertyValue('--ui-muted').trim()));
    const brand = parse(toRgb(style.getPropertyValue('--ui-brand').trim(), 'backgroundColor'));
    const brandSoft = parse(
      toRgb(style.getPropertyValue('--ui-brand-soft').trim(), 'backgroundColor'),
    );
    const brandSolid = parse(
      toRgb(style.getPropertyValue('--ui-brand-solid').trim(), 'backgroundColor'),
    );
    const brandSolidInk = parse(toRgb(style.getPropertyValue('--ui-brand-solid-ink').trim()));
    const ink = parse(toRgb(style.getPropertyValue('--ui-ink').trim(), 'backgroundColor'));
    const pageBg = parse(toRgb(style.getPropertyValue('--ui-page').trim(), 'backgroundColor'));
    const lineStrong = parse(toRgb(style.getPropertyValue('--ui-line-strong').trim()));
    const controlLine = parse(toRgb(style.getPropertyValue('--ui-control-line').trim()));
    const surface = parse(toRgb(style.getPropertyValue('--ui-surface').trim(), 'backgroundColor'));
    const page = parse(toRgb(style.getPropertyValue('--ui-page').trim(), 'backgroundColor'));
    return {
      theme: document.documentElement.dataset.theme ?? 'light',
      muted: style.getPropertyValue('--ui-muted').trim(),
      brand: style.getPropertyValue('--ui-brand').trim(),
      brandSoft: style.getPropertyValue('--ui-brand-soft').trim(),
      brandSolid: style.getPropertyValue('--ui-brand-solid').trim(),
      brandSolidInk: style.getPropertyValue('--ui-brand-solid-ink').trim(),
      lineStrong: style.getPropertyValue('--ui-line-strong').trim(),
      surface: style.getPropertyValue('--ui-surface').trim(),
      page: style.getPropertyValue('--ui-page').trim(),
      mutedRatio: muted && surface ? Math.round(contrast(muted, surface) * 100) / 100 : null,
      lineRatio:
        lineStrong && surface ? Math.round(contrast(lineStrong, surface) * 100) / 100 : null,
      linePageRatio: lineStrong && page ? Math.round(contrast(lineStrong, page) * 100) / 100 : null,
      controlRatio:
        controlLine && surface ? Math.round(contrast(controlLine, surface) * 100) / 100 : null,
      controlPageRatio:
        controlLine && page ? Math.round(contrast(controlLine, page) * 100) / 100 : null,
      /* 实底主色对：白字在深底上 ≥4.5（正文文本），实底面与页面/surface 边界 ≥3 */
      brandSolidInkRatio:
        brandSolidInk && brandSolid
          ? Math.round(contrast(brandSolidInk, brandSolid) * 100) / 100
          : null,
      brandSolidSurfaceRatio:
        brandSolid && surface ? Math.round(contrast(brandSolid, surface) * 100) / 100 : null,
      /* 反色对（导航/选中胶囊 bg-ink + text-page）：两向反色均需高对比 */
      inversePageRatio: ink && pageBg ? Math.round(contrast(ink, pageBg) * 100) / 100 : null,
      /* 品牌「文字色」对两种底色：surface（链接/强调字）与 brand-soft（品牌软底 chip） */
      /* 三级文字层级：ink > ink-soft > muted（比值必须有可感知步距） */
      inkRatio: ink && surface ? Math.round(contrast(ink, surface) * 100) / 100 : null,
      inkSoftRatio: (() => {
        const inkSoft = parse(
          toRgb(style.getPropertyValue('--ui-ink-soft').trim(), 'backgroundColor'),
        );
        return inkSoft && surface ? Math.round(contrast(inkSoft, surface) * 100) / 100 : null;
      })(),
      brandTextSurfaceRatio:
        brand && surface ? Math.round(contrast(brand, surface) * 100) / 100 : null,
      brandTextSoftRatio:
        brand && brandSoft ? Math.round(contrast(brand, brandSoft) * 100) / 100 : null,
      contrastMore: matchMedia('(prefers-contrast: more)').matches,
    };
  });

// ── A. 浅色 + 增强对比：muted ≥ 4.5，控件边界 ≥ 3 ──────────────────────
await emulateContrast('more');
const light = await readContrast();
check(light.contrastMore, 'contrast.media-more-active', String(light.contrastMore));
check(light.theme === 'light', 'contrast.light.theme', light.theme);
check(
  (light.mutedRatio ?? 0) >= 4.5,
  'contrast.light.muted',
  `--ui-muted ${light.muted} on ${light.surface} = ${light.mutedRatio}:1`,
);
check(
  (light.lineRatio ?? 0) >= 3,
  'contrast.light.control-border',
  `--ui-line-strong ${light.lineStrong} on ${light.surface} = ${light.lineRatio}:1`,
);

check(
  (light.linePageRatio ?? 0) >= 3,
  'contrast.light.control-border-page',
  `--ui-line-strong ${light.lineStrong} on ${light.page}（页面底色） = ${light.linePageRatio}:1`,
);

// 文字层级：主 > 次 > 弱，且最小步距可感知（主-次 ≥2，次-弱 ≥1.5）
check(
  (light.inkRatio ?? 0) - (light.inkSoftRatio ?? 0) >= 2 &&
    (light.inkSoftRatio ?? 0) - (light.mutedRatio ?? 0) >= 1.5,
  'contrast.light.text-hierarchy',
  JSON.stringify({
    ink: light.inkRatio,
    inkSoft: light.inkSoftRatio,
    muted: light.mutedRatio,
  }),
);

// 实底主色对 + 反色对：亮色主题下白字在 brand-solid 上必须 ≥4.5；实底面与 surface 边界 ≥3
check(
  (light.brandSolidInkRatio ?? 0) >= 4.5,
  'contrast.light.brand-solid-ink',
  `--ui-brand-solid-ink ${light.brandSolidInk} on ${light.brandSolid} = ${light.brandSolidInkRatio}:1`,
);
check(
  (light.brandSolidSurfaceRatio ?? 0) >= 3,
  'contrast.light.brand-solid-boundary',
  `--ui-brand-solid ${light.brandSolid} on surface = ${light.brandSolidSurfaceRatio}:1`,
);
check(
  (light.inversePageRatio ?? 0) >= 7,
  'contrast.light.inverse-pair',
  `--ui-ink on --ui-page（反色胶囊对） = ${light.inversePageRatio}:1`,
);
// 品牌文字（非实底）对 surface / brand-soft：链接、强调字、软底 chip 均需 ≥4.5
check(
  (light.brandTextSurfaceRatio ?? 0) >= 4.5,
  'contrast.light.brand-text-surface',
  `--ui-brand ${light.brand} on surface = ${light.brandTextSurfaceRatio}:1`,
);
check(
  (light.brandTextSoftRatio ?? 0) >= 4.5,
  'contrast.light.brand-text-soft',
  `--ui-brand ${light.brand} on brand-soft = ${light.brandTextSoftRatio}:1`,
);

// ── B. 深色 + 增强对比：同一组令牌在 dark 覆盖里也必须达标 ─────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
});
await page.waitForTimeout(200);
const dark = await readContrast();
check(dark.theme === 'dark', 'contrast.dark.theme', dark.theme);
check(
  (dark.mutedRatio ?? 0) >= 4.5,
  'contrast.dark.muted',
  `--ui-muted ${dark.muted} on ${dark.surface} = ${dark.mutedRatio}:1`,
);
check(
  (dark.lineRatio ?? 0) >= 3,
  'contrast.dark.control-border',
  `--ui-line-strong ${dark.lineStrong} on ${dark.surface} = ${dark.lineRatio}:1`,
);

check(
  (dark.linePageRatio ?? 0) >= 3,
  'contrast.dark.control-border-page',
  `--ui-line-strong ${dark.lineStrong} on ${dark.page}（页面底色） = ${dark.linePageRatio}:1`,
);

// 深色主题：文字层级主 > 次 > 弱，步距达标
check(
  (dark.inkRatio ?? 0) - (dark.inkSoftRatio ?? 0) >= 2 &&
    (dark.inkSoftRatio ?? 0) - (dark.mutedRatio ?? 0) >= 1.5,
  'contrast.dark.text-hierarchy',
  JSON.stringify({
    ink: dark.inkRatio,
    inkSoft: dark.inkSoftRatio,
    muted: dark.mutedRatio,
  }),
);

// 深色主题：实底主色同样必须承载白字（禁止「亮黄底 + 黑字」式实底按钮）
check(
  (dark.brandSolidInkRatio ?? 0) >= 4.5,
  'contrast.dark.brand-solid-ink',
  `--ui-brand-solid-ink ${dark.brandSolidInk} on ${dark.brandSolid} = ${dark.brandSolidInkRatio}:1`,
);
check(
  (dark.brandSolidSurfaceRatio ?? 0) >= 3,
  'contrast.dark.brand-solid-boundary',
  `--ui-brand-solid ${dark.brandSolid} on ${dark.surface} = ${dark.brandSolidSurfaceRatio}:1`,
);
check(
  (dark.inversePageRatio ?? 0) >= 7,
  'contrast.dark.inverse-pair',
  `--ui-ink on --ui-page（反色胶囊对） = ${dark.inversePageRatio}:1`,
);
check(
  (dark.brandTextSurfaceRatio ?? 0) >= 4.5,
  'contrast.dark.brand-text-surface',
  `--ui-brand ${dark.brand} on ${dark.surface} = ${dark.brandTextSurfaceRatio}:1`,
);
check(
  (dark.brandTextSoftRatio ?? 0) >= 4.5,
  'contrast.dark.brand-text-soft',
  `--ui-brand ${dark.brand} on brand-soft = ${dark.brandTextSoftRatio}:1`,
);

// ── C. 回到默认偏好：增强对比覆盖必须撤销（不残留） ─────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
});
await emulateContrast('no-preference');
const normal = await readContrast();

// 默认模式（非增强对比）下，表单控件边界也必须 ≥3:1 —— 控件靠描边界定可点区域。
check(
  (normal.controlRatio ?? 0) >= 3,
  'contrast.normal.light.control-border',
  `--ui-control-line on ${normal.surface} = ${normal.controlRatio}:1`,
);
check(
  (normal.controlPageRatio ?? 0) >= 3,
  'contrast.normal.light.control-border-page',
  `--ui-control-line on ${normal.page} = ${normal.controlPageRatio}:1`,
);
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
});
await page.waitForTimeout(200);
const normalDark = await readContrast();
check(
  (normalDark.controlRatio ?? 0) >= 3,
  'contrast.normal.dark.control-border',
  `--ui-control-line on ${normalDark.surface} = ${normalDark.controlRatio}:1`,
);
check(
  (normalDark.controlPageRatio ?? 0) >= 3,
  'contrast.normal.dark.control-border-page',
  `--ui-control-line on ${normalDark.page} = ${normalDark.controlPageRatio}:1`,
);
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
});
await page.waitForTimeout(100);
check(!normal.contrastMore, 'contrast.media-restored', String(normal.contrastMore));
check(
  normal.muted !== light.muted || normal.lineStrong !== light.lineStrong,
  'contrast.override-scoped',
  `默认 ${normal.lineStrong} / 增强 ${light.lineStrong}`,
);

// ── D. 页面上真实控件边界用的是增强后的令牌（搜索/筛选已收进 Modal）──────
await page.locator('[data-filter-trigger]').click();
await page.locator('.mv-filter-dialog input').first().waitFor();
const inputBorder = await page.evaluate(() => {
  const input = document.querySelector('.mv-filter-dialog input, .mv-filter-dialog select');
  return input ? getComputedStyle(input).borderTopColor : null;
});
check(Boolean(inputBorder), 'contrast.control-present', String(inputBorder));

check(consoleErrors.length === 0, 'contrast.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
