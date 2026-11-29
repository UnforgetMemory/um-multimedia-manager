/**
 * Platform id union —— contracts 侧的 `Provider` 别名。
 *
 * 与 apps/extension 的 `@/libraries/config` 各自派生自同一唯一源
 * （`@umm/domain` 的 `Platform.KNOWN`，两侧均为 `(typeof Platform.KNOWN)[number]`），
 * 构造上不可能漂移；app 侧保留同名 alias，避免 libraries 反向依赖本包。
 */
import { Platform } from '@umm/domain/platform/platform';

export type Provider = (typeof Platform.KNOWN)[number];
