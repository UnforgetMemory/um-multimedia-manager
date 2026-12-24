/**
 * apps/web 轻量 i18n 运行时（ADR-041）。
 *
 * 背景：vue-i18n 在本 SPA 里只用到「扁平键查表 + `{name}` 插值 + 英语单复数 + 响应式 locale」，
 * 却让首屏 JS 多背约 18 KiB gzip（审计实测：换成轻量 shim 后 initial gzip 可降 ~16%）。
 * 因此 Web 端改由本模块承担运行时；**词典仍是 locales/index.ts 的三语扁平键（单一事实源）**，
 * 校验（键集一致 / en 纯 ASCII / 首帧标题一致）继续由 web-locales.spec 钉住。
 *
 * 刻意不支持（全仓零消费；将来若需要再评估引回 vue-i18n）：
 * - linked messages（`@:key`）
 * - 自定义 plural rule（只支持英语 2 形态 `单数 | 复数`）
 * - number / datetime formats（本地化时间由 Intl + locale.value 直接做）
 *
 * 与 vue-i18n 对齐的语义：
 * - 缺失键回落 zh-CN，再缺则渲染键名本身；
 * - `t(key, { count })` 走复数选择：en `count === 1` 取单数形态，其余取复数；zh 只取第一形态。
 */
import { ref, type Ref } from 'vue';
import { LOCALES, MESSAGES, type WebLocale } from './locales';

export type TranslateParams = Record<string, unknown>;
export type Translate = (key: string, named?: TranslateParams) => string;

/** 当前界面语言（响应式：切换后所有在渲染期调用 t() 的组件自动重渲染）。 */
const locale = ref<WebLocale>('zh-CN');

export function getLocale(): Ref<WebLocale> {
  return locale;
}

export function setLocale(next: WebLocale): void {
  locale.value = next;
}

/**
 * 视图级词典注册（ADR-120）：功能 chunk 自带文案，加载时并入全局扁平表。
 *
 * 为什么：首屏只该背壳的文案；把数据仓库这类按需视图的 60+ 键塞进主词典会让
 * 首屏 gzip 越过棘轮预算（实测 +0.85 KB 就超 74 KiB）。视图 chunk 同步注册再渲染，
 * 首帧文案已就位；主词典保持与首屏功能同规模。
 */
export function registerMessages(extra: Record<WebLocale, Record<string, string>>): void {
  for (const target of LOCALES) Object.assign(MESSAGES[target], extra[target]);
}

/** 英语 2 形态复数选择；无管道符或非英语/无 count 时取第一形态。 */
function selectPlural(raw: string, named: TranslateParams, target: WebLocale): string {
  if (!raw.includes('|')) return raw;
  const forms = raw.split('|').map((form) => form.trim());
  const count = named['count'];
  if (target !== 'en' || typeof count !== 'number') return forms[0] ?? raw;
  return count === 1 ? (forms[0] ?? raw) : (forms[1] ?? forms[0] ?? raw);
}

function interpolate(raw: string, named: TranslateParams): string {
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = named[name];
    return value === undefined ? placeholder : String(value);
  });
}

/**
 * 纯解析函数：给定语言 + 键 + 参数返回最终文案。
 * 不依赖 Vue 运行时，便于单测（web-locales.spec）与错误兜底路径复用。
 */
export function resolveMessage(
  target: WebLocale,
  key: string,
  named: TranslateParams = {},
): string {
  const raw = MESSAGES[target]?.[key] ?? MESSAGES['zh-CN']?.[key] ?? key;
  return interpolate(selectPlural(raw, named, target), named);
}

/** 当前语言下的翻译（渲染期调用会被 locale ref 追踪）。 */
export const t: Translate = (key, named) => resolveMessage(locale.value, key, named);

/**
 * 与 vue-i18n `useI18n()` 同形状（`t` + `locale`），消费方只改 import 路径、调用面零改动。
 */
export function useI18n(): { t: Translate; locale: Ref<WebLocale> } {
  return { t, locale };
}
