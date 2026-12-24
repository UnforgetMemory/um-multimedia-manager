# umreview 报告 — Web/Server 数据仓库全链路（2026-12-12）

> 审查基准：`git status`（HEAD = 2478119）全部未提交变更，范围含上一轮 ADR-117/118 与本轮 ADR-119/120。信条：寻找失败路径，而非确认成功路径。
> 关联 umpp：`docs/audit/umpp-warehouse-2026-12-12.md`。**全部变更未提交**。

## 1. 变更范围

- 修改 29 个文件（`git diff --stat`：+1052 / −797），新增 31 个文件（server 插件/路由/flow、web warehouse、6 个新 spec、4 个 ADR、1 个 contract）。
- 代码面：`apps/server`（组合根/插件/路由/flow/analytics）、`packages/{contracts,database,web-ui}`、`apps/web`；测试面 13 个 spec；文档面 AGENTS/CHANGELOG/ADR/guide/QUALITY/README。

## 2. 审查发现（按严重度）

### 已在审查中修复（每项均 RED→GREEN 重跑）

**[Medium][Security] `apps/server/src/config.ts:147` — 限流 env 空串静默关闭限流**
- Impact：`UMM_SERVER_RATE_LIMIT_MAX=""` 经 `Number("") === 0` 被解析为「不限流」；部署事故（如 `VAR=${OPTIONAL}` 展开为空）会让治理护栏悄悄消失，与 HOST/DB 的 fail-closed 纪律不一致。
- Evidence：新增 `server-config-edges.spec` 用例先红（`expected RangeError, received 0`），修复后 14/14 绿。
- Recommendation（已执行）：空串显式抛 `RangeError`，未设置才表示关闭；guide 补默认值说明。

**[Low][Correctness] `apps/server/src/flow/events.ts:37` — `EventLog.list(0)` 返回全部事件**
- Impact：`slice(-0)` 等价 `slice(0)`；任何调用 `list(0)` 的消费方会拿到最多 500 条而不是空数组（违反 limit 语义）。
- Evidence：`server-flow.spec` 先红（期望 `[]`，收到 500 条）；修复后 25/25 绿。
- Recommendation（已执行）：`bounded === 0` 显式早返回，并钉住负数/超上限/小数边界。

**[Low][Correctness/Security] `apps/server/src/warehouse/analytics.ts:137-145` — media 海报被塞进 `url`**
- Impact：旧实现把 `posterUrl` 映射到通用 `url` 字段；Web 若按外链渲染会把图片地址当页面链接（错误导航），也让「记录外链」语义失真。
- Evidence：`server-api-warehouse.spec` 断 media `url=null`、`posterUrl` 单独返回；Web `safeRecordUrl` 只放行 http(s)。
- Recommendation（已执行）：契约区分 `url`/`posterUrl`，检索结果按来源渲染。

**[Low][Test/Governance] 新 spec/词典与仓库守卫未接线**
- Impact：`repo-invariants` 要求 e2e spec 登记 QUALITY；`.skip` 需白名单；`web-i18n-usage` 不认识 ADR-120 视图级词典，导致 40 个键被判「未定义」。
- Evidence：全量单测首轮 3 failed（3797 passed）；修复后 3802/3802。
- Recommendation（已执行）：QUALITY 登记 warehouse/transparency 两 spec + 计数更新；skip 白名单加 CDP-only 说明；i18n 守卫扫描视图 `locales.ts` 并排除词典自身。

### 未修复（需人工决定 / 非阻断；遵守「审查期不自动删代码」）

**[Low][Hygiene] `apps/server/src/http.ts:51,90,95,108` — 迁移后遗留死胶水**
- Impact：`readJsonBody` / `markHeadOnly` / `isHeadOnly` / `sendJson` 零消费方（grep 仅定义处），`server-body-limit-close.spec` / `server-http-timeouts.spec` 的注释仍在描述 `readJsonBody` 行为；后来者会把它们当活代码维护。
- Evidence：`grep` 全仓仅 `http.ts` 定义；`orphan:check` 因模块仍被 `HttpError` 导入而不报。
- Recommendation：独立清理波次删除函数 + 更新两处测试注释（需人工确认；本轮不自动删）。

