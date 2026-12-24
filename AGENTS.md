# AGENTS.md

## 项目

**UMM（Unified Multimedia Manager）** — Chrome 扩展（Manifest V3），统一管理豆瓣/IMDb/NeoDB/TMDB/Bangumi/PT 站的观影收听记录，支持跨平台同步、PT 种子淡化、WebDAV 备份。Vue 3 + TypeScript + WXT + Tailwind CSS v4 + reka-ui。当前版本 5.19.0。

## 快速命令

```bash
npm run dev             # 开发（WXT 热更新；内容脚本注入不可靠，仅调 UI 用）
npm run dev:build       # Dev 编译（无热更新/无 dev 服务器，全量确定性）→ dist/chrome-mv3-dev，日常联调推荐
npm run build           # 生产构建 → dist/chrome-mv3（先同步注入层 CSS 到 publicDir，再 fix-paths，不可跳过）
npm run type-check      # vue-tsc --noEmit（类型门禁，提交前必跑）
npm run test:unit       # Playwright 单元测试（tests/unit，jsdom 级夹具）
npm run test:e2e        # 扩展级真实浏览器交互测试（需先 npm run build；tests/e2e 用本地模拟页面替换宿主站点）
npm test                # 全部 Playwright 测试（默认配置 testIgnore 掉 tests/e2e，避免单测扫到需要扩展上下文的用例）
npm run server          # 本地后端（apps/server，tsx 直跑 TS；默认回环 127.0.0.1:8787，SQLite 落 umm-server.sqlite）
npm run server:dev      # 同上 + watch 重载
npm run web             # 本地管理界面（apps/web，Vite dev；/api 与 /health 代理到 127.0.0.1:8787；**dev 默认内存 mock，连真实 server 用 `VITE_MOVIES_MOCK=0 npm run web`**；默认绑 127.0.0.1，地址 http://127.0.0.1:5180/）
npm run web:build       # Web 构建（静态产物 apps/web/dist）
npm run web:preview     # 预览构建产物（同源代理，dev 服务器）
npm run web:e2e         # Web 端到端（**先 web:build** 再跑；真 server+preview+chromium，无扩展依赖，可无头跑）
npm run seed:demo       # 电影 demo 种子（幂等；12 部影片 + 4 标注；默认写 apps/server/umm-server.sqlite）
npm run db:restore      # 从迁移前备份恢复库（-- --list 列备份；原库改名保留不删除；先停 server）
npm run media:ingest    # 批量导入媒体（-- <file.json>；--dry-run 只校验；形状即 POST /api/ingest/media 请求体）
npm run data:export     # 扩展数据导出：`-- pack <file.json>` 打 ZIP（纯 Node）；无参打印浏览器内导出步骤
npm run data:import     # 扩展数据导入：解压最新 ZIP + 校验 + 打印浏览器内导入步骤（**不能直接写 IndexedDB**）
npm run mcp             # MCP stdio 服务（apps/mcp；只读工具面，UMM_MCP_SERVER_URL 默认 127.0.0.1:8787）
npm run i18n:check      # i18n 键完整性检查
npm run arch:check      # 架构分层守卫（七层依赖方向 + 共享层 composable 消费方 ≥2（H）+ 注入界面交互语义（E3））
npm run ds:check        # 设计令牌门禁（三层令牌 + 对比度/对称断言 + 密度档完备性 + web 排版令牌化）
npm run scope:check     # 样式作用域守卫（注入宿主页面的样式禁止裸选择器，ADR-026 D7）
npm run naming:check    # 文件命名守卫（kebab-case / PascalCase .vue / <domain>-extract 统一，ADR-026 D6）
npm run size:check      # 文件尺寸守卫（src/tests/packages 单文件 ≤600 行，防 God 文件反弹，ADR-026 需求 9）
npm run bundle:check    # 内容脚本体积棘轮（需先 build；8 个入口基线，ADR-084）
npm run doc:check       # 事实源指针守卫（源码注释 + **活文档**里的路径必须真实存在；ADR/审计豁免，ADR-026/055）
npm run orphan:check    # 孤儿模块棘轮（新增无测试引用的 src / packages / apps/server 模块即失败，基线只可缩小，scripts/orphan-tests-baseline.json）
npm run gates:self-test # 门禁自证聚合（十门 bite+误报双检：cjk/console/scope/design-tokens/doc/size/i18n/naming/any/isolation；orphan 有独立在册链）
npm run any:check       # 显式 any 守卫（AST 级 AnyKeyword，覆盖 src + tests 与 .vue 的 script 块）
npm run isolation:check # 测试全局隔离棘轮（spec 改写 globalThis 必须登记还原，scripts/test-globals-baseline.json）
npm run console:check   # 诊断出口棘轮（src 内裸 console.* 必须走 libraries/utils/logger，scripts/console-baseline.json）
npm run cjk:check       # 裸中文棘轮（apps/extension/src/scenario/douban 的引号口径 + 模板文本口径只可降不可升，应走内容 i18n 词典，scripts/cjk-baseline.json）
npm run isolation:baseline # 隔离基线重生成（只应在收口了泄漏 spec 之后，基线只能缩小）
npm run lint            # oxlint 静态检查（正确性规则；--deny-warnings 零警告门禁）
npm run format          # Oxfmt 全量格式化（统一风格：semi/单引号/printWidth 100/LF，ADR-026 D8）
npm run format:check    # 格式化门禁（CI Static Gates 同列）
npm run package:patch   # 版本号 + 全新构建 + 打包（不自动提交/打 tag；minor/major 同理）
npm run zip             # 先同步注入层 CSS，再构建 + 打包 Chrome 商店包
```

