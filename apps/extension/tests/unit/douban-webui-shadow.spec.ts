import { test, expect } from '@playwright/test';
import {
  BRIDGE_CSS,
  ensureWebuiShadowStyles,
  toShadowCss,
} from '@/scenario/douban/overlay/webui-shadow';

/**
 * @umm/web-ui 浮层样式通道（Shadow DOM）：
 * `:root` 重宿主、`--ui-*` 桥接、按 root 幂等注入（X106 重挂载不重复）。
 */
test.describe('@umm/web-ui shadow 样式通道', () => {
  test('toShadowCss：dark 选择器先重宿主，其余 :root → :host', () => {
    const input =
      ":root { --ui-page: #fff; }\n:root[data-theme='dark'] { --ui-page: #000; }\n@media (prefers-contrast: more) { :root { --ui-line: #000; } }";
    const output = toShadowCss(input);
    expect(output).toContain(":host([data-theme='dark'])");
    expect(output).not.toContain(':root[');
    expect(output.match(/:root/g)).toBeNull();
    expect(output).toContain(':host {');
    expect(output).toContain('@media (prefers-contrast: more)');
  });

  test('BRIDGE_CSS：核心令牌全部来自 --umm-* / 浮层刻度，不写死外观色', () => {
    for (const token of [
      '--ui-page: var(--umm-color-surface)',
      '--ui-ink: var(--umm-color-text-primary)',
      '--ui-brand: var(--umm-brand-accent)',
      // ADR-034 D4：几何不再被浮层收紧（回落到 web-ui 规范 30/36 + 10/12/16）
      '--ui-brand-solid: var(--umm-brand-accent)',
      '--ui-dur-fast: 120ms',
      '--ui-ease-standard: cubic-bezier(0.25, 0.1, 0.25, 1)',
      '--ui-ease-emphasized: cubic-bezier(0.2, 0.9, 0.1, 1)',
      // ADR-034 P2：状态四态走 iOS 派生语义层（wish=紫 / doing=「在看」蓝 / done=绿）
      '--ui-st-wish: var(--umm-color-status-wish)',
      '--ui-st-doing: var(--umm-color-status-watched)',
      '--ui-st-done: var(--umm-color-status-done)',
    ]) {
      expect(BRIDGE_CSS).toContain(token);
    }
    // ADR-034 D4：几何不再被浮层收紧（要么不声明，要么等于 web-ui 规范值）
    expect(BRIDGE_CSS).not.toContain('--ui-control-md:');
    expect(BRIDGE_CSS).not.toContain('--ui-radius-control:');
    expect(BRIDGE_CSS).toContain(":host([data-theme='dark'])");
    expect(BRIDGE_CSS).toContain('box-sizing: border-box');
  });

  test('ensureWebuiShadowStyles：注入一次且幂等（重挂载不重复）', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });

    expect(ensureWebuiShadowStyles(shadow, '.bg-surface { color: red; }')).toBe(true);
    const injected = shadow.querySelectorAll('style[data-umm-webui-css]');
    expect(injected.length).toBe(1);
    const css = injected[0]!.textContent ?? '';
    expect(css).toContain('--ui-brand: var(--umm-brand-accent)');
    expect(css).toContain('.bg-surface { color: red; }');
    expect(css).not.toContain(':root');

    expect(ensureWebuiShadowStyles(shadow, '.bg-surface { color: red; }')).toBe(false);
    expect(shadow.querySelectorAll('style[data-umm-webui-css]').length).toBe(1);
    host.remove();
  });

  test('ensureWebuiShadowStyles：已有注入标记时直接跳过', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const preset = document.createElement('style');
    preset.dataset.ummWebuiCss = '1';
    preset.textContent = 'x';
    shadow.appendChild(preset);
    expect(ensureWebuiShadowStyles(shadow, 'y')).toBe(false);
    expect(shadow.querySelectorAll('style[data-umm-webui-css]').length).toBe(1);
    host.remove();
  });
});
