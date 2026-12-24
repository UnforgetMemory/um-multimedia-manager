# umreview 报告 — 持久化事件 outbox 与活动分析（2026-12-12，round 2）

> 审查基准：round 1 之后的全部工作区变更（HEAD 仍为 2478119）；本轮新增/修改集中在 v13、EventLog、活动聚合、Web 活动面板与文档。**全部未提交**。

## 1. 变更范围

- schema/数据库：`migrations.ts`（v13）、`migrations.spec`、`web-records.spec`
- server：`flow/events.ts`、`app.ts`、`warehouse/analytics.ts`、`server-api-warehouse.spec`、`server-flow.spec`
- contracts：`api-warehouse.ts`
- web：`warehouse/{presentation.ts,WarehouseView.vue,locales.ts}`、`web-warehouse-{presentation,locales}.spec`、`web-warehouse.spec`
- 文档：ADR-121、ADR-118、AGENTS、CHANGELOG、local-stack-guide、QUALITY

## 2. 审查发现

### 已修复

**[Low][Correctness/Test] `apps/extension/tests/unit/database/migrations.spec.ts:35` — `startsWith('sqlite_%')` 是字面百分号，过滤不到 `sqlite_sequence`**
- Impact：v13 `AUTOINCREMENT` 首次创建 `sqlite_sequence`；旧过滤条件把系统表当成业务表，fresh 迁移用例红（若真实代码同样写法会误把系统表当记录表）。
- Evidence：fresh 用例 RED（期望列表多出 `sqlite_sequence`），改为 `startsWith('sqlite_')` 后 13/13 绿；`migrations.ts` 的 SQL `NOT LIKE 'sqlite_%'` 本就正确。
- Recommendation（已执行）：测试过滤前缀修正。

**[Low][Correctness] `EventLog` 保留窗口只在启动 prune**
- Impact：长驻 server 运行超过 30 天时，旧事件不会被清，「30 天保留」承诺失真。
- Evidence：原实现只有 `createApp` 调 prune；ADR-121 初稿也写「启动时」。
- Recommendation（已执行）：`emit` 后最多每小时按需 prune；新增滚动保留单测（Jan 1 旧事件 → Feb 15 写入后仅剩 new）。

**[Low][Test] 新增活动/持久化用例的 `emit(type)` 缺 payload 参数**
- Impact：仅测试类型错误（`Expected 2 arguments`），被 `vue-tsc` 立即拦截。
- Evidence：type-check 首轮 4 处 TS2554；补 `{}` 后全过。
- Recommendation（已执行）。

### 未修复（非阻断，记录待裁）

**[Optional][Data integrity] `apps/server/src/flow/events.ts` — `payload` 无体积上限**
- Impact：未来新增 flow 若 emit 大对象，`flow_event` 单行可膨胀；当前 6 条内置流 payload 均为 `{store,accepted}` / `{id}` 级小对象。
- Evidence：`JSON.stringify(payload)` 直接落库；无 length 检查。
- Recommendation：新增 flow 前加 64KB 预警/截断策略；本轮不改（无实际生产者）。

**[Optional][Consistency] `apps/server/src/warehouse/analytics.ts` — 事件写入与业务事务分离**
- Impact：极端崩溃（业务事务已提交、事件 INSERT 前）会丢一条观测事件；ADR-121 D5 已明确不作为数据权威。
- Evidence：`flow/flows.ts` 先 `repo/media` 持久化，后 `events.emit`。
- Recommendation：保持现状；若未来把 outbox 作为投递源，需统一事务/补偿。

**[Optional][Performance] `getOverview` 每次 3 条额外 COUNT 查询**
- Impact：本地毫秒级；不是 N+1（单次固定 3 条）。
- Evidence：`activityStats` 1 次分组 + 1 次 COUNT；`eventCount` 与列表 limit 解耦。
- Recommendation：无。