> Monorepo（2026-10-09 W3 起）：上述命令在仓库根均为 workspace 代理（等价 `npm run <name> -w @umm/extension`）；扩展实体（src/tests/scripts、wxt 与 playwright 配置）与全部门禁脚本位于 `apps/extension/`。

质量门禁（本地提交前）：`type-check` → `arch:check` → `ds:check` → `scope:check` → `naming:check` → `size:check` → `doc:check` → `orphan:check` → `any:check` → `isolation:check` → `console:check` → `cjk:check` → `i18n:check` → `lint` → `format:check` → `build`（见 ADR-026 D8）。
**web e2e 跑的是构建产物**：`apps/web/tests/e2e` 由 `vite preview` 消费 `apps/web/dist`——改完源码直接 `npx playwright test` 会**继续跑旧产物**，从而得到「改前也红」的假结论（2026-12-01 真实踩过：差点把真回归误判成既存缺陷）。务必先 `npm run web:build`；`npm run web:e2e` 自带 build，单跑 spec 不带。
**本地偶发假红排查**：全量 `test:unit` 失败但单跑通过时，先 `tee` 全量日志并用 `x ` 行定位（`Select-Object -Last N` 会把失败详情截掉）；连续 2–3 次 standalone 全绿再按「负载瞬态」记录。排查前确认没有遗留 preview/runner 子进程占用资源（e2e/probes 结束应清理；本仓 dev 栈仅 API 8787 + web 5180）。
**扩展 e2e 现实（2026-12-01 实测）**：全量 = **77 specs / 321 用例 / ≈17 分钟**（headed Chromium + 真构建产物，`npx playwright test -c apps/extension/playwright.e2e.config.ts`）；
CI 只跑 **4 条冒烟**（`x115` 真 server 全环 + `x44`/`x65`/`x94` 形状契约，本地复演 11 用例 / 23.2s）。
**纪律：改 DOM 形状或 a11y 语义（`div`/`span` → `<a>`/`<button>`、改选择器、改 role/tabindex）必须本地跑一次全量**——
2026-12-01 实测到 6 条锁形状的用例在「其余 16 道门禁全绿」下红了很久（见 ADR-050）；`arch:check` 的 E3 规则负责挡住「新写裸 `<div @click>`」这一半。

CI 侧（7 个 job，`typecheck` 之后并行）：`Type Check` → `Static Gates`（arch/ds/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format；另含 `web:build`）/ `Unit Tests`（`test:unit` 全量）/ **`Web E2E`（2 分片矩阵**：`--shard=N/2`，44 spec / 160 用例，单 shard 实测 3.7–4.8 min）/ **`Extension E2E (smoke)`**（先 `build` 再跑 4 条：`x115` 真 server 全环 + `x44`/`x65`/`x94` 形状契约）/ `UI Probes`（`web:probes`，`UMM_PROBE_JOBS=3`，28 个原语探针 / 1085 条断言 / ≈75–90s；**跑完逐探针对账「实测断言 == 文档登记」，少一条即失败**，见 ADR-079）/ `Build (chrome|firefox)`，任一失败即阻断构建。**分波自测不算验证**——跨文件全局桩会互相污染，结论只认仓库级合并复跑（见 `docs/audit/umpp-revisit-audit-2026-09-26.md` §7）。**搬迁/改 workflow 后必须本地复演 workflow 逐条命令**（CI 从未运行=黑盒；先例：W3 后 release.yml 的 zip 相对路径少算一级——工件落到 `apps/`、下一个 tag 才会爆，2026-10-09 复演时捕获）。

## 环境

- **Node 24 LTS（强制）**：版本由 `.nvmrc` / `.node-version` 锁定，`package.json` `engines` = `>=24.0.0 <25`（`.nvmrc` / `.node-version` 同为 24），CI 用 `actions/setup-node` 的 `node-version-file: '.nvmrc'`（单一事实源）。
  Node 22 加载 jsdom 会崩（`ERR_VM_MODULE_LINK_FAILURE`）→ `test:unit` 全灭；本机跑单测请确保 `node -v` 为 24.x。
