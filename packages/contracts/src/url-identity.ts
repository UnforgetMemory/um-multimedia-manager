/**
 * UrlIdentity —— 记录 URL 身份形状（跨层共享）。
 *
 * （P7 迁移，2026-10-09 自 app `types/index.ts` 下沉：平台适配器
 * （platform-adapters）的 cross-platform-links 等模块需共用；W4 时「仅 app 用」
 * 的前提已被适配器需求推翻。app 侧 `@/types` 冻结再导出，消费面不变。）
 */
import type { Provider } from './platform';

export interface UrlIdentity {
  platform: Provider;
  type: string; // movie / tv / music / book
  providerId: string; // Platform-specific ID
  url: string; // Canonical URL
}
