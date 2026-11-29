import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 轻提示栈在「连续增删」期间的布局稳定性。
 *
 * 缺陷背景（X132，用 e2e 取证）：删标注后 500ms 内会连续发生「旧条退场 → 进度条进场 →
 * 进度条退场 → 错误条进场」，每次增删都触发 `.ui-toast-move` 补位过渡。实测关闭按钮的
 * y 坐标从 677 一路移到 653（多个不同位置），条目在**用户指针下方滑动** ⇒ 瞄准行不通、
 * 真实点击可能落空；Playwright 也因此反复判 `element is not stable` 直到超时。
 *
 * 修法：指针或焦点进入提示栈时**冻结补位动画**（与既有 `mouseenter → pauseToasts` 的
 * 「用户已在看提示」语义一致）。
 *
 * 为什么用静态 CSS 断言：jsdom 没有真实布局，测不出位置变化；而这条规则的**存在性**
 * 正是行为的前提——规则被删掉，缺陷就会回来（修复后同一 e2e 连跑 6 次全绿，修复前
 * 3 次里 1 次失败）。
 */
const REPO_ROOT = path.resolve(process.cwd(), '..', '..');
const TOASTER = path.join(REPO_ROOT, 'packages', 'web-ui', 'src', 'toast', 'Toaster.vue');
const STYLES = path.join(REPO_ROOT, 'packages', 'web-ui', 'src', 'component-styles.css');

test.describe('轻提示栈的补位动画稳定性', () => {
  test('容器带 ui-toasts 标记类（CSS 规则的挂载点）', () => {
    const toaster = readFileSync(TOASTER, 'utf8');
    expect(toaster, '容器必须有 ui-toasts 类').toContain('ui-toasts');
    // 该类必须出现在容器的 class 上，而不是随便某个字符串里
    expect(toaster).toMatch(/class="ui-toasts[^"]*"/);
  });

  test('指针/焦点在提示栈内时冻结 .ui-toast-move 过渡', () => {
    const styles = readFileSync(STYLES, 'utf8');
    // 规则存在
    expect(styles, 'hover 冻结').toMatch(/\.ui-toasts:hover\s+\.ui-toast-move/);
    expect(styles, '键盘焦点同样冻结').toMatch(/\.ui-toasts:focus-within\s+\.ui-toast-move/);
    // 语义必须是「取消过渡」——写成别的属性等于没修
    const block = styles.slice(styles.indexOf('.ui-toasts:hover'));
    const ruleBody = block.slice(block.indexOf('{'), block.indexOf('}') + 1);
    expect(ruleBody, '必须真的关掉过渡').toMatch(/transition:\s*none/);
  });

  test('进/出场过渡本身仍然保留（不能为了稳定把动画全删）', () => {
    const styles = readFileSync(STYLES, 'utf8');
    expect(styles, '入场过渡仍在').toContain('.ui-toast-enter-active');
    expect(styles, '出场过渡仍在').toContain('.ui-toast-leave-active');
    expect(styles, '补位过渡仍在').toMatch(/\.ui-toast-move\s*\{[^}]*transition/);
  });
});
