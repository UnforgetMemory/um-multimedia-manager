/**
 * UMM 配置常量
 * 从 Tampermonkey 脚本迁移而来,适配 Chrome Extension 环境
 */

import { Platform } from '@umm/domain/platform/platform';

// ==================== Storage Key Constants ====================

/**
 * chrome.storage.local 存储键 — AppSettings 字段名即键名
 * AppSettings 类型定义在 @umm/contracts/settings（经 @/types 再导出），字段名与键名一一对应
 */
export const STORAGE_KEYS = {
  WEBDAV_URL: 'webdavUrl',
  WEBDAV_USERNAME: 'webdavUsername',
  WEBDAV_PASSWORD: 'webdavPassword',
  NEODB_TOKEN: 'neodbToken',
  AUTO_SYNC: 'autoSync',
  AUTO_SYNC_NEO_DB: 'autoSyncNeoDB',
  SYNC_INTERVAL: 'syncInterval',
  THEME: 'theme',
  LANGUAGE: 'language',
  NOTIFICATION_ENABLED: 'notificationEnabled',
  APPEARANCE: 'appearance',
  ACCENT_COLOR: 'accentColor',
  GRAY_COLOR: 'grayColor',
  DEBUG_ENABLED: 'debugEnabled',
  LOG_LEVEL: 'logLevel',
  SEHUATANG_HIDE_VIEWED: 'sehuatangHideViewed',
  LOCAL_SERVER_URL: 'localServerUrl',
} as const;

// 类型定义
// Domain 已下沉 @umm/domain/record/record-domain（P7 迁移，2026-10-09；适配器层
// subject-keys 等需共用）；此处冻结再导出，消费面不变。
export type { Domain } from '@umm/domain/record/record-domain';
// Provider 派生自 Platform.KNOWN — 单一平台清单来源,避免手工维护漂移。
// （@umm/contracts/platform 有同构派生 alias；两侧同源 Platform.KNOWN，构造上不漂移。）
export type Provider = (typeof Platform.KNOWN)[number];
