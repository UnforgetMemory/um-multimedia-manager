/**
 * IMDb tt-id 识别（纯函数，domain 层）。
 *
 * 从任意文本中提取 tt-xxx 形式的 IMDb id。支持三种形态：
 * - 完整链接： https://www.imdb.com/title/tt0111161/
 * - 标签形态： IMDb: tt0111161 / IMDb：tt0111161（半角/全角冒号）
 * - 裸 id：    tt0111161
 *
 * 归属说明（Phase 7 迁移，2026-10-09）：原置于 app 的 `libraries/utils/`，
 * 现有两个消费面——扩展的搜索查询归一化器（libraries）与
 * `@umm/platform-adapters` 的 IMDb 适配器（搜索结果条目提 id）——后者无法
 * 触及 app 源码，故下沉 domain：它是**无框架依赖的标识解析**（恰属域侧
 * 「外部平台标识」语义），且 libraries→domain、adapters→domain 均为合法方向。
 * app 侧 `libraries/utils/imdb-id.ts` 保留同名薄再导出（冻结导入路径）。
 */

/** 完整 imdb.com 链接或 tt-id 文本 */
const IMDB_LINK_RE = /imdb\.com\/title\/(tt\d+)/i;
/** "IMDb: ttxxx" / "IMDb：ttxxx" 标签形态（半角/全角冒号） */
const IMDB_LABEL_RE = /(?:IMDb|imdb)\s*[:：]?\s*(tt\d{5,})/i;
/** 裸 tt-id（5+ 位数字，避免 tt123 之类误报） */
const BARE_TT_RE = /\b(tt\d{5,})\b/i;

/** Extract a tt-xxx IMDb id from arbitrary text; null when absent. */
export function extractImdbIdFromText(text: string): string | null {
  if (!text) return null;
  const link = text.match(IMDB_LINK_RE)?.[1];
  if (link) return link.toLowerCase();
  const label = text.match(IMDB_LABEL_RE)?.[1];
  if (label) return label.toLowerCase();
  const bare = text.match(BARE_TT_RE)?.[1];
  if (bare) return bare.toLowerCase();
  return null;
}
