import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * SPA toast 可访问性契约 —— 迁移到 @umm/web-ui 的 `UiToaster` 之后：
 *
 * - 扩展 `feature/ToastContainer.vue` 只负责「挂载一次 + 本地化关闭按钮可访问名」；
 * - live-region 语义（error/warn → alert/assertive，其余 status/polite）由 web-ui 的
 *   Toaster **逐条**渲染（其契约由 web-ui 自身的守卫/探针钉住）；
 * - 关闭按钮文案仍走 vue-i18n 三语键 `toast.closeNotification`。
 *
 * SFC 无法在本 runner 编译（precedent: douban-mark-dialog-a11y.spec.ts），因此断言源码契约
 * + 读取 web-ui Toaster 源码确认 role 映射单一来源。
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.resolve(HERE, '../../src/feature/ToastContainer.vue'), 'utf8');
const WEBUI_TOASTER = fs.readFileSync(
  path.resolve(HERE, '../../../../packages/web-ui/src/toast/Toaster.vue'),
  'utf8',
);
const localeSrc = (locale: string) =>
  fs.readFileSync(path.resolve(HERE, `../../src/libraries/locales/${locale}.ts`), 'utf8');

test.describe('SPA toast 渲染契约（web-ui UiToaster）', () => {
  test('ToastContainer 只挂载 UiToaster 并传本地化关闭名', () => {
    expect(SRC).toContain("import { UiToaster } from '@umm/web-ui'");
    expect(SRC).toContain('<UiToaster');
    expect(SRC).toContain(`:close-label="t('toast.closeNotification')"`);
    // 扩展不再自绘容器/条目：live region、暂停、行动按钮都由 web-ui 负责
    expect(SRC).not.toContain('aria-live');
    expect(SRC).not.toContain('toastAria');
    expect(SRC).not.toContain('TransitionGroup');
  });

  test('逐条 role/aria-live 映射在 web-ui Toaster 单一来源', () => {
    expect(WEBUI_TOASTER).toContain(
      `:role="toast.tone === 'warn' || toast.tone === 'error' ? 'alert' : 'status'"`,
    );
    expect(WEBUI_TOASTER).toContain(
      `:aria-live="toast.tone === 'warn' || toast.tone === 'error' ? 'assertive' : 'polite'"`,
    );
  });

  test('the close label resolves in every shipped locale', () => {
    expect(localeSrc('en')).toContain("'toast.closeNotification': 'Close notification'");
    expect(localeSrc('zh-CN')).toContain("'toast.closeNotification': '关闭通知'");
    expect(localeSrc('zh-TW')).toContain("'toast.closeNotification': '關閉通知'");
  });
});