**[Optional][Architecture] `apps/server/src/routes/media.ts:158-176` — stats SQL 与 warehouse overview 重复**
- Impact：`watched`/`average` 口径两处手写，未来改口径可能只改一处产生漂移。
- Evidence：两处 SQL 同为 `status = 2` / `AVG(CASE WHEN rating > 0 …)`。
- Recommendation：下次触碰 media 列表时抽共享查询常量/helper，并让两侧共用测试。

**[Optional][Correctness] `apps/server/src/warehouse/analytics.ts:164` — 派生表 UNION 内层排序无决胜键**
- Impact：同 `updatedAt` 的行在单个表内排序不稳定，`LIMIT` 截断可能丢掉本应进入最终合并的并列行；最终输出仍确定，但在 tie 密集时结果不完整。
- Evidence：内层 `ORDER BY updatedAt DESC LIMIT ?`；外层再按 source/key 排序。
- Recommendation：内层改 `ORDER BY updatedAt DESC, key ASC`。

**[Optional][Security] `apps/server/src/plugins/governance.ts:35` — token 比较非常量时间**
- Impact：仅回环 + 可选 token；若未来开放非回环访问，字符串比较存在理论时序侧信道。
- Evidence：`req.headers['x-umm-token'] !== token`。
- Recommendation：保持回环边界即可；未来对外开放时改 `crypto.timingSafeEqual` + 长度校验。

**[Optional][Reliability] `apps/server/src/app.ts:133` — `app.ready()` fire-and-forget**
- Impact：ready 失败只打日志；若以 `app.server.listen` 直启（兼容测试路径），首个请求可能排队等待。CLI 走 `app.app.listen()` 会正确等待 ready，因此实际部署路径安全。
- Evidence：兼容注释 + `server-*` 测试全绿。
- Recommendation：保持现状（兼容测试面）；如未来移除直连 listen 测试，可改为 fail-fast。

**FYI — 注释语言**：umreview 规则要求英文注释，但本仓既有源码统一中文 WHY 注释（`app.ts`/`routes/*`/`migrations.ts` 等）。本轮沿用仓库现行风格，未做全仓语言迁移；如需切英文，应作为独立治理波次。

## 3. 逐文件检查矩阵

