import { test, expect } from '@playwright/test';
import { defineGlobal, initFileSandbox } from '../helpers/global-sandbox';
import { JSDOM } from 'jsdom';
import {
  CRASH_BANNER_ID,
  bannerText,
  hideCrashBanner,
  showCrashBanner,
} from '@umm/web/crash-banner';

/**
 * 崩溃横幅的「复制详情」入口。
 *
 * 背景：横幅为了「界面保持克制」只显示截断 160 字符的消息，完整堆栈只进 console。
 * 用户报 bug 时因此给不出堆栈——支持性缺口。补一个复制按钮，把**完整**文本写进剪贴板。
 *
 * 设计约束（横幅的全部意义是「最坏情况下也能用」）：
 * - 剪贴板不可用（非安全上下文 / 权限被拒 / jsdom 无实现）时**必须无害**：不抛错、不弹窗；
 * - 复制成功给反馈（按钮变「已复制」），失败保持原样；
 * - 三语文案齐全（横幅不接 vue-i18n，自带内联表）。
 */
initFileSandbox();
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.com/' });
defineGlobal('document', dom.window.document);
defineGlobal('location', dom.window.location);

const doc = dom.window.document;

/** 取横幅内的复制按钮。 */
function copyButton(): HTMLButtonElement | null {
  return doc.querySelector(`#${CRASH_BANNER_ID} [data-crash-copy]`);
}

/** 等待微任务队列跑完（复制回调是异步链）。 */
async function flush(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

test.describe('崩溃横幅：复制详情', () => {
  test('三语文案都带 copyLabel / copiedLabel（缺一就会显示 undefined）', () => {
    for (const locale of ['zh-CN', 'zh-TW', 'en', 'unknown-locale']) {
      const text = bannerText(locale);
      expect(text.copyLabel, `${locale} copyLabel`).toBeTruthy();
      expect(text.copiedLabel, `${locale} copiedLabel`).toBeTruthy();
      expect(text.copyLabel).not.toBe(text.copiedLabel);
    }
  });

  test('横幅带复制按钮，点击后把**完整**（未截断）文本交给剪贴板', async () => {
    hideCrashBanner();
    try {
      const long = `Error: ${'x'.repeat(400)}`;
      const written: string[] = [];
      showCrashBanner(long, 'zh-CN', {
        writeClipboard: (text) => {
          written.push(text);
          return Promise.resolve();
        },
      });
      const button = copyButton();
      expect(button, '必须有复制按钮').not.toBeNull();
      expect(button!.textContent).toBe('复制详情');

      // 界面上是截断的，剪贴板里必须是完整的——这正是本功能的意义
      const bannerText_ = doc.getElementById(CRASH_BANNER_ID)!.textContent ?? '';
      expect(bannerText_.length, '界面文案仍是克制的').toBeLessThan(300);

      button!.click();
      await flush();
      expect(written, '写入一次').toHaveLength(1);
      expect(written[0], '写的是完整文本').toBe(long);
      expect(written[0]!.length).toBeGreaterThan(300);
      expect(button!.textContent, '给成功反馈').toBe('已复制');
    } finally {
      hideCrashBanner();
    }
  });

  test('剪贴板失败时静默无副作用（不抛错、按钮文案不变）', async () => {
    hideCrashBanner();
    try {
      showCrashBanner('Error: boom', 'en', {
        writeClipboard: () => Promise.reject(new Error('clipboard unavailable')),
      });
      const button = copyButton();
      expect(button!.textContent).toBe('Copy details');
      button!.click();
      await flush();
      // 失败不应改文案，也不应移除横幅
      expect(button!.textContent, '失败保持原样').toBe('Copy details');
      expect(doc.getElementById(CRASH_BANNER_ID), '横幅仍在').not.toBeNull();
    } finally {
      hideCrashBanner();
    }
  });

  test('没有注入且环境无 clipboard 时点击也不崩（jsdom 真实现场）', async () => {
    hideCrashBanner();
    try {
      // 不传 deps：走 defaultWriteClipboard，而 jsdom 的 navigator 通常没有 clipboard
      showCrashBanner('Error: boom', 'zh-CN');
      const button = copyButton();
      expect(() => button!.click()).not.toThrow();
      await flush();
      // 要么成功（环境有 clipboard）要么静默失败，但绝不留下异常状态
      expect(doc.getElementById(CRASH_BANNER_ID)).not.toBeNull();
    } finally {
      hideCrashBanner();
    }
  });

  test('幂等再展示时复制按钮仍只有一个（不叠加）', () => {
    hideCrashBanner();
    try {
      showCrashBanner('Error: first', 'zh-CN');
      showCrashBanner('Error: second', 'zh-CN');
      expect(doc.querySelectorAll(`#${CRASH_BANNER_ID} [data-crash-copy]`)).toHaveLength(1);
      expect(doc.getElementById(CRASH_BANNER_ID)!.textContent).toContain('Error: second');
    } finally {
      hideCrashBanner();
    }
  });
});
