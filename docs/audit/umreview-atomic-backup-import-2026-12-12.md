# umreview 报告 — 备份原子导入（2026-12-12，round 16）

> 基准：HEAD 仍 2478119；审查 server 单事务导入、Web 一次 POST、导出格式兼容。**全部变更未提交**。

## 1. 变更范围

- contracts：备份导入结果 + 可缺席的导出快照字段
- server：`flows.ts` `media.import`、`routes/media.ts` POST endpoint
- web：`warehouse/api.ts` importBackup、`WarehouseBackupImport.vue` 调 server；`backup-parse.ts`；旧逐条导入逻辑与测试移除
- 测试/文档：server import spec、parse spec、ADR-134 等

## 2. 审查发现

### 已修复（真实 RED→GREEN）

**[Medium][Correctness] 导出快照省略 undefined 字段，严格 zod schema 拒绝合法备份**
- Impact：导出→删空→导入返回 400。
- Evidence：server import 首轮 400；`MediaEntitySnapshot` 序列化省略缺席字段（例如 seasons/comment）。
- Recommendation（已执行）：backup snapshot schema 的可空字段改为 optional；flow builder 对 genres/seasons 缺席做默认处理。

**[Medium][Consistency] 客户端逐条导入可能留下部分写入**
- Impact：中途网络错误/进程退出会留下部分 media/marks。
- Evidence：ADR-126 原实现；导入 API 新增后迁移到单 `db.transaction`。
- Recommendation（已执行）：server flow 统一 marks+media+links+mark_links 事务；意外错误整批回滚；link 冲突是预期 skip。

**[Low][Cleanup] Web 仍保留旧逐条 import module/测试**
- Impact：重复写面/孤儿模块。
- Evidence：旧 `backup-import.ts` 同时存在 createMedia/setMarks；维护风险。
- Recommendation（已执行）：删除旧模块/测试，保留 `backup-parse.ts` 轻量守卫；Web 一次 POST。

### 未修复（非阻断，记录待裁）

**[Optional][Product] 仍不覆盖已有主体**
- Impact：link 冲突 skip；字段不会合并更新。
- Evidence：ADR-126/134 增量语义。
- Recommendation：需要合并时另立字段级冲突策略（manual/source/lock/CAS）。

**[Optional][Performance] 大备份持有长事务**
- Impact：数千条 media 时写锁时间长。
- Evidence：flow 在单事务内逐条 create + marks。
- Recommendation：未来加批次/进度或分段；当前本地库规模可接受。

**[Optional][Data] 无 link 条目重复导入仍新增副本**
- Impact：没有稳定去重键。
- Evidence：backup entry links 空时 create 正常。
- Recommendation：按 id/title+year 推测匹配风险高，保持显式警告。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `contracts/api-media.ts` | 已检查；已修 | optional 字段兼容导出；formatVersion 1 |
| `flow/flows.ts` | 已检查；无异常 | media.import 单事务；冲突 skip；提交后事件 |
| `routes/media.ts` | 已检查；无异常 | zod 400；POST backup/import；flow 调用 |
| `warehouse/api.ts` | 已检查；无异常 | 一次 POST + response summary |
| `WarehouseBackupImport.vue` | 已检查；无异常 | parse/confirm/loading/toast；不逐条写 |
| `backup-parse.ts` | 已检查；无异常 | 轻量守卫；不引 zod/首屏 |
| server import spec | 已检查；无异常 | created/marksCreated/duplicate skip/400 |
| parse spec | 已检查；无异常 | 2 例坏形状/合法 |
| ADR-134/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 单事务口径/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 删除旧逐条导入模块/测试为功能迁移，不是删覆盖；新 server spec/parse spec 已补。
- 无新依赖/端口；无文件写入（备份由 Web 显式下载）。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3834 passed**（1.1m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（10m） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| backup schema optional | ADR-125 export | route zod → flow | 导出文件可再次导入 |
| media.import transaction | mark/media/link repos | summary/event | 成功全提交、异常回滚 |
| Web one POST | ADR-126 UI | server import | round-trip e2e |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 首轮 import 400 | optional schema + flow | server import 1/1 |
| R2 | 旧逐条模块残留 | 删除/迁移 Web | e2e import 绿、orphan 绿 |
| R3 | 全量 | 无新增代码 | unit 3834、server 184、e2e 170、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