### Server

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `apps/server/src/app.ts` | 已检查；Optional（ready 兼容） | 组合根 180 行；`app.server` 兼容；`flow/events` 暴露给测试；close 幂等 |
| `apps/server/src/config.ts` | 已检查；**发现并修复 Medium** | 空串限流 fail-closed；service token trim/空串校验 |
| `apps/server/src/main.ts` | 已检查；无阻断 | listen Promise 错误可操作提示；关闭路径复用；启动失败 9 例绿 |
| `apps/server/src/routes.ts` | 已检查；无异常 | 仅 `registerRoutes` 再导出；无遗留符号引用 |
| `apps/server/src/routes/deps.ts` | 已检查；无异常 | 只读依赖注入；无隐式单例 |
| `apps/server/src/routes/index.ts` | 已检查；无异常 | 注册顺序：业务路由先、静态兜底最后 |
| `apps/server/src/routes/system.ts` | 已检查；无异常 | /health 真碰库、503 可操作文案；server-info 不含路径/凭据 |
| `apps/server/src/routes/records.ts` | 已检查；无异常 | zod 边界；q 转义；表名白名单；单段路由保留 400 语义 |
| `apps/server/src/routes/media.ts` | 已检查；Optional（stats 重复） | CAS 409 携 current；seasons-audit 分页；body 校验 |
| `apps/server/src/routes/marks.ts` | 已检查；无异常 | 幂等键、404/400 映射、DELETE 级联由应用层 |
| `apps/server/src/routes/warehouse.ts` | 已检查；无异常 | 三端点；query safeParse；错误 400；只读 |
| `apps/server/src/routes/static.ts` | 已检查；无异常 | hijack 后安全头直写 raw；`/api` 不落 SPA；HEAD 兼容 |
| `apps/server/src/plugins/security.ts` | 已检查；无异常 | Host 白名单 + 安全头；403 关闭连接 |
| `apps/server/src/plugins/observability.ts` | 已检查；无异常 | 只记路径不记 query；UUID 折叠；slow/error 过滤 |
| `apps/server/src/plugins/governance.ts` | 已检查；Optional（timing） | token 只保护写方法；429 + retry-after；默认关闭 |
| `apps/server/src/plugins/transport.ts` | 已检查；无异常 | preParsing 边读边限；415 JSON 闸；压缩/ETag 兼容 |
| `apps/server/src/plugins/error-handler.ts` | 已检查；无异常 | 500 不泄内部；Fastify 码映射 |
| `apps/server/src/flow/registry.ts` | 已检查；无异常 | 具名 flow；未知流显式抛错；重名覆盖有测试 |
| `apps/server/src/flow/events.ts` | 已检查；**发现并修复 Low** | `limit=0` 短路；500 上限；新→旧 |
| `apps/server/src/flow/flows.ts` | 已检查；无异常 | 6 条内置流；事件扇出；wire 形状不变 |
| `apps/server/src/warehouse/analytics.ts` | 已检查；**发现并修复 Low**；Optional（tie） | 口径、LIKE 转义、表名白名单、url/poster 分离 |
| `apps/server/package.json` | 已检查；无异常 | 仅新增 fastify 5；无多余依赖 |
| `apps/server/src/http.ts`（实体未改） | 已检查；**发现 Low 死胶水** | 仅 `HttpError`/常量仍被使用；函数零消费 |

### Contracts / Database

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `packages/contracts/src/api-warehouse.ts` | 已检查；无异常 | 请求 + 响应 zod；字段语义注释；无循环依赖 |
| `packages/database/src/migrations.ts` | 已检查；无异常 | v12 只加索引；`pragma_table_info(?)` 参数化；旧库升级保数据 |
| `package-lock.json` | 已检查；无异常 | 锁文件更新可复现；仅 fastify 依赖树 |

### Web

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `apps/web/src/App.vue` | 已检查；无异常 | 三视图 + 懒加载 + 深链接切视图；shell 宽屏 |
| `apps/web/src/i18n.ts` | 已检查；无异常 | `registerMessages` 幂等；主词典只留壳键 |
| `apps/web/src/view.ts` | 已检查；无异常 | VIEWS 扩展；脏值回落 |
| `apps/web/index.html` | 已检查；无异常 | 首帧标题三语 + warehouse；未知视图回落 movies |
| `apps/web/src/locales/{zh-CN,zh-TW,en}.ts` | 已检查；无异常 | 仅新增 `nav.warehouse`；键集一致 |
| `apps/web/src/warehouse/api.ts` | 已检查；无异常 | 查询串构造；错误面；超时复用 |
| `apps/web/src/warehouse/presentation.ts` | 已检查；无异常 | 百分比分母/缺数据占位/Intl 缓存；来源键显式字面量 |
| `apps/web/src/warehouse/locales.ts` | 已检查；无异常 | 三语键集一致；en ASCII；无管道；前缀隔离 |
| `apps/web/src/warehouse/WarehouseView.vue` | 已检查；无异常 | `<search>`+原生 form（IME 安全）；aria-describedby；装饰条 aria-hidden；错误/空态/窄屏 |
| `apps/web/src/warehouse/warehouse.css` | 已检查；无异常 | 全令牌；字号 role token；断点阶梯内；`:has` 在 Chrome 119 基线 |
| `packages/web-ui/src/input/Input.vue` | 已检查；无异常 | 新 prop 只落内层 input；默认空串不渲染属性 |
| `packages/web-ui/src/theme.css` | 已检查；无异常 | ADR-117 全局令牌覆盖；双主题对称 |
| `apps/web/src/styles.css` / `movies.css` | 已检查；无异常 | 删除两处旧局部覆盖，材质令牌成为唯一源 |

