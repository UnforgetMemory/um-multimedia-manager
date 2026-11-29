import { expect, test } from '@playwright/test';
import {
  crashMessage,
  detectTarget,
  installCrashHandlers,
  type CrashEventTarget,
  type CrashReport,
} from '@umm/web/crash-handlers';
import {
  bannerText,
  CRASH_BANNER_ID,
  hideCrashBanner,
  showCrashBanner,
} from '@umm/web/crash-banner';

/**
 * 全局错误兜底。
 *
 * 真实缺口：web 应用此前**没有任何全局错误处理**（无 app.config.errorHandler、
 * 无 onErrorCaptured）。组件渲染期抛错时 Vue 会卸载该子树 → 用户看到白屏，
 * 既不知发生了什么也没有恢复入口。
 *
 * 注：window 派发相关用例走**注入的假 target**（`options.target`）——jsdom 与 Node
 * 有两套 Event 类，跨 realm `dispatchEvent` 会被拒绝（实测：`new Event()` 派发到
 * window 报 "parameter 1 is not of type 'Event'"，只有 `new window.Event()` 才行）。
 * 注入后既不碰全局，也不受 realm 影响。
 */
type FakeApp = { config: { errorHandler?: ((error: unknown) => void) | null } };

interface RecordingTarget extends CrashEventTarget {
  dispatch: (type: string, event: Record<string, unknown>) => void;
  listeners: () => number;
  removed: () => number;
}

function recordingTarget(): RecordingTarget {
  const handlers = new Map<string, (event: never) => void>();
  let removedCount = 0;
  return {
    addEventListener: (type, listener) => {
      handlers.set(type, listener);
    },
    removeEventListener: (type) => {
      if (handlers.delete(type)) removedCount += 1;
    },
    dispatch: (type, event) => {
      handlers.get(type)?.(event as never);
    },
    listeners: () => handlers.size,
    removed: () => removedCount,
  };
}

test.describe('crashMessage', () => {
  test('Error → name: message；空 message 用 name；非 Error 用 String', () => {
    expect(crashMessage(new Error('boom'))).toBe('Error: boom');
    expect(crashMessage(new TypeError('bad'))).toBe('TypeError: bad');
    expect(crashMessage(new Error(''))).toBe('Error');
    expect(crashMessage('plain string')).toBe('plain string');
    expect(crashMessage('')).toBe('unknown error');
    expect(crashMessage(undefined)).toBe('undefined');
    expect(crashMessage(42)).toBe('42');
  });
});

