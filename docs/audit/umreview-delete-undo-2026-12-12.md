# umreview 报告 — 删除撤销（2026-12-12，round 11）

> 基准：HEAD 仍 2478119；审查删除快照重建、toast action、懒加载与语义边界。**全部变更未提交**。

## 1. 变更范围

- `MovieDetail.vue`（emit 完整条目）、`MoviesView.vue`（pending 快照/toast/重建）、`delete-undo.ts`
- 三语文案、单测/e2e、ADR-130

## 2. 审查发现

### 已修复/已规避

**[Medium][Correctness] 删除只 emit id，无法撤销**
- Impact：硬删除后无快照，误删只能靠备份。
- Evidence：旧 `deleted: [id]`；父级只做移除。
- Recommendation（已执行）：emit `MediaEntryResponse`（media+links+marks）；父级在 after-leave 后 toast 撤销。

**[Low][Perf] 重建请求构造/更新逻辑可能推回首屏**
- Impact：主包增长/预算风险。
- Evidence：`delete-undo` 含 create 映射 + locked 补丁。
- Recommendation（已执行）：父级 `await import('./delete-undo')`；bundle 3/3，首屏/总包基线内。

**[Low][UX] 删除确认文案仍写「不可撤销」**
- Impact：与新增撤销能力矛盾。
- Evidence：`mv.delete.hint` 三语。
- Recommendation（已执行）：改为「删除后可在提示中撤销」。

### 未修复（非阻断）

**[Optional][Semantics] 新主体 id/version**
- Impact：旧 deep link/外部引用指向删除前 id，撤销后仍 404。
- Evidence：create 路径不保留 id；ADR-130 D2。
- Recommendation：需要 id 稳定时应上回收站（archivedAt），而非重建。

**[Optional][Semantics] sources/lockedAt 不恢复**
- Impact：重建条目 sources=manual，lockedAt 由 update 决定。
- Evidence：create 契约无 sources/lockedAt；locked 布尔补丁。
- Recommendation：如需要字节级回滚，用备份/导入或服务端 restore。

**[Optional][UX] 筛选生效时恢复后卡片可能不出现**
- Impact：toast 说恢复成功，但当前筛选不匹配；数据已在库。
- Evidence：撤销后 `loadEntries()` 按当前筛选。
- Recommendation：可加「清除筛选查看」行动；当前先保持简单。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `delete-undo.ts` | 已检查；Optional（语义） | 映射空值/links；locked 补丁；marks |
| `MovieDetail.vue` | 已检查；无异常 | 成功/404 均 emit 完整 entry |
| `MoviesView.vue` | 已检查；无异常 | pending 快照；toast 撤销；动态 import；重拉 |
| locales | 已检查；无异常 | 撤销/恢复/失败；hint 更新 |
| `web-delete-undo.spec.ts` | 已检查；无异常 | 3 例纯逻辑 |
| `web-movies-delete-undo.spec.ts` | 已检查；无异常 | 删除→撤销→2 卡片/2 标注/旧 id 404 |
| ADR-130/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 语义/预算/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除测试/应用代码；新增懒加载模块有单测。
- 无新依赖/端口；无敏感信息。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3831 passed**（1.3m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（9.6m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |
| 预算 | 首屏/总包基线内 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| 删除快照 | ADR-123 删除 | toast → 重建 | 完整 entry 传递 |
| 重建 | create/link/marks 契约 | server 201/409/put | e2e 2 标注恢复 |
| 预算 | ADR-038 | 动态 import | bundle 3/3 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | 只 id 无法撤销 / 文案矛盾 | emit entry；hint 改 |
| R2 | R1 后 | 预算/懒加载 | undo e2e 1/1；bundle 3/3 |
| R3 | R2 后 | 全量 | unit 3831、server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
