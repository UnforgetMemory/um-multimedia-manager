# umreview 报告 — 数据完整性审计（2026-12-12，round 10）

> 基准：HEAD 仍 2478119；审查 audit 端点/Web 面板/尺寸与预算。**全部变更未提交**。

## 1. 变更范围

- contracts/server：`api-warehouse.ts`、`warehouse/audit.ts`、`routes/warehouse.ts`
- web：`warehouse/{api.ts,WarehouseView.vue,WarehouseAudit.vue,locales.ts,warehouse.css}`
- 测试/文档：`server-api-warehouse-audit.spec`、`web-warehouse.spec`、ADR-129 等

## 2. 审查发现

### 已修复（RED→GREEN）

**[Medium][Perf] 审计面板放 WarehouseView 使 690 行 >600**
- Impact：`size:check` 红。
- Evidence：size 输出；抽 `WarehouseAudit.vue` 后父级 577 行。
- Recommendation（已执行）：审计区块/状态/查询整体移入子组件，api 由父级注入；仓库 e2e 2/2。

**[Low][Budget] 审计 panel/词典使总 JS gzip 114.6 > 114**
- Impact：`web-bundle-budget` 红。
- Evidence：114.6 KB；`web-bundle-budget` 预期。
- Recommendation（已执行）：总包基线 114→116 KiB（ADR-129 记录；仍低于 ADR-038 的 120）；首屏 raw 不变。

**[Low][Test] audit 测试尝试用 API 创建缺 title 主体（schema 400）**
- Impact：测试期望 missingTitle=1 不成立。
- Evidence：`postMedia` 契约禁止空 title。
- Recommendation（已执行）：用 `app.db` 直插缺 title 行模拟历史库；API 创建有 title 主体；断言 missingTitle/missingLinks。

### 未修复（非阻断）

**[Optional][Ops] 只读，不修复**
- Impact：孤儿关联/缺标题只能人工/导入修复。
- Evidence：ADR-129 D3。
- Recommendation：需要时做带确认的修复操作。

**[Optional][Perf] quick_check 非深扫**
- Impact：索引级损坏可能漏检。
- Evidence：`PRAGMA quick_check`。
- Recommendation：需要时加 `deep` 参数/CLI。

**[Optional][Product] 审计无历史/趋势/导出**
- Impact：只能看当前快照。
- Evidence：无 audit 表。
- Recommendation：真实运维需求再立项。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `warehouse/audit.ts` | 已检查；Optional（不修复） | 固定查询；表名白名单；quick_check |
| `api-warehouse.ts` | 已检查；无异常 | audit/response schema |
| `routes/warehouse.ts` | 已检查；无异常 | 只读 GET，无事件 |
| `WarehouseAudit.vue` | 已检查；无异常 | 子组件，api 注入；按钮/明细/问题计数 |
| `WarehouseView.vue` | 已检查；577 行 | 概览/检索/事件不变 |
| `warehouse/api.ts` | 已检查；无异常 | fetchAudit |
| `locales.ts` | 已检查；无异常 | 三语 key 集一致 |
| `server-api-warehouse-audit.spec.ts` | 已检查；已修 | 空库/问题点名 |
| `web-warehouse.spec.ts` | 已检查；无异常 | 运行审计 → ok/v16 |
| ADR-129/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 预算/边界同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；审计区块拆分。
- 无新依赖/端口；只读 SQL。
- 无敏感信息。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3828 passed**（1.2m） |
| server 子集 | **184 passed** |
| Web e2e | **169 passed**（9.5m；budget 116 复跑 3/3） |
| 构建 / 15 门禁 | 全部 exit 0 |
| 预算 | 总 JS gzip 114.6 ≤ 116；首屏 raw 288 内 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| audit 口径 | v13–v16 触发器/表 | server 查询 → 契约 → Web | 空库/问题点名有测 |
| 只读边界 | ADR-129 D3 | 路由/组件 | 不写事件、不修复 |
| 尺寸/预算 | ADR-026/038 | 子组件/基线 | 父级 577；总包 116 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | size 690、预算 114.6、测试 400 | 抽组件/抬 116/直插缺 title |
| R2 | R1 后 | 仓库 e2e | 2/2；budget 3/3 |
| R3 | R2 后 | 全量 | unit 3828、server 184、e2e 169、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
