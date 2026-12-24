# ADR-129 数据完整性审计（GET /api/warehouse/audit）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-119（分析面）、ADR-121/122/124（触发器）、ADR-125（备份）
- 范围：`apps/server/src/warehouse/audit.ts`、`packages/contracts/src/api-warehouse.ts`、`apps/web/src/warehouse/`

## 背景

schema 已加多道值域触发器，但用户/运维没有**只读体检**入口：无法快速知道库是否健康、是否存在历史遗留缺标题/缺链接、孤儿 mark_links、记录表越界、事件 outbox 规模。逐表手工 SQL 不适合 Web 用户。

## 决策

### D1 端点

`GET /api/warehouse/audit` → `{ audit: WarehouseAudit }`：

| 区块 | 口径 |
| --- | --- |
| `schemaVersion` | `PRAGMA user_version` |
| `integrity` | `PRAGMA quick_check`（"ok" 或 SQLite 返回文本） |
| media | total / 缺 title（NULL/trim 空）/ 无 provider link / year 1800–2200 越界 / runtime 0–10000 越界 |
| marks | 定义总数 / `mark_links` 指向不存在 mark 或 media 的孤儿数 |
| records | 合法派生表数 / 行数 / status 0–3 与 rating 0–10 越界行 |
| events | `flow_event` 总行数 / 最旧 at（空为 null） |

- 只读：不写事件、不修复、不加锁；固定数量查询（记录表逐表 1 条，表数有限）。
- 动态表名先经 `isTableName` 白名单；所有表名带引号拼接。
- `quick_check` 是完整页校验（非 `integrity_check` 的全量索引深扫）；本地库成本可接受，作为「体检」第一步。

### D2 Web

- 数据仓库新增「完整性审计」面板：显式「运行审计」按钮 → 展示 SQLite 状态、schema、各区块计数；`issues=0` 显示「未发现问题」，否则红字计数。
- 不自动轮询/自动修复；审计失败进面板错误横幅（不影响概览/检索）。
- 所有文案进视图级 `warehouse.locales`，不推首屏词典。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 自动修复（删孤儿/补标题） | 破坏性且需要逐项确认；先只读暴露，修复走专用操作 |
| `integrity_check` 全索引深扫 | 大库慢；需要时加 `?deep=1` 或 CLI |
| 把审计并入 overview | overview 是高频面板；体检按需触发，避免每次多 7+ 查询 |
| 审计历史趋势 | 需要新表/保留策略；先按需快照 |

## 影响

- 新只读端点；无 schema 变更。
- Web 面板多一个按钮/区块；无首屏变化（仓库异步 chunk）。
- 作为 v13–v16 触发器与备份/导入后的自检入口。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 空库 | server：schema 16、quick_check ok、全零、events 0/null |
| 问题点名 | 直插缺 title 主体 + 无 link 主体：media.total 2、missingTitle 1、missingLinks 1；marks 无孤儿 |
| Web | warehouse e2e：运行审计 → 未发现问题、ok、v16 |
| 回归 | 单元 **3828/3828**；server **184/184**；Web e2e **169/169**；type-check/构建/15 门禁绿 |

预算：审计面板/词典使总 JS gzip 114.6 KB；仓库 chunk 基线 114→116 KiB（仍低于 ADR-038 的 120），首屏 raw 不变。