**[FYI][Comment language]**：延续仓库中文 WHY 注释；umreview 的英文注释规则与项目现状冲突，未做全仓迁移。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/database/src/migrations.ts` | 已检查；无阻断 | v13 只在事务内建表/索引/触发器；`AUTOINCREMENT` 只用于同刻稳定序；无数据重写 |
| `apps/server/src/flow/events.ts` | 已检查；已修保留窗口 | DB/内存双形态；payload 容错；写入失败不阻断；`limit=0` 短路保留；seq 排序 |
| `apps/server/src/app.ts` | 已检查；无异常 | `new EventLog(db)` 在 migrate 后；启动 prune；关闭路径不变 |
| `apps/server/src/warehouse/analytics.ts` | 已检查；无异常 | UTC 7 档补零；`substr(at,1,10)` 分组；eventCount 全量；无用户输入拼 SQL |
| `packages/contracts/src/api-warehouse.ts` | 已检查；无异常 | activity 固定 7 档 + eventCount；zod 唯一权威 |
| `apps/web/src/warehouse/presentation.ts` | 已检查；无异常 | 活动百分比以窗口 max 为分母；日期 label UTC；0 事件不 NaN |
| `apps/web/src/warehouse/WarehouseView.vue` | 已检查；无异常 | 活动面板 `<time datetime>`；条 `aria-hidden`；空态；无新交互元素 |
| `apps/web/src/warehouse/locales.ts` | 已检查；无异常 | 三语键集/ASCII/无管道；en 复数两形态 |
| `apps/extension/tests/unit/database/migrations.spec.ts` | 已检查；已修 | v13 表/索引/触发器/值域/seq 排序；fresh 系统表过滤 |
| `apps/extension/tests/unit/server/server-api-warehouse.spec.ts` | 已检查；无异常 | 空库/种子 eventCount、7 档补零、重启持久化、启动+滚动 prune |
| `apps/extension/tests/unit/server/server-flow.spec.ts` | 已检查；无异常 | 内存 prune 新用例；原有有界/顺序不变 |
| `apps/extension/tests/unit/web/web-warehouse-presentation.spec.ts` | 已检查；无异常 | 活动 7 档/百分比/0 事件 |
| `apps/extension/tests/unit/web/web-warehouse-locales.spec.ts` | 已检查；无异常 | 活动占位符/复数/注册+清理 |
| `apps/web/tests/e2e/web-warehouse.spec.ts` | 已检查；无异常 | 活动面板 7 条/共 3 事件；原检索/事件/错误态 |
| `apps/web/tests/e2e/web-records.spec.ts` | 已检查；无异常 | schema v13 文案 |
| `docs/adr/ADR-121-persistent-event-outbox.md` | 已检查；无异常 | D1–D5 与实现一致；验证表 |
| `docs/adr/ADR-118-…` | 已检查；无异常 | 落地记录回写 v13/持久化，不再与实现冲突 |
| `AGENTS.md` | 已检查；无异常 | server/DB/Web 段同步 v13 + activity |
| `CHANGELOG.md` | 已检查；无异常 | 新增/变更记录；历史项保留 |
| `docs/local-stack-guide.md` | 已检查；无异常 | 三视图说明加活动/30 天 |
| `packages/web-ui/QUALITY.md` | 已检查；无异常 | 单测数 3808、仓库行加活动/持久化 |

## 4. 清洁 / 私货 / gitignore

- 未删除测试或生产代码；无遗留进程（仅 DSH 7796）；测试产物/临时库均被 ignore。
- 私货扫描：无 `eval`/`innerHTML`/`document.write`/新 `child_process`；无硬编码凭据；测试中的 UUID/时间戳均夹具。
- gitignore：`apps/server/*.sqlite`、`dist/`、`test-results/`、`.um.agents/tmp/` 均命中规则；无跟踪产物。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3808 passed**（1.1m） |
| Web e2e | **165 passed**（9.2m） |
| 扩展 smoke | **11 passed**（23.3s） |
| 构建 / 内容脚本预算 | exit 0；8 入口 1201 KiB 基线内 |
| 15 道静态门禁 | 全部 exit 0 |
| 真库升级 | v4 副本 → v13：flow_event 5 列 + 2 索引、media 6 触发器、12 行 media 不变 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| v13 `flow_event` | ADR-121 | `EventLog` → app → routes/warehouse events + analytics → web 事件/活动 | 表存在性/索引/顺序/保留均有测试 |
| v13 media 触发器 | 域 Status/Rating 值域 | 所有 SQLite 直写/仓储写入 | 合法边界通过、越界拒绝；不阻断 API 正常值 |
| `EventLog` DB 模式 | app 组合根 | flow emit / API events / overview activity / 测试 | 无 DB 形态保持；写入失败不打断 flow |
| 活动聚合 | contracts schema | analytics → overview HTTP → web activity → e2e | UTC 7 档补零；eventCount 与窗口解耦 |
| 保留策略 | ADR-121 D2 | 启动 prune + emit 每小时 prune → 测试 | 重启/长驻两路径均有证据 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初次审查 | 测试系统表过滤、滚动保留、活动用例类型 | migrations 13/13；server 180/180；type-check 0 |
| R2 | R1 修改后 | 全量回归 | unit 3808/3808；web e2e 165/165；gates 15/15 |
| 终态 | — | 无代码修改（仅文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