- **测试内起 HTTP 监听一律经 fetch-safe helper**：扩展侧 `apps/extension/tests/helpers/fetch-safe-port.ts`（`listenFetchSafe`/`fetchSafeFreePort`）、web 侧 `apps/web/tests/e2e/fetch-safe-port.ts`（`fetchSafeFreePort`）——动态端口范围非默认的机器（本机 1024–15000）上 `listen(0)` 可能分到 fetch 规范坏端口表内的端口，命中即**确定性** `TypeError: fetch failed [cause]: bad port`（非负载）。
- **TypeScript 6.x（TS 7 暂缓）**：TS 7 是原生编译器，包 `exports` 不再暴露 `typescript/lib/tsc`，`vue-tsc` 直接 `ERR_PACKAGE_PATH_NOT_EXPORTED`。
  升级 TS 前必须先确认 vue-tsc 支持；当前锁 `^6.0.3`（`npm outdated` 会持续显示 7.x，属**预期**）。
- **运行时基线 = Chrome 119**（manifest `minimum_chrome_version`）：可安全使用 ES2024 运行时 API（`Map.groupBy` 117+、`Promise.withResolvers` 119+）；
  **显式资源管理 `using` 需 Chrome 134**，超出基线，勿用。
- 构建产物 `dist/`（生产 `chrome-mv3` + `firefox-mv2`）与 `dist/chrome-mv3-dev` 均在 gitignore 内。

## 架构

### 入口（`apps/extension/src/entrypoints/`，WXT 文件式入口）

