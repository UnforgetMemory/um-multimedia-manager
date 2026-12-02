/**
 * 色花堂 overlay 共享常量（零依赖模块——早期入口与主入口都要引用，
 * 独立成文件避免早期入口为取一个 ID 而拖入整张样式表）。
 */

/** Shadow host 元素 ID（早期入口创建，主入口接管）。 */
export const SEHUATANG_OVERLAY_ID = 'umm-sht-overlay';

/**
 * overlay host 的页面级 z-index：高于 Discuz 自有固定元素（对话框/回顶部
 * 等 z 1000+ 量级），低于全局 light-DOM 弹层 .umm-overlay（2147483001，
 * 菜单/手动添加/查询面板仍浮现于 overlay 之上）。
 */
export const SEHUATANG_OVERLAY_Z_INDEX = 2147483000;

import { type EarlyLocale, resolveEarlyLocale } from '@/libraries/utils/early-locale';

export type { EarlyLocale };
export { resolveEarlyLocale };

/**
 * 首帧 loading 副标题（早期入口 document_start 与风控自建壳共用——单一事实源）。
 *
 * document_start 阶段不加载 i18n 运行时——引入完整 locale 表会让 ~8 kB 的
 * early bundle 膨胀数倍，故只内联这一条文案的 4 语言副本；风控页自建壳
 * （app-risk 的 createDetachedOverlay）在 i18n 初始化前同样需要它，复用
 * 同一份避免文案漂移。
 */
export const LOADING_SUBTITLE: Record<EarlyLocale, string> = {
  'en-US': 'Loading...',
  'zh-CN': '加载中...',
  'zh-HK': '載入中...',
  'zh-TW': '載入中...',
};
