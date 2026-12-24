# umreview 报告 — 孤儿标注关联清理（2026-12-12，round 17）

> 基准：HEAD 仍 2478119；审查 cleanup 端点/UI 确认/有效关联保留。**全部变更未提交**。

## 1. 变更范围

- contracts cleanup schema/response；audit DB 函数；warehouse route；Web API/Audit panel/locales/CSS；audit server spec；ADR-135

## 2. 审查发现

### 已处理

**[Medium][Data safety] 审计发现问题但无修复入口**
- Impact：孤儿 mark_links 永久残留，标记使用计数可能异常。
- Evidence：ADR-129 只读；审计显示 orphanLinks。
- Recommendation（已执行）：显式 confirm 端点 + UI 危险确认；只删 mark/media 不存在行。

**[Low][Safety] 清理可能误删有效关联**
- Impact：SQL 若条件写错会删有效 tags。
- Evidence：`markId NOT IN marks OR mediaId NOT IN media`。
- Recommendation（已执行）：server spec 插入 ghost + valid 两条，断言 ghost 删除、valid 保留。

**[Low][Observability] 清理无痕**
- Impact：不知道何时清理了多少。
- Evidence：无事件。
- Recommendation（已执行）：>0 发 `audit.cleanup {deletedMarkLinks}`；toast 计数。

### 未修复（非阻断）

**[Optional][Data] 其他审计问题仍无修复**
- Impact：缺标题/缺 link/越界只能手工/导入。
- Evidence：cleanup 只 mark_links。
- Recommendation：按需逐类做带确认修复；默认值需业务裁定。

**[Optional][Safety] 清理不可撤销**
- Impact：删错孤儿行无法恢复（但孤儿本身无有效引用）。
- Evidence：无快照/undo。
- Recommendation：可先导出备份；当前影响面仅孤儿。

**[Optional][Audit] provider link 孤儿未统计/清理**
- Impact：`media_provider_link` 指向不存在 media 的行仍可能残留。
- Evidence：audit 无该计数。
- Recommendation：未来扩展 audit + cleanup（需先统计）。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| contracts cleanup | 已检查；无异常 | confirm literal true；response |
| `warehouse/audit.ts` | 已检查；无异常 | 单事务 DELETE；返回 changes |
| `routes/warehouse.ts` | 已检查；无异常 | 400/200；事件 |
| `warehouse/api.ts` | 已检查；无异常 | POST confirm |
| `WarehouseAudit.vue` | 已检查；无异常 | 条件按钮/确认/loading/toast/重跑 |
| locales/css | 已检查；无异常 | 三语键集；actions flex |
| audit server spec | 已检查；无异常 | ghost/valid/400 |
| ADR-135/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 边界/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用/测试代码；无新依赖/端口。
- 无敏感信息；SQL 固定条件。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3835 passed**（1.3m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（9.4m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| orphan 统计 | ADR-129 | cleanup UI | 按钮条件 |
| DELETE 条件 | mark/media 表 | valid 保留 | server spec |
| 事件 | flow_event | audit events | 清理可追溯 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | NOT NULL createdAt | 测试插入补时间 |
| R2 | R1 后 | 事件/文案 | 清理测试绿 |
| R3 | R2 后 | 全量 | unit 3835、server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
