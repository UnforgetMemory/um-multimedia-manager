/**
 * 平台×媒体类型「一类型一表」的命名与派生（2026-10-11 设计裁定）。
 *
 * 写入线收扩展存量形状 `'<provider>_records'` + 键 `'{type}::{providerId}'`；
 * 目标表 = `<provider>_<type>`（如 douban_records + movie::1292052 → douban_movie）。
 * 查询/列举面直接以表名寻址。
 *
 * 安全边界：SQLite 表名**不可参数化**，故所有表名/组件在此严格白名单
 * （`[a-z0-9_]+`）校验后，调用方才以带引号标识符拼接；派生失败一律返回 null
 * （边界调用方按 400 / 拒绝处理，绝不静默落表）。
 */
const RECORDS_SUFFIX = '_records';
const TABLE_COMPONENT = /^[a-z0-9_]+$/;

/** provider 组件校验（裸名或带 `_records` 尾均可——仓储兼容 app 适配器的裸 provider 调用）。 */
export function providerName(store: string): string | null {
  const bare = store.endsWith(RECORDS_SUFFIX) ? store.slice(0, -RECORDS_SUFFIX.length) : store;
  return TABLE_COMPONENT.test(bare) ? bare : null;
}

/** 从写入线 store 名派生 provider（要求 `_records` 尾——ingest 线专用）；非法返回 null。 */
export function providerFromStore(store: string): string | null {
  if (!store.endsWith(RECORDS_SUFFIX)) return null;
  return providerName(store);
}

/** 从键派生 type（`movie::1292052` → `movie`）；非法返回 null。 */
export function typeFromKey(key: string): string | null {
  const sep = key.indexOf('::');
  if (sep <= 0) return null;
  const type = key.slice(0, sep);
  return TABLE_COMPONENT.test(type) ? type : null;
}

/** 表名 = `<provider>_<type>`；任一组件非法返回 null（调用方按 400 处理）。 */
export function tableForEntry(store: string, key: string): string | null {
  const provider = providerName(store);
  const type = typeFromKey(key);
  if (!provider || !type) return null;
  return `${provider}_${type}`;
}

/** 校验现成表名（查询面/迁移）：`[a-z0-9_]+` 且不以旧形状 `_records` 结尾。 */
export function isTableName(name: string): boolean {
  return TABLE_COMPONENT.test(name) && !name.endsWith(RECORDS_SUFFIX);
}

/** 某 provider 的表名前缀（用于 sync 权威全集扫描：未出现的类型表整体清空）。 */
export function tablePrefix(provider: string): string {
  return `${provider}_`;
}
