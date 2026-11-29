/**
 * Settings mirror —— GET_SETTINGS / UPDATE_SETTINGS 消息的线形（字段名即存储键名）。
 *
 * app 侧物理键常量在 `@/libraries/config` 的 STORAGE_KEYS（一一对应）；
 * 本文件是字段集合的唯一类型源（W4 自 apps/extension/src/types/index.ts 迁入）。
 */

export interface WebDAVSettings {
  webdavUrl: string;
  webdavUsername: string;
  webdavPassword: string;
}

export interface NeoDBSettings {
  neodbToken: string;
}

/** Log level hierarchy — higher number = more restrictive */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface DebugSettings {
  debugEnabled?: boolean;
  logLevel?: LogLevel;
}

export interface AppSettings extends WebDAVSettings, NeoDBSettings, DebugSettings {
  autoSync?: boolean;
  autoSyncNeoDB?: boolean;
  syncInterval?: number;
  theme?: 'auto' | 'light' | 'dark';
  language?: string;
  notificationEnabled?: boolean;
  appearance?: 'auto' | 'light' | 'dark';
  accentColor?: string;
  grayColor?: string;
  sehuatangHideViewed?: boolean;
  /** 本地 server 根地址（形态 A 镜像推送目标；缺省回环 8787，P5-3）。 */
  localServerUrl?: string;
}