| 入口                                                                         | 作用                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background.ts` + `background/handlers/`                                     | Service Worker：消息路由 + IndexedDB 单例 + DataScheduler。**所有 DB 访问必经此处**                                                                                                                                                                                                                                                                               |
| `content.ts` + `content/`                                                    | legacy 注入系统：非 Douban / 非 Sehuatang 站点（IMDb/NeoDB/Mukaku/PT/JavDB/TMDB）                                                                                                                                                                                                                                                                                 |
| `douban-early.content/` + `douban-main.content/`                             | 新 Douban 注入：document_start 建 Shadow DOM overlay，document_idle 挂载 Vue app                                                                                                                                                                                                                                                                                  |
| `sehuatang-early.content/` + `sehuatang-main.content/`                       | 新 Sehuatang 注入（ADR-024）：early 建壳 + 首帧背景（列表页/搜索页/首页均建壳），main 接管 overlay 编排——**风控页（DOM 双标记检测，优先级最高）**/ 列表页（`runSehuatangOverlayApp`）/ 搜索页（`runSehuatangSearchApp`，仅 dimmer 不落库）/ 首页（`runSehuatangIndexApp`，导航层不触已看库）；帖子详情页走静默记录，不建 overlay、不注入 UI。**不经 legacy 管线** |
| `popup/` `options/`                                                          | Vue SPA（统计/设置）                                                                                                                                                                                                                                                                                                                                              |
| `bilibili.content/` `bilibili-homepage.content/` `youtube-homepage.content/` | 单站内容脚本                                                                                                                                                                                                                                                                                                                                                      |

### 三套内容注入系统

1. **legacy**（`content.ts` → `content/router.ts` → `handlers/`）：服务所有非 Douban、非 Sehuatang 站点。Douban 域名在 content.ts 的 `excludeMatches` 排除；Sehuatang 的 matches 已从 content.ts 整体移除（由双入口接管），路由表亦无对应项。
2. **新 Douban**（`douban-early/douban-main` → `apps/extension/src/scenario/douban/`）：32 个页面类型，Shadow DOM 完全样式隔离。每页 `pages/{type}/App.vue + config.ts + data.ts + types.ts`。经 `scenario/douban/shared/legacy-bridge.ts` 复用 legacy 的 4 个模块（FloatingToast/i18n/neodb-push/injectGlobalStyles）。
3. **新 Sehuatang**（`sehuatang-early/sehuatang-main` → `apps/extension/src/scenario/sehuatang/`）：URL 判型唯一源 `packages/platform-adapters/src/sehuatang/url.ts`（app 侧 `apps/extension/src/scenario/sehuatang/url.ts` 为冻结薄再导出；`classifyPage` 统一分流 thread/forumdisplay/search/index）；**风控页例外**——任意路径可返回，DOM 双标记检测（`risk-extract.ts` 的 `isRiskGateDocument`）优先于 classifyPage，进入按钮点击委托原 DOM 按钮（站点 JS 绑定写 safeid cookie + 重载）；样式为 TS 模板常量（非 `?raw`，Playwright node 侧可解析），经 `uslVarsForHost()` 把 `THEME_VARS`/`THEME_VARS_DARK` 重宿主到 `:host`；四个编排入口：`app.ts`（列表页，ADR-024）/ `app-home.ts`（首页，分区卡片网格，导航层）/ `app-search.ts`（搜索页，结果卡片 + 跨页 dimmer）/ `app-risk.ts`（风控页，主题化重建面板）。详情数据走独立缓存库 `umm-sehuatang-cache`（可重建，不进备份），经 `SEHUATANG_CACHE_*` 消息访问。

### 领域层（`packages/domain/`，workspace 包 `@umm/domain`，纯 TS 无框架依赖）

> Monorepo Phase 1（W2，2026-10-09）：`src/domain` → `packages/domain/src`。外部导入一律 `@umm/domain/<子路径>`（tsconfig paths 指源码；构建经 workspace 软链 + package exports 解析）；包内只用相对导入（`arch:check` D2 守卫；禁 `@/` 别名与越根相对路径）。

- `record/store-record.ts` — 不可变聚合根（Status/Rating 值对象，`toSnapshot()`/`fromSnapshot()` 序列化）
- `record/record-service.ts` — 跨平台 sync（经 `i-record-repository.ts` 的 `IRecordRepository` 接口，仅 findByKey/save）
- `identity/identity.ts` — 跨平台身份（`Identity.fromUrl()` 解析 URL）
- `platform/platform.ts` — **`Platform.KNOWN` 是平台唯一清单**，`config.ts` 的 `Provider` 类型派生自它
- `platform/media-type.ts` — `MediaTypeId` 联合（movie/tv/music/book/game）

### 契约层（`packages/contracts/`，workspace 包 `@umm/contracts`）

> Monorepo Phase 1（W4，2026-10-09）自 app 的 `types/` 抽取：消息协议 + 设置镜像 + 共享数据形状 + 第三方响应线形。app 经 `@/types` barrel 再导出，消费面不变；包内仅相对导入 + 白名单跨包引用（contracts→domain；`arch:check` D2 守卫）。

- `messages.ts` — 35 项 `MessageType` 单一权威；新增消息四处同步（见「消息流」节）
- `settings.ts` — `AppSettings`/`DebugSettings`/`LogLevel`/WebDAV 凭据镜像（字段名即存储键名）
- `data.ts` — StoreRecord 快照 alias / `ExportData` / `PtIdCacheEntry` / `AdultAvId` / `MigrationStatus` / Sync 预检族 / `Statistics`
- `integrations.ts` — `ShelfItemResponse`（NeoDB）/ `SehuatangDetailCacheEntry`；provider 侧 re-export 维持冻结导入路径
- `platform.ts` — `Provider` 派生 alias（与 app 的 `@/libraries/config` 同源 `Platform.KNOWN`）

### 数据层（`packages/database/`，workspace 包 `@umm/database`，**server 专属**）

> P5-1（2026-10-09）：SQLite 持久化（better-sqlite3 13.x；`@types/better-sqlite3` 仅用稳定核心面）。显式 SQL + `user_version` 迁移轴；`SqliteRecordRepository` 实现 domain 的 `IRecordRepository`。浏览器运行时禁引（`arch:check` G 规则）。**存储粒度（2026-10-11 设计裁定）**：平台×媒体类型「一类型一表」（如 `douban_movie`）——写入线收扩展存量形状 `'<provider>_records'`，服务端按键 `'{type}::{id}'` 前缀派生；查询/列举面以表名寻址。

- `open.ts` — 打开库（WAL + `synchronous=NORMAL` + `busy_timeout`）
- `migrations.ts` — `migrate()`（事务内 `user_version` 推进；`CURRENT_SCHEMA_VERSION` 单一源；v2 = v1 单表 → 类型多表，保数据迁移 + rating 整数化，不可派生行拒迁；v3 = media 主体表 + media_provider_link 关联表追加，ADR-031；v4 = marks 标注层两表追加（mark_links 关联键 = mediaId），ADR-032；v12 = 分析面索引：media 四条（updated/kind/status/rating 与列表 ORDER BY 同键序）+ 派生表逐表 `updatedAt` 索引，ADR-119；v13 = `flow_event` 持久化 outbox（seq/id/at/type 索引）+ media status/rating 值域触发器，ADR-121；v14 = 派生记录表 status/rating 值域触发器（新表建表即带），ADR-122；v15 = media year 1800–2200 / runtime 0–10000 触发器 + `idx_media_year`，ADR-124；v16 = `idx_media_kind_year`（年份筛选/facets），ADR-127）
- `store-tables.ts` — 表名派生与白名单（`douban_records` + `movie::…` → `douban_movie`；SQLite 表名不可参数化 ⇒ 校验 `[a-z0-9_]+` 后带引号拼接）
- `record-repository.ts` — 记录读写 + upsert（`recordVersion`＝当前值+1；按键前缀分派类型表；sync 的「权威全集」覆盖该 provider 全部类型表——本轮未出现的类型表整体清空）

### 适配器层（`packages/platform-adapters/`，workspace 包 `@umm/platform-adapters`，P7 起）

> 平台适配器：平台判型 / 外部 ID 提取 / DOM 提取 / 平台特有归一（DOM→纯数据，不触数据库与应用状态）。D2 白名单**仅 {domain, contracts}**；包内只能用相对导入。迁移模式：逐字搬移 → **app 侧原路径改薄再导出**（`export { … } from '@umm/platform-adapters/…'`，消费面零改动）→ spec 留原路径钉死冻结链 → 仓库级 battery 收口。

- `imdb/` · `bangumi/` · `douban/` · `sehuatang/` · `adult-av/` · `mukaku/` · `common/` — 22 文件：scan / search-item；bangumi-extract / bangumi-list-extract；subject-id / extract / paginator / rating-scale / title-year / image-size / subject-keys / cross-platform-links；url / home / risk / sehuatang / search-extract；adult-av models；mukaku config / dom / resolve；common status-label-key
- 迁移面收口（2026-10-09）：其余模块经复核归 app 侧——页面编排（douban 页数据/UI）、展示格式化（format-count / collect-title-label，依赖 content i18n）、数据装载编排（record-cache-core，依赖 Store）；`Domain` 与 `UrlIdentity` 已同步下沉 domain / contracts。application 层路由待立项（计划 §7）

### 本地后端（`apps/server/`，workspace 包 `@umm/server`，P5-2）

> 独立 Node API（ADR-028 D2；**ADR-118 起 HTTP 核心 = Fastify 5 + zod**，替代原 `node:http` 手写路由）。tsx 直跑 TS 源码（`npm run server`）。默认回环 `127.0.0.1:8787`（`UMM_SERVER_HOST/PORT/DB` 覆盖）；权威源仍是扩展 IndexedDB（ADR-028 D1：server 只读镜像 + ingest 推入口）。本期范围限定「数据存储 + 分析/搜索业务」（ADR-118），**wire 契约不变**，web/MCP 零改动可连。

- `main.ts` — CLI 入口（loadConfig → createApp → `app.listen` + SIGINT/SIGTERM 优雅关闭；`orphan:check` 按副作用入口登记豁免）
- `app.ts` — `createApp()`：openDatabase + 完整性检查 + migrate + 仓储/应用服务 + `FlowRegistry` + Fastify 组合根；对外仍暴露 `app.server`（兼容既有测试直接 listen）。`close()/closeGracefully()` 关服务与关库
- `plugins/` — 接入层护栏：`security`（安全头 + Host 白名单防 DNS rebinding）/ `observability`（访问日志）+ `governance`（可选 service token `UMM_SERVER_SERVICE_TOKEN` + 限流 `UMM_SERVER_RATE_LIMIT_MAX`）/ `transport`（Content-Type 闸门、preParsing 体积闸、br/gzip 压缩）/ `error-handler`（HttpError/Fastify 错误码 → JSON）
- `flow/` — 服务流编排：`registry`（具名 `Flow<I,O>` 注册中心）/ `events`（ADR-121 起 SQLite 持久化 `flow_event`，启动 prune 30 天；无 DB 时保留有界内存形态）/ `flows`（ingest.records / ingest.media / media.create / media.update / media.delete / marks.set；新增业务注册新 flow 即接入，不动路由骨架）
- `warehouse/analytics.ts` — 分析搜索层（本期新业务）：`getOverview`（按 kind/status/platform 聚合 + 镜像行数 + 近 7 日事件活动 + byRating 固定 11 档 / byYear Top10 / topGenres Top10（JSON 容错）/ topRated 5 条；`watched` 只认 status=2、均分只算 rating>0、byStatus 固定 0..3 四档、平台分布分母=关联数）/ `search`（跨 media + 全部 `<provider>_<type>` 表的字面 LIKE 检索，动态表名白名单校验；支持 `offset`/`source`/`hasMore` 分页，每来源取 offset+limit+1；media 的 url=null、posterUrl 单独返回）
- `routes/` — `system`（`/health` 真碰库、`/api/server-info`）/ `records`（`/api/ingest/records`、`/api/stores`、`/api/records` 列表与单条，wire 语义同旧版）/ `media`（ADR-031 media 面 + seasons-audit + ADR-123 CAS 删除 + ADR-125 备份导出 + ADR-134 备份原子导入 + ADR-127 `/api/media/facets` 与 `year`/`decade` 筛选）/ `marks`（ADR-032 marks 面）/ `warehouse`（`/api/warehouse/overview|search|events|audit`，audit 支持 ADR-140 `deep=1` + ADR-135/136 孤儿 mark/provider links 显式清理；默认只读体检）/ `static`（web/dist 同源托管 + SPA 回落，安全头直写 raw）
- HTTP 线形契约在 `packages/contracts/src/api.ts`（记录线）/ `api-media.ts` / `api-marks.ts` / `api-warehouse.ts`（分析搜索线，zod 为唯一权威）；应用操作层在 `packages/application`；server 的 console 是运维输出通道（不在 console:check 棘轮范围）
- 扩展侧手动镜像（P5-3）：`LOCAL_SERVER_SYNC` 消息 → `handlers/local-server.ts`（读设置 `localServerUrl`，缺省回环 8787）→ `provider/local-server/` 三件（client/sync-all/pusher）→ 对 `RECORD_STORES` 逐 store 整包 sync；UI = Sync 页「本地镜像」子页（地址保存 + 立即同步 + 结果展示）；manifest 静态 `http://127.0.0.1/*`（暂定，optional 备选待裁）；自动触发（chrome.alarms/写扩散）待裁决

