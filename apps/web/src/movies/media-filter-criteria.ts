/**
 * 筛选语义的**唯一原语**（纯函数，零依赖）。
 *
 * 背景：筛选条件此前有三份手工实现——服务端 SQL、客户端谓词、dev mock。
 * §101/§104 的 parity 守卫能让漂移「变红」，但挡不住「加新维度时漏加一处」。
 * 这里把「与条目相关的判定」收敛成一个原语，供：
 * - 客户端谓词（`matchesMediaFilters`）直接调用；
 * - dev mock（`fetchMedia`）直接调用；
 * 服务端仍是独立 SQL（性能需要），但由 parity 守卫钉住它与本原语一致。
 *
 * 语义（与 server SQL 严格对齐）：
 * - kind/status 精确相等；
 * - q → title 或 originalTitle 的**子串**、ASCII 不区分大小写（SQLite LIKE 行为）；
 * - markIds → OR（命中任一标注即保留）；
 * - genres → OR（命中任一题材即保留）；
 * - minRating → `rating >= minRating`（0 视为不过滤）。
 */

/** 判定所需的最小条目形状（避免依赖完整契约类型，便于 mock 与谓词共用）。 */
export interface FilterableEntry {
  kind: string;
  title?: string | null;
  originalTitle?: string | null;
  status?: number;
  rating?: number;
  genres?: readonly string[];
  /** 该条目关联的标注 id。 */
  markIds?: readonly string[];
}

/** 判定所需的筛选面（与 MediaFilters 字段同构，但不含 sort/kind 之外的服务端概念）。 */
export interface FilterCriteria {
  kind?: string;
  status?: number;
  q?: string;
  markIds?: readonly string[];
  genres?: readonly string[];
  minRating?: number;
}

/**
 * ASCII 小写化：**只折叠 A–Z**，与 SQLite `LIKE` 的默认行为一致
 * （`String.prototype.toLowerCase` 对非 ASCII 也做转换，会造成与 SQL 不同的结果，
 * 例如 'İ'→'i̇'；中文无大小写所以不受影响，但混排文本会有差异）。
 */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
}

/** 条目是否满足全部筛选条件（AND 叠加，各维度内部为 OR）。 */
export function matchesCriteria(entry: FilterableEntry, criteria: FilterCriteria): boolean {
  if (criteria.kind !== undefined && entry.kind !== criteria.kind) return false;
  if (criteria.status !== undefined && entry.status !== criteria.status) return false;

  const q = asciiLower((criteria.q ?? '').trim());
  if (q !== '') {
    const title = asciiLower(entry.title ?? '');
    const original = asciiLower(entry.originalTitle ?? '');
    if (!title.includes(q) && !original.includes(q)) return false;
  }

  const markIds = criteria.markIds ?? [];
  if (markIds.length > 0) {
    const owned = entry.markIds ?? [];
    if (!owned.some((id) => markIds.includes(id))) return false;
  }

  const genres = criteria.genres ?? [];
  if (genres.length > 0) {
    const owned = entry.genres ?? [];
    if (!owned.some((genre) => genres.includes(genre))) return false;
  }

  const minRating = criteria.minRating ?? 0;
  if (minRating > 0 && (entry.rating ?? 0) < minRating) return false;

  return true;
}
