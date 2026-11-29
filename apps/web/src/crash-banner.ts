/**
 * 崩溃提示横幅：渲染期未捕获错误时的「救命 UI」。
 *
 * 背景：Vue 在组件渲染抛错时会**卸载该子树**；此前 web 应用没有任何全局错误处理，
 * 用户看到的是一片白（或半截页面），既不知道发生了什么，也没有任何操作入口。
 *
 * 这里的横幅**不依赖 Vue 应用本身**（直接操作 DOM）：如果错误来自根组件渲染，
 * Vue 应用可能已经挂不上了，任何「Vue 组件形式的提示」都会跟着消失。
 * 纯 DOM + 内联样式，保证在最坏情况下也能渲染。
 */

export const CRASH_BANNER_ID = 'umm-crash-banner';

export interface CrashBannerText {
  title: string;
  hint: string;
  reloadLabel: string;
  /** 「复制详情」按钮（把完整错误文本写进剪贴板，便于用户报 bug）。 */
  copyLabel: string;
  /** 复制成功后的按钮文案（短暂替换，给反馈）。 */
  copiedLabel: string;
}

/** 极简多语言（横幅必须在 i18n 不可用时也能显示，故不接 vue-i18n）。 */
const TEXT: Record<string, CrashBannerText> = {
  'zh-CN': {
    title: '界面出错了',
    hint: '可以重新加载页面恢复。',
    reloadLabel: '重新加载',
    copyLabel: '复制详情',
    copiedLabel: '已复制',
  },
  'zh-TW': {
    title: '介面出錯了',
    hint: '可以重新載入頁面恢復。',
    reloadLabel: '重新載入',
    copyLabel: '複製詳情',
    copiedLabel: '已複製',
  },
  en: {
    title: 'Something went wrong',
    hint: 'Reload the page to recover.',
    reloadLabel: 'Reload',
    copyLabel: 'Copy details',
    copiedLabel: 'Copied',
  },
};

export function bannerText(locale: string): CrashBannerText {
  return TEXT[locale] ?? TEXT['zh-CN']!;
}

/** 当前文档语言（`<html lang>` 由 App 维护；缺失时回落中文）。 */
function currentLocale(): string {
  const lang =
    typeof globalThis.document === 'undefined'
      ? ''
      : (globalThis.document.documentElement.lang ?? '');
  if (lang === '') return 'zh-CN';
  if (lang.startsWith('zh-TW') || lang === 'zh-Hant') return 'zh-TW';
  if (lang.startsWith('en')) return 'en';
  return 'zh-CN';
}

/**
 * 展示崩溃横幅（幂等：已存在则只更新文案，不重复插入）。
 * @returns 是否成功展示（无 document 环境返回 false）。
 */
/**
 * 复制文本到剪贴板的依赖（可注入，便于测试与「非安全上下文」降级）。
 *
 * 崩溃横幅的整个存在意义是「最坏情况下也能用」，所以剪贴板**不可用也必须无害**：
 * 拿不到 clipboard 就静默不做（不抛错、不弹窗）。
 */
export interface CrashBannerDeps {
  writeClipboard?: (text: string) => Promise<void>;
}

/** 默认实现：优先 `navigator.clipboard.writeText`；不可用则返回 rejected（由调用方吞掉）。 */
function defaultWriteClipboard(text: string): Promise<void> {
  const clipboard = globalThis.navigator?.clipboard;
  if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
    return Promise.reject(new Error('clipboard unavailable'));
  }
  return clipboard.writeText(text);
}

export function showCrashBanner(
  message: string,
  locale = currentLocale(),
  deps: CrashBannerDeps = {},
): boolean {
  const doc = globalThis.document;
  if (doc === undefined || doc.body === null) return false;
  const text = bannerText(locale);

  let banner = doc.getElementById(CRASH_BANNER_ID);
  if (banner === null) {
    banner = doc.createElement('div');
    banner.id = CRASH_BANNER_ID;
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'assertive');
    // 内联样式：崩溃时可能连应用 CSS 都没加载成功。
    banner.setAttribute(
      'style',
      [
        'position:fixed',
        'top:0',
        'left:0',
        'right:0',
        // 用叠层令牌（--ui-z-skip 是最高层，90）：崩溃横幅必须压在所有 UI 之上。
        // 兜底 2147483647 用于「主题 CSS 都没加载成功」的极端情况。
        'z-index:var(--ui-z-skip, 2147483647)',
        'padding:12px 16px',
        'background:#7f1d1d',
        'color:#fff',
        'font:14px/1.5 system-ui,sans-serif',
        'display:flex',
        'gap:12px',
        'align-items:center',
        'flex-wrap:wrap',
      ].join(';'),
    );
    doc.body.appendChild(banner);
  }

  banner.textContent = '';
  const title = doc.createElement('strong');
  title.textContent = `${text.title}: `;
  banner.appendChild(title);

  const detail = doc.createElement('span');
  // 只显示截断的短文案：完整堆栈进控制台，界面保持克制。
  detail.textContent = `${message.slice(0, 160)} — ${text.hint}`;
  banner.appendChild(detail);

  /**
   * 主操作「重新加载」排在**第一个**：崩溃时用户最需要的是恢复界面。
   *
   * 它带 `margin-left:auto` 把自己推到右侧，所以 DOM 顺序在前、视觉位置在右——
   * 这样既保持了既有测试/读屏「第一个按钮 = 主操作」的语义，也不影响布局。
   */
  const reload = doc.createElement('button');
  reload.type = 'button';
  reload.textContent = text.reloadLabel;
  reload.setAttribute(
    'style',
    'margin-left:auto;padding:4px 12px;border-radius:6px;border:1px solid #fff;background:transparent;color:#fff;font:inherit;cursor:pointer',
  );
  reload.addEventListener('click', () => {
    globalThis.location?.reload();
  });
  banner.appendChild(reload);

  /**
   * 次要操作「复制详情」：界面只显示截断文案（保持克制），但用户报 bug 时需要**完整**
   * 信息。按钮拿得到完整 `message`（未截断）；复制失败则静默无副作用。
   */
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.textContent = text.copyLabel;
  copy.setAttribute('data-crash-copy', '');
  copy.setAttribute(
    'style',
    'padding:4px 12px;border-radius:6px;border:1px solid #fff;background:transparent;color:#fff;font:inherit;cursor:pointer',
  );
  copy.addEventListener('click', () => {
    const write = deps.writeClipboard ?? defaultWriteClipboard;
    void Promise.resolve()
      .then(() => write(message))
      .then(
        () => {
          copy.textContent = text.copiedLabel;
        },
        () => {
          // 复制不可用（非安全上下文/权限被拒）：保持原样，不打扰用户
        },
      );
  });
  banner.appendChild(copy);

  return true;
}

/** 移除横幅（测试/恢复后清理）。 */
export function hideCrashBanner(): void {
  globalThis.document?.getElementById(CRASH_BANNER_ID)?.remove();
}

/** 供 `installCrashHandlers` 的 notify 直接使用。 */
export function reportCriticalCrash(report: { message: string }): void {
  showCrashBanner(report.message);
}
