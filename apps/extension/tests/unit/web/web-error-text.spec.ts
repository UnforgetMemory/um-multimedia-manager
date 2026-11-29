import { test, expect } from '@playwright/test';
import { describeError, isNetworkError } from '@umm/web/error-text';

/**
 * apps/web 错误文案分流：网络层 / 裸状态码 / 服务端人话。
 *
 * 动因：中文界面里曾直接冒出英文 `Failed to fetch`（fetch 的 TypeError）与裸 `HTTP 502`
 * （vite proxy 失败、无 JSON 错误体），对用户既无信息量也无行动指引。
 */

/** 极简 t：只覆盖本模块用到的两个键，并按 vue-i18n 的方式做 {status} 插值。 */
function createT(messages: Record<string, string>) {
  return (key: string, named?: Record<string, string | number>): string => {
    const template = messages[key];
    if (template === undefined) throw new Error(`missing i18n key: ${key}`);
    return Object.entries(named ?? {}).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
      template,
    );
  };
}

const t = createT({
  'error.network': '网络连接失败：请确认本地 server 已启动。',
  'error.http': '服务返回 HTTP {status}：请确认本地 server 已启动，或稍后重试。',
});

test.describe('apps/web 错误文案', () => {
  test('isNetworkError：只认网络层异常，不误伤状态码', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new Error('NetworkError when attempting to fetch resource.'))).toBe(true);
    expect(isNetworkError(new Error('Load failed'))).toBe(true);
    expect(isNetworkError(new Error('fetch failed'))).toBe(true);
    expect(isNetworkError(new Error('NET::ERR_CONNECTION_REFUSED'))).toBe(true);
    expect(isNetworkError(new Error('HTTP 502'))).toBe(false);
    expect(isNetworkError(new Error('HTTP 500: 数据库被锁定'))).toBe(false);
    expect(isNetworkError('普通字符串错误')).toBe(false);
  });

  test('网络层异常 → 本地化「网络连接失败」，不泄漏英文原文', () => {
    const text = describeError(new TypeError('Failed to fetch'), t);
    expect(text).toBe('网络连接失败：请确认本地 server 已启动。');
    expect(text).not.toMatch(/Failed to fetch/i);
  });

  test('裸状态码 → 本地化并带上 status（插值不能丢）', () => {
    const text = describeError(new Error('HTTP 502'), t);
    expect(text).toBe('服务返回 HTTP 502：请确认本地 server 已启动，或稍后重试。');
    expect(text).toContain('502');
  });

  test('服务端给了错误体 → 去掉 HTTP 前缀，保留服务端人话', () => {
    expect(describeError(new Error('HTTP 500: 数据库被锁定，请稍后重试'), t)).toBe(
      '数据库被锁定，请稍后重试',
    );
    expect(describeError(new Error('HTTP 409:  版本冲突  '), t)).toBe('版本冲突');
  });

  test('其余异常原样透出；非 Error 值走 String()', () => {
    expect(describeError(new Error('保存失败'), t)).toBe('保存失败');
    expect(describeError('纯字符串', t)).toBe('纯字符串');
    expect(describeError(42, t)).toBe('42');
  });
});