### Web 管理界面（`apps/web/`，`@umm/web`）

> 三个顶层视图（默认「我的媒体库」）：`movies/`（海报墙 + 详情编辑 + 标注）、`records/`（IndexedDB 镜像浏览）、`warehouse/`（ADR-118/119/121/124 分析检索面：概览 / 类型·状态·平台·评分·年份·题材分布 / 近 7 日活动 / 高分榜 / 跨实体检索 / 持久化服务流事件）。视图切换状态由 `App.vue` 持有并持久化（`view.ts`）；详情深链接走 hash `#media=<id>`。

- `warehouse/` — `api.ts`（overview/search/events/audit 只读端点 + backup 导出/原子导入 + 孤儿清理，检索带 offset/source）/ `backup-parse.ts`（客户端只做 JSON/形状守卫，不引 zod；写库走 server，ADR-134）/ `presentation.ts`（统计卡、分布条、近 7 日活动纯函数）/ `locales.ts`（视图级三语词典）/ `WarehouseView.vue`（每页 10 条 + 加载更多 + 请求代号防旧响应覆盖；页头「导出/导入备份」，ADR-125/134；「完整性审计」按需体检 + 孤儿关联显式清理 + JSON 报告导出，ADR-129/135/136/140/142；类型/状态/平台/年份/评分/题材分布可点击 → 电影墙预选筛选，ADR-137/138/139/141/143；平台 chip 独立清除）；检索结果点「打开详情」经 `open-media` 事件切回电影墙并写 hash，记录结果只渲染 http(s) 外链
- `movies/` — 详情抽屉查看态含「删除」（ADR-123）：`DELETE /api/media/{id}?expectedVersion` → 父级移除卡片/修正 total/刷新 stats；409 交给 ConflictRecovery、404 视为已删除；删除后 toast「撤销」用完整快照重建 media/links/marks（ADR-130，懒加载 `delete-undo.ts`）；筛选面板题材/年份/年代选项优先 `/api/media/facets`，为空时用已加载 entries 兜底（ADR-127/128/132/133，懒加载 Dialog 内取数）；排序支持 updated/title/rating/year
- 首屏纪律：视图一律 `defineAsyncComponent`；数据仓库词典**不进主词典**——`WarehouseView` setup 调 `registerMessages(WAREHOUSE_MESSAGES)` 并入扁平表（ADR-120），否则 60+ 三语键会把首屏 gzip 推过 ADR-111 棘轮