test.describe('installCrashHandlers', () => {
  test('组件渲染错误进入 errorHandler 并被记录/通知', () => {
    const reports: CrashReport[] = [];
    const app: FakeApp = { config: {} };
    const uninstall = installCrashHandlers(app, {
      record: (r) => reports.push(r),
      target: recordingTarget(),
    });
    try {
      expect(typeof app.config.errorHandler, '已安装 errorHandler').toBe('function');
      app.config.errorHandler!(new Error('render failed'));
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ source: 'render', message: 'Error: render failed' });
    } finally {
      uninstall();
    }
  });

  test('record 抛错不会让错误处理器自身崩溃（不递归）', () => {
    const app: FakeApp = { config: {} };
    const uninstall = installCrashHandlers(app, {
      record: () => {
        throw new Error('logging broke');
      },
      target: recordingTarget(),
    });
    try {
      expect(() => app.config.errorHandler!(new Error('boom'))).not.toThrow();
    } finally {
      uninstall();
    }
  });

  test('notify 抛错同样被吞掉', () => {
    const app: FakeApp = { config: {} };
    const uninstall = installCrashHandlers(app, {
      record: () => {},
      notify: () => {
        throw new Error('banner broke');
      },
      target: recordingTarget(),
    });
    try {
      expect(() => app.config.errorHandler!(new Error('boom'))).not.toThrow();
    } finally {
      uninstall();
    }
  });

  test('window error / unhandledrejection 被捕获并可卸载', () => {
    const reports: CrashReport[] = [];
    const app: FakeApp = { config: {} };
    const target = recordingTarget();
    const uninstall = installCrashHandlers(app, {
      record: (r) => reports.push(r),
      target,
    });
    try {
      expect(target.listeners(), '挂上两个监听').toBe(2);

      target.dispatch('error', { error: new RangeError('window boom') });
      target.dispatch('unhandledrejection', { reason: new Error('promise boom') });

      expect(reports.map((r) => r.source).sort()).toEqual(['unhandledrejection', 'window']);
      expect(reports.find((r) => r.source === 'window')?.message).toBe('RangeError: window boom');
    } finally {
      uninstall();
      reports.length = 0;
    }

    // 卸载后监听被移除
    expect(target.listeners()).toBe(0);
    expect(target.removed()).toBe(2);
    target.dispatch('error', { error: new Error('after uninstall') });
    expect(reports, '卸载后不再收').toHaveLength(0);
  });

  test('error 事件没有 error 字段时回落 message', () => {
    const reports: CrashReport[] = [];
    const app: FakeApp = { config: {} };
    const target = recordingTarget();
    const uninstall = installCrashHandlers(app, { record: (r) => reports.push(r), target });
    try {
      target.dispatch('error', { message: 'Script error.' });
      expect(reports[0]?.message).toBe('Script error.');
    } finally {
      uninstall();
    }
  });

  test('detectTarget：任何环境都返回可用的 target（绝不抛错）', () => {
    const target = detectTarget();
    expect(typeof target.addEventListener).toBe('function');
    expect(() => target.addEventListener('error', () => {})).not.toThrow();
    expect(() => target.removeEventListener('error', () => {})).not.toThrow();
  });
});

test.describe('崩溃横幅（纯 DOM，不依赖 Vue 应用）', () => {
  test('bannerText：三语 + 未知语言回落中文', () => {
    expect(bannerText('zh-CN').title).toBe('界面出错了');
    expect(bannerText('zh-TW').title).toBe('介面出錯了');
    expect(bannerText('en').title).toBe('Something went wrong');
    expect(bannerText('fr').title, '未知语言回落中文').toBe('界面出错了');
    // 每种语言都必须有重载按钮文案（否则用户无路可走）
    for (const locale of ['zh-CN', 'zh-TW', 'en']) {
      expect(bannerText(locale).reloadLabel.length).toBeGreaterThan(0);
    }
  });

  test('showCrashBanner：插入 alert 横幅，幂等不重复，可移除', () => {
    hideCrashBanner();
    try {
      expect(showCrashBanner('Error: boom', 'zh-CN')).toBe(true);
      const banner = globalThis.document.getElementById(CRASH_BANNER_ID);
      expect(banner, '横幅已插入').not.toBeNull();
      expect(banner!.getAttribute('role')).toBe('alert');
      expect(banner!.getAttribute('aria-live')).toBe('assertive');
      expect(banner!.textContent).toContain('界面出错了');
      expect(banner!.textContent).toContain('Error: boom');
      // 必须有重载入口
      expect(banner!.querySelector('button')?.textContent).toBe('重新加载');

      // 幂等：再次展示不新增节点，只更新文案
      expect(showCrashBanner('Error: second', 'zh-CN')).toBe(true);
      expect(globalThis.document.querySelectorAll(`#${CRASH_BANNER_ID}`)).toHaveLength(1);
      expect(globalThis.document.getElementById(CRASH_BANNER_ID)!.textContent).toContain(
        'Error: second',
      );

      hideCrashBanner();
      expect(globalThis.document.getElementById(CRASH_BANNER_ID)).toBeNull();
    } finally {
      hideCrashBanner();
    }
  });

  test('showCrashBanner：超长错误被截断（界面保持克制）', () => {
    hideCrashBanner();
    try {
      showCrashBanner('x'.repeat(500), 'en');
      const text = globalThis.document.getElementById(CRASH_BANNER_ID)!.textContent ?? '';
      expect(text.length).toBeLessThan(300);
      expect(text).toContain('Something went wrong');
      expect(text).toContain('Reload the page to recover.');
    } finally {
      hideCrashBanner();
    }
  });
});