### 测试

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `apps/extension/tests/unit/server/server-api-warehouse.spec.ts` | 已检查；无异常 | 5 例：overview/search/事件/边界/纯函数；zod 响应 parse |
| `apps/extension/tests/unit/server/server-flow.spec.ts` | 已检查；无异常 | 4 例：有界/注册/内置流/组合根 |
| `apps/extension/tests/unit/server/server-governance.spec.ts` | 已检查；无异常 | 4 例：token 读写分权/默认开放/限流/安全头 |
| `apps/extension/tests/unit/server/server-config-edges.spec.ts` | 已检查；新增 2 例 | 限流与 token env 边界；RED→GREEN 证据 |
| `apps/extension/tests/unit/database/migrations.spec.ts` | 已检查；无异常 | v12 升级/数据不动/索引计划；版本断言 12 |
| `apps/extension/tests/unit/web/web-warehouse-api.spec.ts` | 已检查；无异常 | 路径/默认 limit/编码/错误面 |
| `apps/extension/tests/unit/web/web-warehouse-presentation.spec.ts` | 已检查；无异常 | 统计卡/三类分布/格式化缓存 |
| `apps/extension/tests/unit/web/web-warehouse-locales.spec.ts` | 已检查；无异常 | 键集/ASCII/无管道/占位符/注册幂等清理 |
| `apps/extension/tests/unit/web/web-i18n-usage.spec.ts` | 已检查；已修 | 视图词典并入使用面；排除词典自身 |
| `apps/extension/tests/unit/web/repo-invariants.spec.ts` | 已检查；已修 | QUALITY 登记 + skip 白名单 |
| `apps/extension/tests/unit/web/web-locales.spec.ts` | 已检查；无异常 | 首帧标题字典加 warehouse |
| `apps/extension/tests/unit/web/web-view.spec.ts` | 已检查；无异常 | VIEWS 循环覆盖 warehouse |
| `apps/web/tests/e2e/web-warehouse.spec.ts` | 已检查；无异常 | 全链路 + 错误态 + label/describedby + 390/320 reflow |
| `apps/web/tests/e2e/web-reduced-transparency.spec.ts` | 已检查；无异常 | CDP reduce；非 Chromium 动态跳过已登记 |
| `apps/web/tests/e2e/web-ui-axe.spec.ts` | 已检查；无异常 | 仓库 5 状态扫描；serious/critical 0 |
| `apps/web/tests/e2e/web-records.spec.ts` | 已检查；无异常 | schema v12 文案同步 |

### 文档

| 文件 | 结论 | 证据/备注 |
| --- | --- | --- |
| `docs/adr/ADR-117-reduced-transparency.md` | 已检查；无异常 | CSS 语义与验证表一致 |
| `docs/adr/ADR-118-data-flow-service-station-fastify.md` | 已检查；无异常 | 新增落地记录；与代码/测试一致 |
| `docs/adr/ADR-119-sqlite-analytics-indexes.md` | 已检查；无异常 | 索引/口径/不采纳项/验证 |
| `docs/adr/ADR-120-view-scoped-locales.md` | 已检查；无异常 | 预算冲突与注册方案；验证数字与实测一致 |
| `AGENTS.md` | 已检查；无异常 | server/web/database 段同步；project structure 更新 |
| `CHANGELOG.md` | 已检查；无异常 | Unreleased 记录新增/变更/修复/性能 |
| `docs/local-stack-guide.md` | 已检查；无异常 | 三视图 + 两个新 env |
| `packages/web-ui/QUALITY.md` | 已检查；无异常 | spec 登记/计数/axe 状态/单位数 3802 |
| `packages/web-ui/README.md` | 已检查；无异常 | UiInput 新 prop 登记 |