### 消息流

```
Content/Popup → chrome.runtime.sendMessage({ type, payload })
  → background.ts handleMessage() switch
  → handlers/（payload 类型化，见 @umm/contracts/messages 的 MessagePayloadMap）
  → mediaDB（经 DataScheduler）
  → sendResponse({ success, data/error })
```

消息类型与契约定义在 **`packages/contracts/src/messages.ts`**（workspace 包 `@umm/contracts`；`MessageType` 联合 + `MessagePayloadMap` + `RuntimeMessageEnvelope` + `ResponseMessageMap`/`SuccessDataMap`，经 app 的 `types/index.ts` barrel 再导出）——新增消息类型必须四处同步：MessageType + MessagePayloadMap + background.ts switch + ResponseMessageMap/SuccessDataMap。后台 → 内容脚本广播走 `apps/extension/src/libraries/utils/event-bus.ts`（EVENT_BUS）。

### 数据系统

- `engine/database/models.ts` — IndexedDB 单例（store 名 `{platform}_records`，键 `{type}::{providerId}`）
- 记录身份（ADR-028 / P4-2a）：快照可含 `id?`（内部稳定标识，UUIDv4）；缺席＝遗留行，写侧补戳（`withRecordId`，已有合法值绝不改写、不改 `updatedAt`），读边界白名单经域 `MediaId` 归一校验
- `engine/data-scheduler/` — 优先级队列 + 限流 + 重试，所有 DB 操作经此
- `engine/cache/` — L1 内存 LRU（SW wake 即清空）

## 关键约定

