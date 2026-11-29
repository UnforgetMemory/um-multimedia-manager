#!/usr/bin/env node
/**
 * 减弱动效（`prefers-reduced-motion: reduce`）实测探针。
 *
 * theme.css 里有一条全局兜底（transition/animation duration → 0.01ms !important），
 * 此前只在 e2e 里断言「过渡时长来自 --ui-dur-* 令牌」，**从没验证过 reduce 模式下真的收敛**：
 * 兜底规则写错选择器、或组件用 `animation` 简写覆盖掉 duration，测试都不会红。
 *
 * 做法：Playwright `emulateMedia({ reducedMotion: 'reduce' })` 后挂载真实原语
 * （Skeleton 脉冲 / SegmentedControl 滑块 / Button / Rating），读 computed：
 *  - 动画时长必须收敛到 ≤0.02s 且 iteration-count 为 1；
 *  - 过渡时长必须收敛到 ≤0.02s；
 *  - 关闭偏好后必须恢复有动效（证明测的不是「本来就没有动效」）。
 *
 * 运行：node apps/web/tests/probes/ui-motion-prefs.mjs
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const WEB_UI = fileURLToPath(new URL('../../../../packages/web-ui/src', import.meta.url));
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

/** 挂载动效相关原语（只挂一次，后续只改媒体偏好读 computed）。 */
await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Skeleton = (await import(`/@fs/${webUi}/skeleton/Skeleton.vue`)).default;
  const SegmentedControl = (await import(`/@fs/${webUi}/segmented/SegmentedControl.vue`)).default;
  const Button = (await import(`/@fs/${webUi}/button/Button.vue`)).default;
  const Rating = (await import(`/@fs/${webUi}/rating/Rating.vue`)).default;

  const root = document.createElement('div');
  root.id = 'ui-probe';
  root.style.cssText =
    'position:relative;z-index:5;padding:18px;background:var(--ui-page);color:var(--ui-ink)';
  document.body.appendChild(root);

  vue
    .createApp({
      render: () =>
        vue.h('div', { style: 'display:flex;flex-direction:column;gap:12px' }, [
          vue.h(Skeleton, { 'data-kind': 'skeleton', width: 200, height: 16 }),
          vue.h(SegmentedControl, {
            'data-kind': 'segmented',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
            modelValue: 'b',
            'onUpdate:modelValue': () => {},
          }),
          vue.h(Button, { 'data-kind': 'button' }, () => '按钮'),
          vue.h(Rating, { 'data-kind': 'rating', modelValue: 3, max: 5 }),
        ]),
    })
    .mount(root);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}, WEB_UI);

/** 读 motion 相关 computed（time 换算成秒，便于比较）。 */
const readMotion = () =>
  page.evaluate(() => {
    const seconds = (value) => {
      const first = (value ?? '0s').split(',')[0].trim();
      return first.endsWith('ms') ? Number.parseFloat(first) / 1000 : Number.parseFloat(first);
    };
    const pick = (selector) => document.querySelector(`#ui-probe [data-kind="${selector}"]`);
    const skeleton = pick('skeleton');
    const segmented = pick('segmented');
    const button = pick('button');
    const rating = pick('rating');
    const thumb = segmented?.querySelector('[aria-pressed="true"]') ?? segmented;
    const read = (el) => {
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        animationDuration: seconds(style.animationDuration),
        animationIterationCount: style.animationIterationCount,
        transitionDuration: seconds(style.transitionDuration),
      };
    };
    // 找到 SkeLeton 内部真正带脉冲动画的节点
    const pulse = skeleton?.querySelector('.ui-skeleton, [class*="animate"]') ?? skeleton;
    return {
      reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
      skeleton: read(pulse),
      segmented: read(thumb),
      button: read(button),
      rating: read(rating),
    };
  });

// ── A. reduce：所有动画/过渡收敛 ─────────────────────────────
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.waitForTimeout(200);
const reduced = await readMotion();
check(reduced.reduce, 'motion.reduce-active', String(reduced.reduce));
check(
  (reduced.skeleton?.animationDuration ?? 1) <= 0.02,
  'motion.reduce.skeleton-animation',
  `skeleton animationDuration=${reduced.skeleton?.animationDuration}s`,
);
check(
  (reduced.skeleton?.transitionDuration ?? 1) <= 0.02,
  'motion.reduce.skeleton-transition',
  `skeleton transitionDuration=${reduced.skeleton?.transitionDuration}s`,
);
check(
  ['1', '1, 1'].includes(reduced.skeleton?.animationIterationCount ?? ''),
  'motion.reduce.iteration-once',
  String(reduced.skeleton?.animationIterationCount),
);
check(
  (reduced.segmented?.transitionDuration ?? 1) <= 0.02,
  'motion.reduce.segmented-transition',
  `segmented transitionDuration=${reduced.segmented?.transitionDuration}s`,
);
check(
  (reduced.button?.transitionDuration ?? 1) <= 0.02,
  'motion.reduce.button-transition',
  `button transitionDuration=${reduced.button?.transitionDuration}s`,
);
check(
  (reduced.rating?.transitionDuration ?? 1) <= 0.02,
  'motion.reduce.rating-transition',
  `rating transitionDuration=${reduced.rating?.transitionDuration}s`,
);

// ── B. 关闭偏好：动效必须回来（证明 A 测的是收敛而不是「本来没有」）──
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.waitForTimeout(200);
const normal = await readMotion();
check(!normal.reduce, 'motion.restore-inactive', String(normal.reduce));
const restored = [normal.skeleton, normal.segmented, normal.button, normal.rating].filter(
  (item) => item && Math.max(item.animationDuration, item.transitionDuration) > 0.01,
);
check(
  restored.length >= 2,
  'motion.restore-durations',
  JSON.stringify([normal.skeleton, normal.segmented, normal.button, normal.rating]),
);

check(consoleErrors.length === 0, 'motion.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
