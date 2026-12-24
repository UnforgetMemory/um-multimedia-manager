# umreview 报告 — 媒体库备份导出（2026-12-12，round 6）

> 基准：HEAD 仍 2478119；审查 `GET /api/media/backup`、应用分页导出、Web 下载与首屏预算。**全部变更未提交**。

## 1. 变更范围

- contracts/应用/路由：`api-media.ts`、`media-ops.ts`、`routes/media.ts`
- Web：`warehouse/{api.ts,WarehouseView.vue,locales.ts,warehouse.css}`
- 测试：`server-api-media-backup.spec.ts`、`web-warehouse-api.spec.ts`、`web-warehouse-backup.spec.ts`、`web-movies-api.spec.ts`
- 文档：ADR-125、AGENTS、CHANGELOG、QUALITY

## 2. 审查发现

### 已修复（真实 RED→GREEN）

**[Medium][Performance] 导出入口放电影墙工具栏导致首屏 raw 超预算**
- Impact：首次实现后 `web-bundle-budget` 红：首屏 raw 287.1 KB > 286.0 KB（下载工具/导出逻辑/主词典键被拉进首屏）。
- Evidence：e2e 失败输出（294025 B > 292864 B）。
- Recommendation（已执行）：入口迁到数据仓库懒加载 chunk；MoviesView/MediaHeader/MoviesApi 的导出代码全部回退；词典键迁到视图级 `warehouse.locales`。复跑 bundle budget 绿、首屏 raw 回到基线内。

**[Low][Test] 导出客户端测试放错模块**
- Impact：`MoviesApi.exportBackup` 测试随入口迁移失效（接口已移除）。
- Evidence：type-check/测试需同步。
- Recommendation（已执行）：测试迁到 `web-warehouse-api.spec` 的 `createWarehouseApi`，GET 路径静态优先。

### 未修复（非阻断，记录待裁）

**[Optional][Consistency] 分页读取不是跨表快照事务**
- Impact：并发写入时可能拿到跨页混合版本；本地单写者下不会发生。
- Evidence：`exportLibraryBackup` 循环 `listMediaWithLinks`；无 `db.transaction` 包裹。
- Recommendation：多进程/自动写入落地时改为单事务读。

**[Optional][Security] 备份含全量本地媒体/标注数据**
- Impact：同源页面可拉全量（本地回环，无额外鉴权；与服务 token 边界一致）。
- Evidence：`GET /api/media/backup` 只读、`no-store`；Host 白名单/安全头沿用。
- Recommendation：启用 service token 时沿用治理插件；导出不新增外部写入面。

**[Optional][Size] 大库 JSON 全量在内存组装**
- Impact：十万级条目会占内存/卡顿。
- Evidence：应用返回对象、Web `downloadJson` 序列化整包。
- Recommendation：达到规模后改流式/分页导出或 zip。

**[Optional][Product] 无导入/恢复**
- Impact：备份目前只能人工审阅/外部脚本恢复。
- Evidence：ADR-125 D3 已裁决导入另立 ADR-126。
- Recommendation：下一轮实现合并导入（link 冲突、标注按名映射、格式版本校验）。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/contracts/src/api-media.ts` | 已检查；无异常 | formatVersion 字面量 1、marks/media 形状 |
| `packages/application/src/media-ops.ts` | 已检查；Optional（快照事务） | 200 分页循环；marks 一次查；links/marks 批量 |
| `apps/server/src/routes/media.ts` | 已检查；无异常 | 静态 `/backup` 先于 `/:id`；no-store；只读不写事件 |
| `apps/web/src/warehouse/api.ts` | 已检查；无异常 | GET `/api/media/backup`；复用超时/错误面 |
| `apps/web/src/warehouse/WarehouseView.vue` | 已检查；无异常 | 页头按钮/loading/toast；不阻塞搜索/事件 |
| `apps/web/src/warehouse/locales.ts` | 已检查；无异常 | 3 键三语；视图级注册不推首屏 |
| `apps/web/src/warehouse/warehouse.css` | 已检查；无异常 | head-row 换行；无字面字号/断点 |
| `apps/extension/tests/unit/server/server-api-media-backup.spec.ts` | 已检查；无异常 | 空库/完整快照/路由优先级 |
| `apps/extension/tests/unit/web/web-warehouse-api.spec.ts` | 已检查；无异常 | 路径静态优先 |
| `apps/web/tests/e2e/web-warehouse-backup.spec.ts` | 已检查；无异常 | 真下载解析 marks/links/markIds |
| `apps/web/tests/e2e/web-bundle-budget.spec.ts` | 已检查；无异常 | 首屏 raw 回基线内 |
| `apps/web/src/movies/{MoviesView,MediaHeader,api,mock}.ts` | 已检查；已回退 | 无导出残留；首屏不背下载工具 |
| ADR-125 / AGENTS / CHANGELOG / QUALITY | 已检查；无异常 | 入口/计数/边界同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除测试/应用代码；movie 导出入口整体回退，未留死代码。
- 无遗留端口；无新增依赖；无 zip/图表库。
- 备份不含敏感凭据；仍受 Host 白名单/治理插件边界。
- gitignore 覆盖不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3818 passed**（1.2m） |
| server 子集 | **184 passed**（16.5s） |
| Web e2e | **167 passed**（9.0m；含备份下载 + 首屏预算） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |
| 首屏 raw | 回到 286.0 KB 预算内（入口放懒加载仓库 chunk） |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| backup 契约 | media/marks 形状 | 应用 → 路由 → Web | 空库/完整快照/静态路由均测试 |
| 分页导出 | 列表读面 | marks/links 批量 | 200/页固定，无 N+1 |
| Web 入口 | ADR-038/120 | 数据仓库 chunk → download | 首屏预算绿；下载 e2e 绿 |
| 视图级词典 | ADR-120 | warehouse.locales | 主词典零新增键 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 首屏预算红 / 测试归属 | 入口迁仓库；bundle budget 绿 |
| R2 | R1 后 | Movies 侧回退 + warehouse 测试 | backup e2e 1/1；unit 3818 |
| R3 | R2 后 | 全量回归 | server 184、web e2e 167、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