## 4. 清洁项

- 未删除任何测试/代码（死胶水列为待确认项）。
- 无遗留服务：审查后仅 DSH 自身 7796 监听；8787/5180/4173 无残留。
- 测试产物 `test-results/`/`playwright-report/`/`*.log` 均被 gitignore 覆盖；`.um.agents/tmp` 为忽略目录。
- 未提交任何变更。

## 5. 私货检查

- `.um.agents/constraints/` 不存在 → 无申报约束可对照。
- 全量扫描新增/修改代码：无 `eval` / `innerHTML` / `document.write` / `new Function` / `child_process` 新增使用；server 无业务 `fetch`。
- 无隐藏后门/硬编码凭据；`s3cret` 仅为治理测试夹具。
- 敏感信息扫描：仅 env 名与测试夹具命中；无真实密钥/token/内网地址。

## 6. 验证证据

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型 | `npm run type-check` | 6 workspace 全过 |
| 单元 | `npx playwright test tests/unit` | **3802 passed**（1.1m） |
| Web e2e | `npx playwright test`（apps/web） | **165 passed**（9.4m）；改后 warehouse spec 单跑 2/2 |
| 扩展 e2e smoke | x115 + x44 + x65 + x94 | **11 passed**（1 + 10） |
| UI probes | `npm run web:probes` | **28/28，1085/1085 断言** |
| 构建 | `npm run build` | exit 0 |
| 内容脚本体积 | `npm run bundle:check` | 8 入口全部基线内（1201 KiB） |
| 静态门禁 | 15 道（arch/ds/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format） | 全部 exit 0 |
| 真库升级 | 本地 v4 副本 → migrate | v4→v12；media 4 索引 + 15 派生表索引；数据不动 |
| gitignore | `git check-ignore -v` | sqlite/wal/dist/test-results/.um.agents/tmp 全部命中规则；无跟踪产物 |

## 7. 溯源矩阵（修改点 → 上游/下游）

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| `api-warehouse` 响应 schema | ADR-118 分析业务 | `routes/warehouse`、`analytics`、web `api.ts`、3 个 spec | 形状单一权威；无第二套类型 |
| 分析口径（status/rating/四档/平台分母） | ADR-119 | overview 端点 → web 统计卡/分布 → e2e 断言 | 口径在契约+测试双钉位 |
| schema v12 索引 | 列表/检索 ORDER BY | `migrations`/`ensureRecordTable` → 启动 migrate → `/health` 版本 → web records e2e | 旧库（实为 v4）逐级升级成功，索引全部生成 |
| `registerMessages` | ADR-111 预算 | `i18n.ts` → `WarehouseView` setup → 三语 t()/e2e | 首屏 73.7 KiB；仓库 chunk 自带词典 |
| 新 env（token/限流） | ADR-118 D6 | `loadConfig` → `createApp` → `governance` → guide/测试 | 空串 fail-closed；默认关闭 |
| `UiInput.ariaDescribedby` | 无 | web-ui README/QUALITY → WarehouseView → e2e label/describedby 断言 | 属性落内层 input（断言证明） |
| App 深链接 | 视图切换 | `open-media` → `setView` + `replaceMediaHash` → MoviesView 恢复 | e2e 打开详情成功 |

## 8. 重审记录

| 轮次 | 触发 | 修改 | 重审证据 |
| --- | --- | --- | --- |
| R1 | 初次五轴扫描 | 限流空串、EventLog(0)、url/poster、守卫接线 | 相关 spec RED→GREEN；server 174/174 |
| R2 | R1 修改后 | 视图词典/i18n 守卫/QUALITY 登记/格式 | 全量单测 3802/3802；format 0；web e2e 165/165 |
| R3 | R2 测试增强 | e2e 增加 label/describedby + 390/320 reflow；文档计数 | warehouse spec 2/2；无运行时代码改动 |
| 终态 | — | 无新增代码修改（仅文档/测试断言） | 15 门禁全绿；未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
