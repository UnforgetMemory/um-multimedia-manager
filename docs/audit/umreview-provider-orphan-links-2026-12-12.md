# umreview 报告 — provider 孤儿关联审计/清理（2026-12-12，round 18）

> 基准：HEAD 仍 2478119；审查 audit.media.orphanLinks、cleanup 扩展、UI 计数。**全部变更未提交**。

## 1. 变更范围

- contracts：audit.media.orphanLinks、cleanup deletedProviderLinks
- server：audit NOT EXISTS、cleanupOrphanLinks 双表、route 事件
- web：WarehouseAudit 计数/展示/确认/toast、locales
- test：ghost provider + ghost mark；有效保留

## 2. 审查发现

### 已处理

**[Medium][Data] provider 无主 link 不可见/不可清**
- Impact：占 `(platform, providerId)` 唯一键，导致同标识无法重新录入。
- Evidence：ADR-135 只清 mark_links；audit 无 provider orphan。
- Recommendation（已执行）：audit.media.orphanLinks + 同端点清理；释放唯一键。

**[Low][Compatibility] cleanup 响应/审计 schema 扩展**
- Impact：旧客户端可能只读 deletedMarkLinks。
- Evidence：新增字段；旧字段保留。
- Recommendation：保持附加字段；UI 合计两类。

**[Low][UI] 计数/确认只提 mark_links**
- Impact：清理 provider 时提示不准确。
- Evidence：旧 hint 写 mark_links。
- Recommendation（已执行）：hint/toast 改为两类；媒体行加孤儿链接。

### 未修复（非阻断）

**[Optional][Data] 其他审计问题仍无修复**
- Impact：缺标题/缺 link/越界需手工。
- Evidence：无主清理只处理 link 孤儿。
- Recommendation：逐类带确认修复；需要业务默认值。

**[Optional][Observability] 事件 payload 未区分表**
- Impact：只能看到两类计数，无法知道具体行。
- Evidence：`audit.cleanup {deletedMarkLinks,deletedProviderLinks}`。
- Recommendation：当前足够；需要审计明细再加。

**[Optional][Performance] 大表删除无分批**
- Impact：极端大库长事务。
- Evidence：单 DELETE。
- Recommendation：仅在实测慢时分批。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| contracts audit/cleanup | 已检查；无异常 | 新字段附加；类型同步 |
| `warehouse/audit.ts` | 已检查；无异常 | NOT EXISTS；双 DELETE 单事务 |
| `routes/warehouse.ts` | 已检查；无异常 | 事件条件/返回双字段 |
| `WarehouseAudit.vue` | 已检查；无异常 | 计数/按钮/确认/toast |
| locales | 已检查；无异常 | 三语键集/ASCII |
| audit spec | 已检查；无异常 | ghost/valid/400 |
| ADR-136/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 口径/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；无新依赖/端口。
- 无敏感信息；SQL 固定条件。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3835 passed**（1.1m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（9.4m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| orphanLinks 统计 | media_provider_link | audit/UI | ghost 1/有效 1 |
| cleanup 双表 | ADR-135 扩展 | route 事件 | 删除各 1 |
| 计数/提示 | UI | 确认/toast | 两类合计 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | 变量名冲突/返回缩进 | type-check 绿 |
| R2 | R1 后 | 测试插入/断言 | 3/3 绿 |
| R3 | R2 后 | 全量 | unit 3835、server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
