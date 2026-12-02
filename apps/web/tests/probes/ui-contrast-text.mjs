/**
 * @umm/web-ui 文本对比度实测（原 `ui-states.mjs` D 段；拆分见 ADR-067）。
 *
 * 探针与画廊里所有文本节点按 WCAG 阈值（正文 4.5、大字 3.0）计算，light + dark 两套主题。
 */
import { page, check, reporter } from './helpers/lab.mjs';

/* ------------------------------------------------------------------ */
/* D. 对比度                                                            */
/* ------------------------------------------------------------------ */
async function auditContrast(label) {
  const rows = await page.evaluate(() => {
    const roots = [document.querySelector('#ui-probe')].filter(Boolean);
    const gallery = [...document.querySelectorAll('h2')].find(
      (h) => h.textContent.trim() === '组件画廊',
    )?.parentElement;
    if (gallery) roots.push(gallery);
    const out = [];
    for (const root of roots) {
      for (const el of root.querySelectorAll('*')) {
        if (el.closest('[data-probe="button-loading"] .animate-spin')) continue;
        const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!hasText) continue;
        // 装饰性元素（如评分的 ★）由 aria-hidden 标出；语义由父级 aria-valuetext 承担
        if (el.closest('[aria-hidden="true"]')) continue;
        const s = getComputedStyle(el);
        if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
        const fg = window.__parse(s.color);
        if (!fg || fg.a === 0) continue;
        const bg = window.__effectiveBg(el);
        const size = parseFloat(s.fontSize);
        const weight = Number(s.fontWeight) || 400;
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const ratio = window.__ratio(fg, bg);
        out.push({
          text: el.textContent.trim().slice(0, 14),
          tag: el.tagName.toLowerCase(),
          ratio: Number(ratio.toFixed(2)),
          min: large ? 3 : 4.5,
          size,
          weight,
          color: s.color,
          bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        });
      }
    }
    return out;
  });
  const bad = rows.filter((r) => r.ratio < r.min);
  check(bad.length === 0, `contrast.${label}.text`, JSON.stringify(bad.slice(0, 5)));
  return {
    total: rows.length,
    bad: bad.length,
    min: rows.length ? Math.min(...rows.map((r) => r.ratio)) : null,
  };
}

for (const theme of ['light', 'dark']) {
  await page.evaluate((t) => {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await page.waitForTimeout(250);
  console.log(`\n== ${theme} ==`);
  await auditContrast(theme);
}
reporter.finish();
process.exit(reporter.failures.length === 0 ? 0 : 1);
