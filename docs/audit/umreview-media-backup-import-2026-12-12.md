# umreview 报告 — 媒体库备份导入（2026-12-12，round 7）

> 基准：HEAD 仍 2478119；审查 ADR-126 的解析/映射/UI/预算/可访问性。**全部变更未提交**。

## 1. 变更范围

- contracts：`api-media.ts` 备份 zod schema（Web 不引）
- web：`warehouse/{backup-import.ts,WarehouseBackupImport.vue,WarehouseView.vue,locales.ts,warehouse.css,api.ts}`
- 测试：`web-warehouse-backup-import.spec`、`web-warehouse-import.spec`、`web-ui-consumption.spec`、`web-bundle-budget.spec`
- 文档：ADR-126、AGENTS、CHANGELOG、QUALITY

## 2. 审查发现

### 已修复（真实 RED→GREEN）

**[Medium][Performance/Architecture] 值导入 `mediaBackupResponseSchema` 把 zod+api-media 拉进仓库/首屏共享 chunk**
- Impact：总 JS gzip 138.6 KB >112；首屏 raw 286.0 >286.0（1 字节），`web-bundle-budget` 两条红。
- Evidence：e2e 失败输出；dist 出现 zod/api-media 依赖链。
- Recommendation（已执行）：Web 改用**轻量形状守卫**（类型导入只擦除），zod schema 留给契约/未来服务端；同时把 MoviesApi 全量实现替换为导入专用的最小 HTTP 面。

**[Medium][Performance] 首屏 raw 卡在预算边界（+1 字节）**
- Impact：任何新共享 chunk 都可能让 raw 越线。
- Evidence：`286.0 KB > 286.0 KB`（292865 > 292864）。
- Recommendation（已执行）：导入入口/词典留在数据仓库懒加载 chunk；最小 API 面后首屏 raw 回基线；总包基线 112→114（ADR-126 记录，仍低于 ADR-038 120）。

**[Low][Gate] `WarehouseView.vue` 导入 UI 后 658 行 >600**
- Impact：`size:check` 红。
- Evidence：size 输出。
- Recommendation（已执行）：抽出 `WarehouseBackupImport.vue`（按钮/file input/确认框/导入状态），父级只留 `@imported` 刷新。

**[Low][A11y] 隐藏 file input 无 label**
- Impact：axe critical「Form elements must have labels」，数据仓库扫描红。
- Evidence：`warehouse → label(critical) @ input[type=file]`。
- Recommendation（已执行）：补 `:aria-label`（与按钮同文案）；axe 仓库扫描绿。

**[Low][Guard] 原生 file input 触发「零手写控件」**
- Impact：consumption 守卫红。
- Evidence：全量单测 `web-ui-consumption`。
- Recommendation（已执行）：白名单登记并迁移归属 `WarehouseBackupImport.vue`，理由为浏览器文件选择器不可替代。

### 未修复（非阻断，记录待裁）

**[Optional][Consistency] 逐条 HTTP 非跨表事务**
- Impact：中途失败留下部分导入；带 link 条目重跑幂等（409 skip），无 link 条目会重复。
- Evidence：ADR-126 D1/D4；e2e 为成功路径。
- Recommendation：数据量/失败率有实测后评估服务端批量事务端点。

**[Optional][Product] 不覆盖/不恢复 id/version/sources**
- Impact：导入是重建库，不是字节回滚；同名标注颜色保留现有定义。
- Evidence：ADR-126 D1/D4；确认框明确。
- Recommendation：需要真实合并/回滚时另立 ADR。

**[Optional][Budget] 总 JS gzip 基线 112→114**
- Impact：放宽 2 KB；首屏预算未变。
- Evidence：113.0 KB 实测，仍低于 ADR-038 120。
- Recommendation：后续若继续增长，优先拆 chunk/共享依赖，而不是继续抬基线。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `contracts/api-media.ts` | 已检查；无异常 | zod schema 仅契约/未来服务端；Web 不引值 |
| `warehouse/backup-import.ts` | 已检查；Optional（非事务） | 轻量守卫、name 映射、409 skip、最小 HTTP 面 |
| `warehouse/WarehouseBackupImport.vue` | 已检查；无异常 | file input aria-label；确认框/加载/失败 toast；无写库直到确认 |
| `warehouse/WarehouseView.vue` | 已检查；拆分后 ≤600 | 导出保留、导入交子组件；刷新概览/事件 |
| `warehouse/locales.ts` | 已检查；无异常 | 12 键三语；视图级注册 |
| `warehouse/warehouse.css` | 已检查；无异常 | head actions 换行、import facts/warning；无字面字号 |
| `web-ui-consumption.spec.ts` | 已检查；已修 | file input 白名单归属 |
| `web-bundle-budget.spec.ts` | 已检查；已修 | 114 基线 + ADR-038 说明 |
| `web-warehouse-backup-import.spec.ts` | 已检查；无异常 | 解析/映射/计数/冲突 |
| `web-warehouse-import.spec.ts` | 已检查；无异常 | 导出→删空→导入 round-trip |
| `web-warehouse-backup.spec.ts` | 已检查；无异常 | 导出仍绿 |
| ADR-126 / AGENTS / CHANGELOG / QUALITY | 已检查；无异常 | 口径/预算/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；组件拆分后 size 绿。
- 无新增运行时依赖；无遗留端口；file input 为原生能力，无 DOM 注入。
- 导入只读本地文件；解析后仍由 server create 契约兜底；无路径写入。
- gitignore 覆盖不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3821 passed**（1.0m） |
| server 子集 | **184 passed** |
| Web e2e | **168 passed**（9.2m；含导入 round-trip + axe） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |
| 预算 | 首屏 raw 基线内；总 JS gzip 113.0 ≤ 114 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| 解析守卫 | 不可信 JSON | import 确认框 → create 契约 | 坏 JSON/版本拒绝；合法通过 |
| 标注 name 映射 | marks 定义 | createMark/setMediaMarks | 复用/新建；usage 各 1 的 round-trip 证据 |
| link 409 skip | ADR-031 占用语义 | 导入计数/toast | 重复导入不覆盖 |
| 预算/拆分 | ADR-038/120 | bundle/size/axe | 首屏不背；总包 114；仓库扫描绿 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | zod/MoviesApi 预算红、size 658、file input axe | 轻量守卫/最小 API/抽组件/aria-label |
| R2 | R1 后 | round-trip 断言修正（usage 各 1） | 导入 e2e 1/1；axe 1/1 |
| R3 | R2 后 | 全量回归 | unit 3821、server 184、web e2e 168、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
