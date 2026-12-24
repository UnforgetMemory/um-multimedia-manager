import { test, expect } from '@playwright/test';
import { LOCALES, MESSAGES, type WebLocale } from '@umm/web/locales';
import { registerMessages, resolveMessage } from '@umm/web/i18n';
import { WAREHOUSE_MESSAGES } from '@umm/web/warehouse/locales';

/**
 * 数据仓库的视图级词典（ADR-120：按需 chunk 注册，主词典只留壳文案）。
 *
 * 守卫：三语键集一致、en 纯 ASCII、中文无复数管道、与主词典不撞键、
 * 占位符实际可插值；注册函数幂等并真的把键并入解析表。
 */
test.describe('数据仓库视图词典', () => {
  // 最后一个用例会临时改写全局 MESSAGES（验证注册函数），必须串行执行。
  test.describe.configure({ mode: 'serial' });

  test('三语键集严格一致且非空（防漏译）', () => {
    const keysOf = (locale: WebLocale) => Object.keys(WAREHOUSE_MESSAGES[locale]).sort();
    const base = keysOf('zh-CN');
    expect(base.length).toBeGreaterThan(40);
    for (const locale of LOCALES) {
      expect(keysOf(locale), `${locale} 键集不一致`).toEqual(base);
      for (const key of base) expect(WAREHOUSE_MESSAGES[locale][key], key).toBeTruthy();
    }
  });

  test('键带 warehouse. 前缀且不与主词典撞键；en 纯 ASCII', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(WAREHOUSE_MESSAGES[locale])) {
        expect(key, `${locale} 键名`).toMatch(/^warehouse\./);
        expect(MESSAGES[locale][key], `${locale}.${key} 与主词典重复`).toBeUndefined();
        if (locale === 'en') expect(value, key).toMatch(/^[\x00-\x7F]+$/);
      }
    }
  });

  test('中文文案无复数管道；占位符齐全（渲染面由 web e2e 覆盖）', () => {
    for (const locale of ['zh-CN', 'zh-TW'] as const) {
      for (const [key, value] of Object.entries(WAREHOUSE_MESSAGES[locale])) {
        expect(value.includes('|'), `${locale}.${key} 出现管道字面量`).toBe(false);
      }
    }
    for (const locale of LOCALES) {
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.search.summary'], locale).toContain('{count}');
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.search.summary'], locale).toContain('{query}');
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.distribution.value'], locale).toContain(
        '{percent}',
      );
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.kinds.average'], locale).toContain('{value}');
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.search.rating'], locale).toContain('{rating}');
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.activity.hint'], locale).toContain('{count}');
      expect(WAREHOUSE_MESSAGES[locale]['warehouse.activity.count'], locale).toContain('{count}');
    }
  });

  test('registerMessages：并集生效且重复注册幂等（不残留测试键）', () => {
    const probes = {
      'zh-CN': { 'warehouse.__probe': '探针' },
      'zh-TW': { 'warehouse.__probe': '探針' },
      en: { 'warehouse.__probe': 'probe' },
    } as const;
    try {
      registerMessages(WAREHOUSE_MESSAGES);
      registerMessages(probes);
      expect(resolveMessage('zh-CN', 'warehouse.__probe')).toBe('探针');
      expect(resolveMessage('en', 'warehouse.__probe')).toBe('probe');
      registerMessages(probes);
      expect(resolveMessage('zh-TW', 'warehouse.__probe')).toBe('探針');
      expect(resolveMessage('en', 'warehouse.activity.count', { count: 1 })).toBe('1 event');
      expect(resolveMessage('en', 'warehouse.activity.count', { count: 2 })).toBe('2 events');
    } finally {
      for (const locale of LOCALES) {
        delete MESSAGES[locale]['warehouse.__probe'];
        for (const key of Object.keys(WAREHOUSE_MESSAGES[locale])) delete MESSAGES[locale][key];
      }
    }
    expect(resolveMessage('zh-CN', 'warehouse.__probe')).toBe('warehouse.__probe');
  });
});
