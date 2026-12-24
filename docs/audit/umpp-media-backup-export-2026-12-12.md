# umpp 报告 — 媒体库备份导出（2026-12-12，round 6）

> 目标继续：app/web + backend 全链路真实业务与数据可携带性。umreview 见 `docs/audit/umreview-media-backup-export-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

记录镜像已有整库导出/回灌；media 主体、平台关联与标注没有可下载快照。误删（ADR-123 真删除）、换机、迁移前缺少「先导出再删」的兜底；后续导入也缺稳定格式。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | `MediaBackupResponse`：formatVersion 1 / exportedAt / marks / media{media,links,markIds} | ADR-125 D1 |
| 应用 | `exportLibraryBackup(at)`：按 200 分页取全量主体，批量 links/marks；marks 定义一次查 | ADR-125 D2 |
| 路由 | `GET /api/media/backup` 只读、`Cache-Control: no-store`；静态路由先于 `/:id` | ADR-125 D1 |
| Web | 数据仓库页头「导出备份」→ 下载 JSON（复用 `downloadJson`）、loading/toast/错误 | ADR-125 D4 |
| 测试 | server 空库/完整快照/路由优先级；warehouse 客户端路径；真下载解析 | 行为变更 |

## 3. 变更文件

- 契约/应用/路由：`packages/contracts/src/api-media.ts`、`packages/application/src/media-ops.ts`、`apps/server/src/routes/media.ts`
- Web：`apps/web/src/warehouse/{api.ts,WarehouseView.vue,locales.ts,warehouse.css}`（入口放仓库视图，不占首屏）
- 测试：`server-api-media-backup.spec.ts`、`web-warehouse-api.spec.ts`、`web-warehouse-backup.spec.ts`、`web-movies-api.spec.ts`（移出 movies 客户端测试）
- 文档：`docs/adr/ADR-125-media-backup-export.md`、AGENTS、CHANGELOG、QUALITY

## 4. 波次与验证

| 波 | 内容 | 证据 |
| --- | --- | --- |
| W1 | 契约/应用/路由 | server：空库 formatVersion/exportedAt、完整快照 marks/links/markIds、`/backup` 不被 `/:id` 吞 |
| W2 | Web 入口 | 数据仓库页头按钮；`/api/media/backup` 客户端 + JSON 下载 |
| W3 | e2e | 真下载：文件名、marks 2、2 主体 links/markIds、toast 计数 |
| W4 | 首屏预算回归 | 首次放电影墙工具栏导致 raw 287.1 > 286.0 KB；搬到数据仓库懒加载 chunk 后恢复；`web-bundle-budget` 绿 |
| W5 | 全量 | 单元 **3818/3818**；server **184/184**；Web e2e **167/167**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- **无导入**：本轮只导出；恢复需下一轮 ADR-126（合并策略/标注按名映射/冲突与回滚）。
- **非跨表快照事务**：分页读在本地单写者下一致；并发写增多时改为单事务。
- **大库内存**：JSON 在浏览器内组装/序列化；媒体库通常 MB 级，后续可流式/zip。
- 备份不含派生记录表、media_operation、flow_event（边界见 ADR-125 D3）。
- `formatVersion` 已就位；导入端必须拒绝未知版本。

## 6. 提交状态

未提交；需要时移交 umcommit 并走人工确认。

## ⚠️ 状态: COMPLETED
