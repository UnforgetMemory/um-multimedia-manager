/**
 * Toast 探针实验台（ADR-071）：浏览器 / 挂载 / 推送 / 读取几何与对比度的唯一实现。
 *
 * 原 `ui-toast.mjs` 622 行（超 600 行尺寸门禁），setup 与 read() 约 150 行被两条探针共用；
 * 拆分后这里只放机制，断言留在各自探针里——「同一条断言只能存在于一处」。
 */

import { createReporter } from './report.mjs';
import { startProbe, PROBE_PATHS } from './start-probe.mjs';

const WEB_UI = PROBE_PATHS.webUi;
const SHOTS = PROBE_PATHS.shots;

export const reporter = createReporter({ label: 'toast-lab' });
export const { check } = reporter;

const { browser, page, consoleErrors } = await startProbe({
  width: 1200,
  height: 900,
  openGallery: false,
  settleMs: 300,
});

const mountedMax = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Toaster = (await import(`/@fs/${webUi}/toast/Toaster.vue`)).default;
  const toastApi = await import(`/@fs/${webUi}/toast/use-toast.ts`);

  const root = document.createElement('div');
  root.id = 'ui-probe';
  document.body.appendChild(root);
  vue.createApp({ render: () => vue.h(Toaster, { closeLabel: '关闭提示' }) }).mount(root);

  window.__toastApi = toastApi;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { max: toastApi.MAX_TOASTS };
}, WEB_UI);

const push = (message, options) =>
  page.evaluate(({ text, opts }) => window.__toastApi.pushToast(text, opts), {
    text: message,
    opts: options,
  });

/*
 * 同屏上限是**导出契约**（README/QUALITY 都写「5 条」），所以挂在 lab 里对两条探针各验一次。
 * 拆 ADR-071 时这行曾被切丢（报文里没有 max-export 断言）——恢复它，并保留注释说明为什么在 lab。
 */
check(mountedMax.max === 5, 'toast.max-export', String(mountedMax.max));

const read = () =>
  page.evaluate(() => {
    // 应用自身也挂了 UiToaster（同一全局队列 ⇒ DOM 里会有两份）：只读探针根内的那一份
    const container = document.querySelector('#ui-probe > div');
    const items = container ? [...container.children].filter((el) => el.tagName === 'DIV') : [];
    const style = (el) => getComputedStyle(el);
    /** 颜色对比度（WCAG 相对亮度；alpha 先合成到白底——toast 表面为不透明令牌）。 */
    const parseColor = (value) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    };
    const composite = (fg) => {
      if (!fg) return null;
      if (fg.a >= 1) return fg;
      return {
        r: fg.r * fg.a + 255 * (1 - fg.a),
        g: fg.g * fg.a + 255 * (1 - fg.a),
        b: fg.b * fg.a + 255 * (1 - fg.a),
        a: 1,
      };
    };
    const luminance = (color) => {
      if (!color) return 0;
      const channel = (value) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const contrastOf = (fgValue, bgValue) => {
      const fg = composite(parseColor(fgValue ?? ''));
      const bg = composite(parseColor(bgValue ?? ''));
      if (!fg || !bg) return null;
      const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
      return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
    };
    return {
      containerExists: container !== null,
      containerAriaLive: container?.getAttribute('aria-live') ?? null,
      containerRole: container?.getAttribute('role') ?? null,
      count: items.length,
      items: items.map((item) => {
        const action = item.querySelector('[data-toast-action]');
        return {
          text: item.textContent
            .replace('×', '')
            .replace(/[✕⚠ℹ✓]/g, '')
            .trim(),
          iconSig: (() => {
            const svg = item.querySelector('svg');
            if (!svg) return null;
            return [...svg.children]
              .map((c) => c.getAttribute('d') ?? c.getAttribute('cx') ?? '')
              .join('|');
          })(),
          dataTone: item.getAttribute('data-tone'),
          role: item.getAttribute('role'),
          ariaLive: item.getAttribute('aria-live'),
          nestedLive: item.closest('[aria-live]') !== item,
          radius: style(item).borderTopLeftRadius,
          maxWidth: style(item).maxWidth,
          closeLabel: item.querySelector('button')?.getAttribute('aria-label') ?? null,
          actionLabel: item.querySelector('[data-toast-action]')?.textContent?.trim() ?? null,
          bg: style(item).backgroundColor,
          color: style(item).color,
          actionColor: action ? style(action).color : null,
          actionBorderWidth: action ? style(action).borderTopWidth : null,
          actionContrast: action
            ? contrastOf(style(action).color, style(item).backgroundColor)
            : null,
          itemRight: Math.round(item.getBoundingClientRect().right),
          actionRight: action ? Math.round(action.getBoundingClientRect().right) : null,
          viewportWidth: window.innerWidth,
          docScrollWidth: document.documentElement.scrollWidth,
        };
      }),
      fixed: container ? style(container).position : null,
      bottom: container ? style(container).bottom : null,
    };
  });

export { page, browser, consoleErrors, WEB_UI, SHOTS, push, read };

/** 清空队列并等退场收敛（各段之间复用；退场动画 ~150ms，留 200ms 余量）。 */
export async function clearToasts() {
  await page.evaluate(() => window.__toastApi.clearToasts());
  await page.waitForTimeout(200);
}

/** 断言控制台零错误（两条探针各自收口时调用，保持「该探针自己没制造噪声」的语义）。 */
export function checkNoConsoleErrors(id = 'toast.console') {
  check(consoleErrors.length === 0, id, JSON.stringify(consoleErrors.slice(0, 3)));
}
