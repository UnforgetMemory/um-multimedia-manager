import { test, expect } from '@playwright/test';
import { focusableElements, trapTab } from '@umm/web-ui/composables/use-overlay';

/**
 * @umm/web-ui 浮层行为基元：Tab 环绕与可聚焦元素筛选。
 * Dialog / Drawer 共享该实现——这里钉住边界（空容器 / 首尾环绕 / 禁用元素过滤）。
 */
function build(root: HTMLElement): void {
  root.innerHTML = `
    <button id="a">a</button>
    <input id="b" />
    <button id="c" disabled>c</button>
    <a id="d" href="#x">d</a>
    <span tabindex="-1" id="e">e</span>
    <span aria-hidden="true" id="f">f</span>
    <textarea id="g"></textarea>
  `;
}

test.describe('@umm/web-ui use-overlay', () => {
  test('focusableElements：按文档顺序取可聚焦元素，过滤 disabled / tabindex=-1 / aria-hidden', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    build(root);
    const ids = focusableElements(root).map((el) => el.id);
    expect(ids).toEqual(['a', 'b', 'd', 'g']);
    root.remove();
  });

  test('focusableElements：容器内无可聚焦元素时返回空数组', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>纯文本</p><span tabindex="-1">x</span>';
    document.body.appendChild(root);
    expect(focusableElements(root)).toEqual([]);
    root.remove();
  });

  test('trapTab：末尾 Tab 环绕到首个；首个 Shift+Tab 环绕到末尾', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    build(root);
    const last = root.querySelector<HTMLElement>('#g')!;
    const first = root.querySelector<HTMLElement>('#a')!;

    last.focus();
    // jsdom baseline 未提供 KeyboardEvent 构造器：用最小事件桩（仅 trapTab 读取的字段）
    const forward = {
      key: 'Tab',
      shiftKey: false,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    trapTab(forward as unknown as KeyboardEvent, root);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    const backward = {
      key: 'Tab',
      shiftKey: true,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    trapTab(backward as unknown as KeyboardEvent, root);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    root.remove();
  });

  test('trapTab：非 Tab 键不拦截', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    build(root);
    const event = {
      key: 'Enter',
      shiftKey: false,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    trapTab(event as unknown as KeyboardEvent, root);
    expect(event.defaultPrevented).toBe(false);
    root.remove();
  });

  test('trapTab：Shadow DOM 内按 composed 焦点环绕（document.activeElement 只是 host）', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const root = document.createElement('div');
    shadow.appendChild(root);
    build(root);
    const first = root.querySelector<HTMLElement>('#a')!;
    const last = root.querySelector<HTMLElement>('#g')!;

    last.focus();
    expect(document.activeElement).toBe(host);
    expect(shadow.activeElement).toBe(last);

    const forward = {
      key: 'Tab',
      shiftKey: false,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    trapTab(forward as unknown as KeyboardEvent, root);
    expect(forward.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(first);

    host.focus();
    const backward = {
      key: 'Tab',
      shiftKey: true,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    trapTab(backward as unknown as KeyboardEvent, root);
    expect(backward.defaultPrevented).toBe(true);
    expect(shadow.activeElement).toBe(last);
    host.remove();
  });
});