- 路径别名 `@/` → `./src/`；组件库 shadcn/vue 在 `apps/extension/src/libraries/ui/`（**5 个目录** `platform-search-form` / `section-container` / `section-header` / `setting-row` / `stat-card`，均为 `@umm/web-ui` 薄适配或扩展自有复合件；另有 `forward-props.ts` / `icons.ts` 两个工具文件）
- **Composition API + `<script setup>` + TypeScript**；禁止 `as any`/`@ts-ignore`
- 内容脚本禁止直接触 IndexedDB——一律走 `chrome.runtime.sendMessage`
- 运行时边界（`arch:check` 强制）：扩展（浏览器侧）禁引 `@umm/database` / `@umm/server`（G 规则）；server 禁引 `@umm/extension`（D2 白名单外违规）；数据面跨界走消息层（扩展）/ HTTP（server）
- i18n 双系统：`apps/extension/src/libraries/locales/`（vue-i18n，SPA）+ `apps/extension/src/entrypoints/content/i18n/`（自定义 t()，Shadow DOM 内无法用 vue-i18n）
- 共享工具：`apps/extension/src/libraries/utils/`（sleep/dateKey/error-message/throttle 等）；Douban 共享在 `apps/extension/src/scenario/douban/shared/`（retry/usePaginator/douban-extract）
- 版本号在 `apps/extension/package.json` + `apps/extension/wxt.config.ts`（`npm run package:*` 同时更新；仓库根 package.json 不持版本）
- 单元测试：Playwright（`apps/extension/tests/unit/`，**tests/ 源码被 git 跟踪**；仅 playwright-report/test-results 等产物被 ignore）
- 设置存储：`apps/extension/src/engine/settings/items.ts` 类型化 item 层（物理键=STORAGE_KEYS，fallback 单源，ADR-017）；新增设置字段在此定义 item 并补 AppSettings 类型
- **Composable 提取纪律（ADR-039 + ADR-049）**：**共享层**（`packages/web-ui/src/composables`、`feature/composables`、`scenario` 下各级 `shared/composables`）必须 ≥2 个**非测试**导入方，由 `arch:check` 的 H 段强制（测试直连不算消费方）；**应用/页面本地**（`apps/web/src/movies/`、`scenario` 页面自己的 `composables/`）允许单消费者——它们是 600 行尺寸上限的泄压阀 + 内聚拆分，但必须 `use-*.ts` 且与消费者同目录。无消费方的 `useMediaQuery`/`useBreakpoint` 不建（布局 CSS-first，13 档断点唯一事实源）。跨标签页 storage 镜像走 `useStorageMirror`（`feature/composables/`），web 未保存拦截走 `useUnsavedGuard`（`apps/web/src/movies/`）；web-ui 原语测量走 `useMeasuredElement`（`packages/web-ui/src/composables/`，只抽象触发时机与清理，几何计算留在原语——ADR-042）；Options 页「输入→识别→防抖查库」状态机走 `useRecordLookup`（`entrypoints/options/`，防抖实现 `use-debounced-query` 与之同目录，ADR-043/049）。
- **Web 首屏性能约束（ADR-038）**：详情/对话框按需 `defineAsyncComponent`（不要静态 import 进 App/MoviesView）；首屏前 4 张海报 `eager + fetchpriority=high + decoding=async`，其余 `lazy + decoding=async`；首屏外卡片用成对 `content-visibility:auto` + `contain-intrinsic-size:auto 21rem`；`web-bundle-budget` 预算 120/400/25 KiB 不因优化放宽。
- **web i18n 运行时（ADR-041 + ADR-120）**：`apps/web/src/i18n.ts` 是自研轻量 shim（查表 / `{name}` 插值 / 英语 2 形态复数 / 响应式 locale），主词典在 `src/locales/`（只放壳层共享键）；**按需视图自带 `locales.ts` 并经 `registerMessages` 注册**（键前缀 = 视图名，三语键集/ASCII/无管道守卫 + 不撞主词典）。**不要在 apps/web 里 import `vue-i18n`**（换掉它是首屏 −17.4 KiB gzip 的来源）；若需要 linked message / 自定义复数 / 数字日期格式，先修订 ADR-041。

## 添加新站点

1. `content.ts` matches + `content/router.ts` 路由
2. `content/handlers/` 建 handler（参照 `imdb.ts` / `create-detail-handler.ts`）
3. `platform/platform.ts` KNOWN（自动传导至 Provider 类型）+ `Identity.fromUrl()` 解析
4. `engine/database/models.ts` STORE_NAMES + `wxt.config.ts` host_permissions
5. 消息类型：`types/messages.ts` MessageType + MessagePayloadMap + ResponseMessageMap/SuccessDataMap + background.ts switch
6. 两个 i18n 系统补键
7. （Douban 页面）`scenario/douban/pages/{type}/` 四件套 + url-detector + css-composer preset

## 项目结构（简化）

