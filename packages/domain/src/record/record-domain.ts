/**
 * Record domain（记录域）——`{type}::{providerId}` 键与存储归类所用的域联合。
 *
 * 成员 = MediaTypeId（movie/tv/music/book/game）之外多一个 `'video'`：
 * Bilibili/YouTube 等视频站的记录归一到该域（Options 手动录入亦可产出）。
 * 刻意保持字面联合而不从 MediaTypeId 派生——'video' 是存储域概念而非媒体类型，
 * 两侧语义未来可能分叉。
 *
 * （P7 迁移，2026-10-09 自 `libraries/config.ts` 下沉；app 侧该冻结路径再导出，
 * 消费面不变。适配器层（platform-adapters）的 subject-keys 等模块需共用此类型。）
 */
export type Domain = 'movie' | 'tv' | 'music' | 'book' | 'game' | 'video';
