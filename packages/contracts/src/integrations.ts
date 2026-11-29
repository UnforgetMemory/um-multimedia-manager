/**
 * External integration wire shapes —— 第三方平台响应的线形（随消息跨界）。
 *
 * 定义在此以供 `messages.ts` 引用（契约包不得依赖 app 的 provider 实现）；
 * provider 侧（`provider/neodb/mapping`、`provider/sehuatang-cache/mapping`）
 * 从本模块导入并保持 re-export —— 既有冻结导入路径的消费面不变。
 */

/** NeoDB 书架项响应（NEODB_PUSH_RATING 的成功回执形状）。 */
export interface ShelfItemResponse {
  uuid: string; // shelf_item 的唯一 ID
  item: string; // 作品 UUID
  shelf_type: string; // complete/progress/wishlist
  rating: number; // 评分
  comment_text?: string; // 短评文字
  created_time: string; // 创建时间
  updated_time: string; // 更新时间
}

/** Sehuatang 详情缓存条目（SEHUATANG_CACHE_* 的线形）。 */
export interface SehuatangDetailCacheEntry {
  tid: string;
  imageUrl: string | null;
  magnetLink: string | null;
  cachedAt: number;
}