> Monorepo（2026-10-09 W1/W2/W3）：根为 workspace 壳（`workspaces` + `packageManager` + `overrides` + 共享 `tsconfig.base.json`，无自身依赖与版本）；扩展主体已迁入 `apps/extension/`（包名 `@umm/extension`，版本单一源）；领域/契约在 `packages/{domain,contracts}`；数据层 `packages/database`、本地后端 `apps/server`、管理界面 `apps/web`、MCP `apps/mcp` 于 Phase 5–8 落地，平台适配器 `packages/platform-adapters` 于 P7 落地。**type-check 链覆盖五个 workspace**（extension/web/server/mcp/platform-adapters 各有自己的 tsconfig；「只经传递导入才会被编译」的盲区已堵）。

```
apps/
├── extension/                # @umm/extension：扩展主体（W3 迁入）
│   ├── src/
│   │   ├── entrypoints/      # app 装配层：WXT 入口（见上表）
│   │   ├── feature/          # feature 层：组件（ConfirmDialog 等）+ composables/ + optimistic-lock
│   │   ├── store/            # UI 状态（pinia stores）
│   │   ├── scenario/         # 内容注入编排：douban/（32 页 overlay）+ sehuatang/
│   │   ├── provider/         # 外部平台适配：webdav / neodb / adult-av / sehuatang-cache / local-server（P5-3 推送传输层）
│   │   ├── engine/           # 通用引擎：database / cache / data-scheduler / migration / settings
│   │   ├── libraries/        # 业务无关基元：utils / ui / styles / locales / plugins / identity / toast / config
│   │   └── types/            # 消息类型 + 数据接口（唯一权威）
│   ├── tests/ · scripts/     # 单元/扩展级 e2e/fixtures · 16 门禁 + 打包探针
│   ├── wxt.config.ts · tsconfig.json · playwright*.config.ts
│   └── package.json          # 版本单一源（`package:*` 与 wxt.config VERSION 同步）
├── server/                   # @umm/server：本地 Node 后端（P5-2 → ADR-118：Fastify 5 + zod + @umm/database；tsx 直跑 TS）
│   ├── src/                  # config / app / plugins / flow / routes / warehouse / main（默认回环 127.0.0.1:8787）
│   └── package.json          # start/dev（根 `npm run server(:dev)` 代理）
├── web/                      # @umm/web：本地管理界面 Vite SPA（Phase 6 + ADR-032：**电影模块 = 默认视图**（海报墙/详情/编辑/标注管理，双主题等权）；记录镜像第二 tab；数据仓库第三 tab（ADR-118/119）；三语界面（视图级词典按需注册，ADR-120）；线形只依赖 contracts）
│   ├── src/                  # main / App.vue / api.ts / i18n.ts / locales/；movies/ · records/ · warehouse/
│   └── package.json          # dev/build/preview/test:e2e（根 `npm run web(:build|:preview|:e2e)` 代理）
└── mcp/                      # @umm/mcp：MCP stdio 服务（Phase 8 只读工具面；工具经 HTTP 打 apps/server，不触数据库）
    ├── src/                  # server.ts（createUmmMcpServer：list_stores/search_records/get_record + list_media/get_media/list_marks + get_media_facets + warehouse overview/search/audit/events/backup；audit 支持 deep，list_media 支持 platform/year/decade 过滤，ADR-131/145/146/147/148）+ main.ts（stdio 入口，stdout 归协议、日志走 stderr）
    └── package.json          # start（根 `npm run mcp` 代理）

packages/
├── domain/                   # @umm/domain：DDD 领域层（record/identity/platform/marks，纯 TS）
├── contracts/                # @umm/contracts：消息协议 + 设置镜像 + 共享数据形状 + 集成线形（W4）
├── database/                 # @umm/database：SQLite（better-sqlite3 13.x，**server 专属**；显式 SQL + user_version 迁移；IRecordRepository 实现）（P5-1）
└── platform-adapters/        # @umm/platform-adapters：平台适配器（P7 十三批迁入收口：imdb/bangumi/douban/sehuatang/adult-av/mukaku + common 共 22 文件纯件；app 侧各路径保留冻结薄再导出；DOM→纯数据、不触状态；仅依赖 domain/contracts）
```

> 层次依赖方向（守卫 `arch:check` 强制，秩 0→6）：app → feature → store → scenario → provider → engine → libraries；
> `domain` 仅可依赖 `libraries`，`types` 为跨层共享。

> 架构决策（`docs/adr/`）、审计（`docs/audit/`）与架构治理文档（`docs/architecture/`：implementation-plan / version-policy / dependency-rules / data-model / phase3-decision-brief / **marks-design-brief（Marks 落地方案+四问，待裁）** / **mirror-trigger-brief（自动触发+静态权限两案，待裁）** / **provenance-wave-brief（sources 接线方案，Accepted）** / **risks-and-deferred（欠挂与风险台账）**）在**仓库根**的 `docs/` 下，
> 不在 `apps/extension/src/` 内。**本地全栈上手：`docs/local-stack-guide.md`**（启动/接线/排障，命令均实测）。
