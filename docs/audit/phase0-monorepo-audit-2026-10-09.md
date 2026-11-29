# Phase 0 只读审计 — Monorepo + 本地全栈迁移前置调查

> 关联计划书：`docs/architecture/implementation-plan.md`（状态 Proposed，2026-10-09 落盘）
> 审计范围：既有架构 / 依赖 / 行为清单 · 迁移风险 · 旧→新路径映射 · 工作区结构建议 · 版本兼容基线 · 后端与 SQLite 建议 · 分阶段迁移计划 · 未决问题
> 日期与基线：2026-10-09 · 分支 `dev-2026-10-09` · HEAD `29bfc306b1920dda9574033158ebae18f80a590c` · 工作树干净
> 方法：**只读**（未修改任何应用代码 / 依赖 / 锁文件 / 目录结构）。一手实测（静态门禁 / 构建 / 单测 / npm ls）＋ 既有审计材料复用（索引见附录 A）＋ 3 个只读子代理提取。
> 标记约定：**Fact** = 本会话实测或一手文件证据 · **Assumption** = 待验证推断 · **Decision** = 本报告建议（待用户裁决）

---

## 0. 结论摘要

1. **迁移地基良好（Fact）**：七层依赖方向已被 `arch:check` 机器强制（495 个源文件、1616 条层间依赖边、零违规；4 条不阻断警告）；行为有契约冻结（33 项 `MessageType` + 三张映射表、IDB v15 schema 快照、`BACKUP_STORES` 10 表清单 golden test）；16 项本地门禁 + CI 四段（Type Check → Static Gates → Unit Tests → Build）构成迁移安全网。本会话实测：`type-check` exit 0、`build` exit 0、`test:unit` **2873 passed / 45.3s**、`arch/size/orphan` 三门禁 PASS。
2. **但这不是一次等价重构（Fact）**：计划书包含 Web 管理界面、Node 后端、SQLite、MCP、Marks/内部稳定 ID/metadata provenance 等**新系统能力**——超出"目录重排"，属产品级扩展（计划书自身 §14 的 Phase 0–9 亦印证）。现有仓库 src 545 文件 / 72,780 LOC，tests 75,049 LOC。
3. **路径映射自然但不等于无痛（Assumption，待 Phase 1 逐波验证）**：`src/domain`（9 文件，纯度由 arch:check 机器保证）→ `packages/domain` 是零争议第一步；`src/types/messages.ts` → `packages/contracts` 需先解除 1 处对 provider 层的类型依赖；其余七层大部分应**留在扩展**（`apps/extension`），而非按计划书目录图整树搬迁。
4. **最大风险在语义而非目录（Decision 输入）**：计划 §7 的「内部稳定 ID + 外部平台标识引用」与现状键语义（`{type}::{providerId}`）、「Marks」与现状 status/rating、「metadata provenance」与现状（无 provenance，仅 `linkedIds`）差异显著——**领域模型重设计**必须先于数据库落地。
5. **数据权威源未决（Unresolved，最高优先级）**：现状 IndexedDB（`umm-media-db` v15，12 store）是用户数据唯一副本（+WebDAV 备份）；引入 SQLite 后谁是权威、扩展与 Web/Server 如何同步，计划书未定，本报告 §8.3 列为待裁决第 1 项。
6. **RC 工具链是持续硬约束（Fact）**：Vue `3.6.0-rc.9`（12 项 overrides pin）、TS 6（TS 7 被 vue-tsc 阻塞，AGENTS.md 明载）——新栈选型（Nuxt 等）必须按 RC 现实评估，证据矩阵见 §7。
7. **建议推进方式（Decision，待批）**：Phase 1 取"最小骨架"（npm workspaces + `packages/domain` + `apps/extension` 搬迁），Web / Server / Database / MCP 的建包裁决推到 Phase 3；本轮不动任何代码，实施需用户批准后另行开波。

---

## 1. 既有架构清单（§16-1 / §3.1-A）

### 1.1 仓库与工程体系

| 项 | 现状 | 证据 |
|---|---|---|
| 形态 | 单包（无 workspaces、无 monorepo），扩展独占仓库 | `package.json`（无 `workspaces`）、`package-lock.json` lockfileVersion 3 |
| 包管理 | npm（本机 11.17.0）；`engines`: node `>=24 <25`、npm `>=11`；`.nvmrc` / `.node-version` = 24 | package.json、.nvmrc、.node-version |
| 版本 | 5.18.1（2026-10-06 发布）；`wxt.config.ts` 内 `VERSION` 常量与其双源同步 | CHANGELOG、wxt.config.ts:9 |
| 构建 | WXT 0.21.4（产物 `dist/chrome-mv3` + `firefox-mv2`）；后置 `scripts/fix-paths.js`（不可跳过） | package.json scripts、ci.yml |
| 实测产物 | 构建 exit 0；`dist/chrome-mv3` 总 2.44 MB；最大单文件 `content-scripts/douban-main.js` 962.31 kB | 本会话构建日志（manifest mtime 2026-10-09 11:54:51 +0800） |
| CI | `.github/workflows/ci.yml`：push/PR→main；jobs = Type Check → Static Gates（15 步）→ Unit Tests → Build（chrome/firefox 矩阵）；`npm ci` + `.nvmrc` 单一事实源 | ci.yml |
| 门禁链 | 本地 16 项（AGENTS.md「质量门禁」）：type-check → arch → ds → scope → naming → size → doc → orphan → any → isolation → console → cjk → i18n → lint → format:check → build | AGENTS.md、ci.yml |

### 1.2 运行时域与入口（Fact）

五个运行时域（来源：`docs/audit/umpp-revisit-audit-2026-09-26.md` §…、本会话结构扫描）：

| 域 | 入口（`src/entrypoints/`） | 说明 |
|---|---|---|
| Service Worker | `background.ts` + `background/`（14 文件） | 消息路由 + IndexedDB 单例 + DataScheduler；所有 DB 访问必经此处 |
| legacy 内容脚本 | `content.ts` + `content/`（80 文件） | 非 Douban / 非 Sehuatang 站点（IMDb/NeoDB/Mukaku/PT/JavDB/TMDB/Bilibili…），`content/router.ts` 路由 + `RouteDisposer` 生命周期契约 |
| Douban 注入 | `douban-early.content/`（2）+ `douban-main.content/`（1） | document_start 建 Shadow DOM 壳 + document_idle 挂 Vue 树；`src/scenario/douban/` 231 文件、**32 个页面目录** |
| Sehuatang 注入 | `sehuatang-early.content/` + `sehuatang-main.content/` | `src/scenario/sehuatang/` 21 文件；风控页检测优先于 URL 判型 |
| SPA | `popup/`（5）、`options/`（18） | Vue 3 + Vapor（`createApp` + `vaporInteropPlugin`，ADR-026 D2 落地修正） |
| 单站内容脚本 | `bilibili.content/`、`bilibili-homepage.content/`、`youtube-homepage.content/` | 各自独立 |

合计 **11 个 WXT 入口**（`src/entrypoints/` 顶层 13 条目 = 11 入口 + `background/`、`content/` 两个实现目录）。

### 1.3 七层架构与规模（Fact，`git ls-files` 计数）

| 层 | 文件数 | 内容 |
|---|---|---|
| `scenario` | 252（douban 231 / sehuatang 21） | 注入编排 + 32 页 `App.vue+config.ts+data.ts+types.ts` 四件套 |
| `entrypoints` | 127 | 见 §1.2 |
| `libraries` | 100 | `ui/` 64（shadcn 风格包装）、`utils/` 22、`locales/` 4 等；业务无关基元 |
| `engine` | 26 | `database/` 13、`data-scheduler/` 6、`cache/` 4、`settings/` 2、`migration/` 1 |
| `provider` | 15 | webdav 4 / neodb 3 / sehuatang-cache 4 / adult-av 4 |
| `feature` | 10 | 共享组件（ConfirmDialog 等）+ composables + optimistic-lock |
| `domain` | 9 | `record/`（store-record / record-service / rating / status / statistics / i-record-repository）、`identity/`、`platform/`；纯度由 arch:check 强制 |
| `store` | 3 | pinia（app / confirm / theme） |
| `types` | 2 | `index.ts`（跨层数据形状+再导出桶）、`messages.ts`（33 项消息协议） |
| 合计 | **545 文件 / 72,780 LOC**（含 `vite-env.d.ts`） | `.vue` 109 个、`.ts` 387 个 |

依赖方向（arch:check 强制，秩 0→6）：`app(entrypoints) → feature → store → scenario → provider → engine → libraries`；`domain` 仅依赖 `libraries`；`types` 跨层共享。

### 1.4 数据与持久化（Fact）

- IndexedDB `umm-media-db` **v15**：12 个 fresh store = `{platform}_records` × 7（douban/imdb/neodb/tmdb/bilibili/youtube/bangumi）+ 成人三表（`jav_ids`/`usav_ids`/`sehuatang_ids`）+ `ttl_cache` + `pt_id_cache`；键格式 `{type}::{providerId}`；成人三表带 `avId` 索引（v15 新增，X1 性能波）。（`src/engine/database/schema.ts:10-65`）
- 独立缓存库 `umm-sehuatang-cache`（可重建，**不进备份**）。
- 写路径：内容脚本 → `chrome.runtime.sendMessage` → `background` switch → handlers → `mediaDB`（经 `DataScheduler`：限流 10/s、retry 3、timeout、优先级队列）；乐观并发锁（`optimisticPut` + `recordVersion`）。
- 备份：WebDAV（ADR-027：只读预检 + 指纹 + 原子上传 + 回读 verified + 单飞锁）+ ZIP 导出/导入（`fflate`）+ 备份代际（gen-1 ≤5.18.0 / gen-2 当前）；`BACKUP_STORES` = 7 记录表 + 3 成人表。
- 领域模型：`StoreRecord`（不可变聚合根：url/status/rating/comment/linkedIds/recordVersion，`toSnapshot()/fromSnapshot()`）；`Identity`（`Platform × MediaType × providerId` → 规范 URL，`storeKey` = `{type}::{providerId}`）；`IRecordRepository`（**仅 findByKey/save 两方法**，已是现成端口 seam）。

### 1.5 平台适配器位置（Fact，迁移视角）

现无独立"平台适配器"包；适配逻辑分布三处：
1. `src/provider/`（webdav / neodb / sehuatang-cache / adult-av）— 网络客户端与缓存访问，经消息层被 background 调用；
2. `src/scenario/douban/pages/*/data.ts` + `*-extract.ts`（33/38 个提取模块**零单测引用**，约 5,930 行，见回访审计 §5）；
3. `src/entrypoints/content/handlers/`（imdb/tmdb/neodb/bangumi/mukaku/pt/javdb 等 DOM handler）。

### 1.6 i18n / 测试（Fact）

- i18n 双系统：SPA `vue-i18n`（`src/libraries/locales/`，3 locale）+ 内容脚本自研 `t()`（`src/entrypoints/content/i18n/`，4 locale，zh-HK 恢复缺口已修）；`i18n:check` 守卫。
- 测试：`tests/unit` 274 份 spec（本会话实测 **2873 passed**）、`tests/e2e` 58 份 spec（**本会话未复跑**；最近完整记录 235 例全绿，2026-10-01，回访审计 §33）、fixtures 42 文件。隔离机制：`global-sandbox` + `isolation:check`（AST 扫描，泄漏基线已清零）+ `worker-dom-baseline.mjs`（第五通道：import 期全局快照）。

---

## 2. 依赖清单（§16-2 / §3.1-B）

### 2.1 工具链现状

- 安装状态：`npm ls --depth=0` 与声明完全一致（无 missing / extraneous）。
- 锁文件：`package-lock.json` lockfileVersion 3（单锁文件，符合计划 §6.3）；**无 `packageManager` 字段**（Decision：workspace 化时补 `"packageManager": "npm@11.17.0"`）。
- 覆盖：`overrides` 12 项，全部为 Vue 家族 `3.6.0-rc.9` pin（ADR-026 D3，勿动）。

### 2.2 直接依赖分类（Fact）

| 依赖 | 声明 → 安装 | 角色 / 必要性 | 备注 |
|---|---|---|---|
| `vue` / `@vue/compiler-sfc` | `3.6.0-rc.9`（pin + overrides） | 框架核心（Vapor） | **RC**；升级受 vue-tsc 与 4 包 peer 范围制约（ADR-026 D3） |
| `vue-i18n` | ^11.4.12 → 11.4.12 | SPA i18n | |
| `vue-router` | ^5.2.0 → 5.3.1 | SPA 路由 | |
| `pinia` | ^4.0.3 → 4.0.3 | SPA store | |
| `reka-ui` | ^2.10.5 → 2.10.5 | 无头组件基座（shadcn 风格） | 13 处 vapor 转发助手已替换（ADR-026 D2 修正） |
| `@vueuse/core` | ^14.4.0 → 14.4.0 | 组合式工具 | 12+ 文件使用 |
| `class-variance-authority` / `clsx` / `tailwind-merge` | ^0.7.1 / ^2.1.1 / ^3.7.0 | shadcn 类名基建 | |
| `tailwindcss` + `@tailwindcss/vite` | ^4.3.3（dev） | 样式引擎 v4 | |
| `dompurify` | ^3.4.16 → 3.4.16 | HTML 清洗（安全面） | |
| `fflate` | ^0.8.3 → 0.8.3 | **运行时** ZIP（备份/恢复） | `src/libraries/utils/zip-utils.ts` |
| `wxt` / `@wxt-dev/module-vue` | ^0.21.4 / ^1.0.3 | 扩展构建框架 | |
| `vite` / `@vitejs/plugin-vue` | ^8.3.1 / ^6.0.9 | 构建 | plugin-vue 6.0.9 peer 排除预发布 → overrides 源头 |
| `typescript` / `vue-tsc` | ^6.0.3 / ^3.3.10 → 3.3.11 | 类型系统 | TS 7 阻塞（vue-tsc 兼容未就绪） |
| `@playwright/test` / `playwright` | ^1.62.1 → 1.63.0 | 单元 + e2e 测试 | 单测跑 chromium 真实浏览器 |
| `jsdom` / `fake-indexeddb` | ^30 / ^6.2.5 | 单测环境 | |
| `oxlint` / `oxfmt` | ^1.85 / ^0.70 | lint / format 门禁 | |
| `archiver` | ^8.0.0（dev） | `scripts/package.js` 发布 ZIP | 与 adm-zip、fflate **分工明确非重复** |
| `adm-zip` | ^0.6.1（dev） | `data-export/import`、`unpack` 脚本 | 0.6.0 high 漏洞已在 0.6.1 修复（F3 记录） |
| `sharp` / `rimraf` / `tsx` | dev | 图标重绘 / 清理 / 脚本执行 | |
| `@types/chrome` / `@types/node` / `@types/jsdom` / `@types/archiver` | dev | 类型 | `@types/node` 锁 ^24 |

### 2.3 依赖风险与处置线索（Fact/Assumption）

- **RC 栈风险（高）**：`vue` 3.6.0-rc.9 为预发布（上游 `latest` 仍 3.5.x 轨道，F2/F3 记录）；任何既有升级/新引入（如 Nuxt）必须过 peer 分析。
- `lucide-vue-next` **已不在依赖树**；图标改为 `src/libraries/ui/icons.ts` 内联 SVG（Fact：全仓 grep 仅此文件命中 lucide 字样）。
- 未发现声明未用依赖（npm ls 全绿）；`vite-plus` 曾调研但不采纳、全仓 0 引用（ADR-026 D8）。
- 依赖治理动作（Decision 待批）：补 `packageManager` 字段；workspace 化后计划 §6.3「直接依赖声明在导入它的 workspace」需逐包重排（Phase 2）。

---

## 3. 行为清单 — 迁移必须保持的行为（§16-3 / §3.1-C）

| # | 行为 | 实现位置（代表） | 守护证据 |
|---|---|---|---|
| B1 | 扩展启动 + 消息路由（33 类消息） | `entrypoints/background.ts` + `background/handlers/`（14 文件） | `contract-freeze.spec.ts`（33 MessageType + 3 映射表双向对齐） |
| B2 | 平台/页型检测路由 | `content/router.ts`（RouteDisposer 契约）、`scenario/douban/url-detector`（33 PageType）、`scenario/sehuatang/url.ts` + 风控双标记检测 | 路由 teardown spec；页型 e2e 覆盖棘轮 33/33 |
| B3 | Douban 32 页提取与 overlay | `scenario/douban/pages/*/{App.vue,config.ts,data.ts,types.ts}` | `detectPageType` 覆盖棘轮 + e2e 夹具 |
| B4 | legacy 站点 handler（IMDb/NeoDB/TMDB/Bangumi/PT/Mukaku/JavDB…） | `entrypoints/content/handlers/` + `enhancers/pt` | 各站单测 + PT dimmer e2e |
| B5 | 记录 CRUD + 调度 | `engine/database/*`（13）+ `engine/data-scheduler/*`（6） | IDB v15 schema 快照冻结 + 单测 |
| B6 | 标记语义（status/rating/comment + 乐观锁） | `domain/record/*`、`optimistic-lock` | 状态契约冻结（none=红 / wish=紫罗兰）；`watched-status.spec` |
| B7 | PT 淡化（双键 `data-avid`/`data-tid`） | `content/enhancers/pt` + row-id-memo | `pt-dimmer-*` spec + e2e |
| B8 | WebDAV 备份/恢复/同步三操作 | `provider/webdav/*` + `background/handlers/webdav*` | ADR-027 全管线单测（预检指纹 / verified / 代际自愈）+ `x112` e2e |
| B9 | NeoDB push；成人三表 | `provider/neodb`、`provider/adult-av`、`background/handlers/adult-av` | 相关 spec 群 |
| B10 | i18n 双系统（SPA 3 locale / 内容 4 locale） | `libraries/locales`、`content/i18n` | `i18n:check` 100% 键完整 |
| B11 | 构建/打包/发布链 | wxt + `scripts/fix-paths.js` + `package.js` + CI | 本会话 build exit 0；CI 四段 |
| B12 | 测试基建（16 门禁 + 2873 单测 + e2e） | `scripts/check-*.cjs`、`tests/` | 门禁自检 + 棘轮基线 |

> 迁移原则（Decision）：以上行为在搬迁波次中必须**行为等价**；本仓库既有信条「分波自测不算验证，只认仓库级合并复跑」继续适用（回访审计 §7-2）。

---

## 4. 迁移风险报告（§16-5 / §3.1-D）

### 4.1 存量结构风险

- **多责任文件历史**：曾 8 项超 600 行、现最大 595 行（`size:check` 棘轮守护，基线 0）——但棘轮是**存量计数**，搬迁中新增拆分须防反弹（回访审计 §2 有「清零后反弹」前科）。
- **门禁 fail-open 存量**（回访 §8 行 107）：`any:check` 不扫模板、`orphan:check` 把再导出桶计覆盖、`arch:check` 残留 `features/→feature/` 死规则等——迁移会触碰这些脚本的路径字面量，**修路径时必须同时复核判据**。
- **提取层测试缺口**：33/38 个 `*-data/-extract` 模块零单测（约 5,930 行）；`engine/database` 6 个拆分模块零测试引用（回访 §5）。若这些模块将迁往 `packages/platform-adapters`，先补测试再搬（Decision）。

### 4.2 浏览器/服务端边界（迁移直接相关）

- 内容脚本**禁止直接触 DB**，一律走消息——已是铁律，但 arch:check 仍报 4 条「内容脚本直连 `chrome.storage`」警告（`content/bootstrap/logging.ts`、`content/i18n/index.ts`、`douban/overlay/mount-app.ts`、`douban/overlay/theme-sync.ts`）——workspace 化后需要新守卫覆盖「扩展包 ↔ 服务端包」不得互引（计划 §5.2 禁令 6/7）。
- 现状无任何服务端代码；「浏览器专属 API 散布」风险将在第一个服务端包出现时集中暴露（Assumption：目前 `domain` 与 `libraries` 的纯度约束是唯一防线）。

### 4.3 共享状态与单例（测试基建敏感）

- 模块级单例与 import 期快照是本仓库**已发生过多次事故**的类别：`@vue/runtime-dom` 绑定首个 `document`（第五通道）、`@wxt-dev/storage` 捕获全局导致 Playwright 跨文件串写（ADR-017 D5'）、`testAreaOverride` 模块级绑定等。包拆分将改变 spec 的文件分布与加载顺序 → **全仓合并复跑是唯一判据**（回访信条）。
- 运行时单例：`mediaDB`（SW 内）、`settingsItems`、`event-bus`、`PTDimmer`——迁移不改变其宿主（均在扩展侧），但 workspace 化后需防跨包重复实例化（Assumption：需在 Phase 2 加一条「包级单例唯一性」检查）。

### 4.4 标识与模型冲突（计划 §7 的对齐缺口）

| 计划要求 | 现状 | 缺口性质 |
|---|---|---|
| 内部稳定 ID + 外部标识为引用 | 键 `{type}::{providerId}`（外部 ID 即主键）；`linkedIds` 做跨平台链接 | **领域重构**（牵动全部 store 与备份格式） |
| Marks（用户自有标注/分类） | 无此概念；最接近 = status/rating/comment | **新领域设计** |
| metadata provenance（字段级来源） | 无 provenance；提取结果直接落库 | **新领域设计** |
| primary platform（用户选定，≠采集来源） | 无此概念 | **新领域设计** |
| 勿以平台 URL/外部 ID 作唯一身份 | 现状恰以外部队 ID 作键 | 计划明确反对现状做法 |

- 历史债务交叉：`tv::` 半孤儿键（写侧产出、详情页读侧不可见）**刻意未迁移用户数据**（6 项悬置决策之一）——若新 ID 模型落地，这批行是首个迁移案例（Unresolved）。
- 平台清单三重手工维护（`Platform.KNOWN` / `STORE_NAMES` / `RECORD_STORES`，F1 记录）——新架构应单源化（Decision）。

### 4.5 用户数据所有权（Unresolved，最高优先）

- IndexedDB 是**唯一副本**；曾有「数据清零」事故排查（unlimitedStorage 缺失，5.18.1 已补权限）；WebDAV 备份是唯一外存。
- `neodbToken` 在备份导出键内且导入无门控（悬置决策之一，属安全面）——引入服务端/账户体系前必须先裁决凭据边界。
- 计划 §9.2 要求「不得静默删除或重建数据库」——与现状 v6 时代「oldVersion<6 删光重建」历史语义冲突，需在 SQLite/新 IDB 设计中显式处理（Assumption：属设计阶段工作）。

### 4.6 迁移引入的新风险（Assumption + 既往先例）

- **工具链被环境约束否决的先例**（可直接镜像）：① `@wxt-dev/storage` 因 Playwright worker 串写被自持 item 层替代（ADR-017 D5'）；② `chrome.* → browser.*` 全量替换因同类时序地雷取消（ADR-017 D2'）；③ douban-main 拆 chunk 提案被构建实验证伪（ADR-026 需求 8/11 行）；④ `browser.*` 深路径导入等 9 项「不做清单」（F1）。→ 迁移的每个技术选型都应先做**隔离环境实测**（ADR-026 W0.1 范式），不得纸面推进。
- **WXT 在 monorepo 中的形态**：官方文档提供 `srcDir`/`outDir`/`entrypointsDir` 等路径自定义（wxt.dev project-structure），但**未检索到专门的 workspaces 指南**（检索范围：wxt.dev 指南与 llms 全文，命中项均为目录配置与发布）。**Assumption**：扩展项目根置于 `apps/extension/`（wxt.config.ts 随迁 + npm workspaces 依赖提升）应可用（Vite/Node 标准解析）；**回退方案**：保持扩展在仓库根、仅 `packages/*` 作为子包（npm workspaces 允许根包与子包共存）。验证 = Phase 1 W1.5 隔离 PoC + W3 全量复跑。
- **Playwright 配置与门禁脚本的路径假设**：`playwright.config.ts` / `playwright.e2e.config.ts` / 16 个 `check-*.cjs` / 3 个棘轮基线 JSON 内部含 `src/` `tests/` 路径字面量与扫描口径——搬迁波次必须同步（既有先例：`migrate-layer.cjs` + L1–L6 六道门禁全绿记录，ADR-026 D6）。
- **CI 变更面**：`npm ci` + `.nvmrc` 现状简单；workspace 化后需确认缓存策略（`cache: npm` 对 workspaces 的锁文件路径）与 job 内工作目录（Assumption：标准 npm workspaces 兼容，Phase 1 验证）。

---

## 5. 旧→新路径迁移映射（§16-6 / §3.1-E）

> 目标结构取计划书 §4.1 的名义骨架，但按**真实代码相关性**做取舍：只映射有明确归属者；标「暂缓」者不建包目录。
> 前缀约定：`apps/extension/` = 现仓库主体迁入后的扩展工作区（Phase 1 W3）。

| 现状路径 | 规模 | 目标 | 迁移策略 / 风险 |
|---|---|---|---|
| `src/domain/**` | 9 文件 | `packages/domain/src/**` | **第一步（W2）**。纯 TS、零框架依赖（arch:check 强制）；`IRecordRepository` 即现成端口。风险低。 |
| `src/types/messages.ts` | 1 文件（33 消息） | `packages/contracts/src/**` | **W4**。先解除 1 处依赖：`import type { ShelfItemResponse } from '@/provider/neodb/api'`（messages.ts:32）——把该类型上收 contracts 或下移 domain，否则 contracts 反向依赖 provider。 |
| `src/types/index.ts` | 1 文件 | 拆分：领域数据形状 → `packages/domain` 或 contracts；扩展内部类型 → `apps/extension` | **需逐条分类**（混合桶：StoreRecord 再导出、AppSettings、ExportData、Statistics、SyncPreview…）。Phase 2 工作。 |
| `src/engine/database/**` | 13 文件 | **留在扩展**（`apps/extension/...`） | IndexedDB 为浏览器专属；未来 `packages/database`（SQLite）是**新实现**，不是搬迁目标；共享面 = `IRecordRepository` 端口。 |
| `src/engine/{cache,data-scheduler,migration,settings}/**` | 13 文件 | 留扩展 | SW/浏览器专属（限流、L1 缓存、chrome.storage items）。 |
| `src/provider/**` | 15 文件 | **暂缓**——候选 `packages/platform-adapters` | 逐模块评估：webdav/neodb 的 fetch 逻辑可服务端化（需移植验证），sehuatang-cache 与 IDB 耦合（留扩展），adult-av 经消息层（留扩展）。先解耦后搬迁。 |
| `src/scenario/**` | 252 文件 | 留扩展（`apps/extension`） | DOM 注入编排不可服务端化；其中 `pages/*/data.ts`、`*-extract.ts` 是适配器候选输入，但**需先补测试与纯函数化**（33/38 零单测）。 |
| `src/entrypoints/**` | 127 文件 | `apps/extension/entrypoints/**` | WXT 入口随迁；`wxt.config.ts` 的 `srcDir`/`entrypointsDir`/`alias` 同步。 |
| `src/libraries/**` | 100 文件 | 留扩展 | `ui/` 64 组件不建 `packages/ui`（计划 §4.2：不强行合并运行时不同的 UI；overlay/SPA 与未来 Web 差异大）。`utils` 中真通用的少数（如 dateKey/error-message）待 Phase 2 评估。 |
| `src/feature/**`、`src/store/**` | 13 文件 | 留扩展 | UI 状态与共享组件。 |
| `tests/unit/**`、`tests/e2e/**`、`tests/fixtures/**` | 274 + 58 spec | `apps/extension/tests/**`（扩展相关）；新包测试随包 | 隔离门禁与棘轮基线随迁；spec 相对路径与 helper 导入需改写（迁移脚本）。 |
| `scripts/**` | 9,000 LOC（16 门禁 + 打包 + 探针） | `tooling/scripts/**`（根 `package.json` scripts 代理） | **门禁脚本内的 `src/` 路径字面量必须同步**（约 16 个 `check-*.cjs` + i18n 脚本 + 打包脚本）；棘轮基线 JSON 路径不变。 |
| `docs/**`、`.github/**`、`.um.agents/**`、assets/icons | — | 原位 | CI 只需改工作目录；docs 结构已就绪（ADR/audit 既有惯例）。 |
| `wxt.config.ts`、`tsconfig*.json`、`playwright*.config.ts` | — | 随扩展迁入 `apps/extension/`；根增 `tsconfig.base.json` | Phase 1 核心工程改动面。 |

**不搬迁、不创建**：`apps/web`、`apps/server`、`packages/application`、`packages/database`、`packages/platform-adapters`、`packages/ui`——待 Phase 3 决策（计划 §4.1 原则 + 用户口径「不要过早拆包」）。

---

## 6. 工作区结构建议（§16-7）

**Decision（待批）**——基于真实代码的最小骨架（Phase 1 目标态）：

```
um-multimedia-manager/
├── apps/extension/          # 现仓库主体（entrypoints + scenario + feature + store + libraries + engine + provider + tests + wxt/playwright/tsconfig）
├── packages/domain/         # W2 抽取（9 文件 + 迁移测试）
├── packages/contracts/      # W4 抽取（messages + 分类后的共享形状）
├── tooling/scripts/         # 16 门禁 + 打包 + 探针（路径同步改造）
├── docs/  .github/  .um.agents/   # 原位
├── package.json             # 根：private + workspaces + packageManager 字段 + 聚合脚本
├── package-lock.json        # 唯一锁文件
└── tsconfig.base.json       # 共享编译基线（strict 等现状设定）
```

- 包管理器保持 **npm**（Decision）：lockfile v3 现状、workspaces ≥7 原生支持、CI `npm ci` 不动；仅补 `packageManager` 字段锁定版本。
- 依赖声明原则（计划 §6.3）：直接依赖声明在**导入它的 workspace**（Phase 2 逐包重排 + 禁止 hoisting 依赖）。
- 边界守卫升级（Decision）：把 `arch:check` 从「单包七层」升级为「workspace 感知」（跨包边 + 计划 §5.2 十条禁令中可机器化的部分），新增或扩展守卫需配自检测试（本仓库惯例）。

---

## 7. 版本兼容基线（§16-8 / §6.4）

| 领域 | 现状（Fact，证据） | 约束 / 说明 | 裁决状态 |
|---|---|---|---|
| Runtime | Node 24.19.0（本机）· `.nvmrc`/`.node-version` = 24 · `engines` `>=24 <25` | 单一事实源，CI 用 `node-version-file` | 保持 |
| 包管理器 | npm 11.17.0 · lockfileVersion 3 · 无 workspaces/packageManager 字段 | npm workspaces ≥7 | 保留 npm；补 `packageManager`（Decision） |
| 语言/类型 | TypeScript 6.0.3 · vue-tsc 3.3.11 · `strict` + `noUncheckedIndexedAccess` + `erasableSyntaxOnly` | TS 7 被 vue-tsc 阻塞（AGENTS.md、F3 记录）——**预期性约束，勿升** | 保持 6.x |
| 扩展栈 | WXT 0.21.4 · Vue 3.6.0-rc.9（pin + 12 overrides）· Vite 8.3.1 · Tailwind 4.3.3 · Playwright 1.63.0 · oxlint 1.85 / oxfmt 0.70 | RC 栈为 ADR-026 D3 既有裁决 | 保持 |
| Chrome 基线 | `minimum_chrome_version: 119`（wxt.config.ts:68） | ES2024 可用；`using`/`fromAsync` 等禁（需 134/121） | 保持 |
| Vue 3.6 stable | **未发布**：npm dist-tags `latest=3.5.43`、`rc=3.6.0-rc.10`（2026-09-30；仓库在用 rc.9，2026-09-18） | 扩展留守 rc 线（ADR-026 D3 既有裁决） | 保持 rc.9；升 rc.10 属独立决策 |
| Web 前端 | 无 | **Nuxt 4.6.0**（2026-10-05）· engines `^22.22.3 \|\| ^24.15.0 \|\| >=26.0.0`（Node 24 ≥24.15 可用，本机 24.19.0 ✓）· 依赖 `vue ^3.5.43`（**对 3.6 的官方兼容无声明，UNVERIFIED**） | 证据已备：若选 Nuxt，Web 端锁 Vue 3.5.43（与扩展 RC 线分叉）；Phase 3 裁决 |
| 后端框架 | 无 | 形态未定（见 §8.1） | Phase 3 裁决（隔离 PoC 先行） |
| SQLite | 无 | `better-sqlite3` **13.0.3**（engines `>=22`；v13 起 N-API，预编译二进制随包发布）· `node:sqlite` 在 Node 24 线为 **Stability 1.2（Release Candidate，非 stable）**，全同步 API | 证据已备（§8.2）；Phase 3 裁决 |
| Schema 校验 | 无（现值校验为手写） | `zod` **4.6.5**（v4 稳定；与 MCP v2 的 Standard Schema 兼容） | 候选就绪，随后端一并裁决 |
| MCP | 无 | 官方 TS SDK **v2 稳定线**：拆包 `@modelcontextprotocol/server` + `.../client`（**2.3.1**，2026-10-05，实现 2026-07-28 spec）；旧 `@modelcontextprotocol/sdk` 停留 1.32.1（仅维护修复）；stdio 为官方一等路径（`serveStdio`） | Phase 8 前裁决 |
| 工作区工具 | 未启用 | npm workspaces（不动产物链：WXT 仍拥有构建） | Phase 1 启用（Decision） |

> 证据来源（2026-10-09 核验，双路独立、结论一致）：npm registry（`npm view` 直查）＋ 官方文档/仓库：Nuxt v4.6.0 release（github.com/nuxt/nuxt/releases/tag/v4.6.0）· Node.js sqlite 文档（nodejs.org/api/sqlite.html）· better-sqlite3 v13 releases（github.com/WiseLibs/better-sqlite3/releases）· MCP TypeScript SDK（github.com/modelcontextprotocol/typescript-sdk）· zod.dev · vuejs/core releases。官方无声明处标 UNVERIFIED；不使用推测版本号（计划 §6.4/§6.6 纪律）。

---

## 8. 本地后端与 SQLite 建议（§16-9）

### 8.1 后端形态（Decision 建议，Phase 3 裁决）

| 候选 | 优势 | 代价 | 适用判据 |
|---|---|---|---|
| A. 独立 Node API 服务 + 独立 Web 前端（Vite SPA） | 与扩展解耦、独立生命周期；Node24/TS6 栈与仓库一致；MCP 作为独立进程天然适配；本地单用户无 SSR 需求 | 需自建（路由/校验/错误模型）——量小且可控 | 计划 §8.1：「多客户端需要稳定共享 API 或后端需独立生命周期」——本项目有扩展+Web+MCP 三个消费者（**Assumption**：MCP 进程形态待 §12 设计） |
| B. Nuxt（Nitro server routes 兼做 Web 前端与 API） | 一体化 DX、文件路由、自动 API；已实证 Node 24 可用（Nuxt 4.6.0 engines 覆盖） | 引入第二套构建链与生态；**Nuxt 4.6.0 依赖 Vue `^3.5.43` 稳定线**（对 3.6 兼容 UNVERIFIED）⇒ 选 B 即 Web 端与扩展的 3.6-rc 线分叉；SSR 对本场景无收益 | 若要最小化「前后端两份工程」的维护面 |

**倾向（建议，非结论）**：A。理由：① 与既有栈复用度最高（同一 Vite + TS + Vue 知识面，甚至可复用 `libraries/ui` 的稳定子集）；② 服务与两个客户端解耦、生命周期独立；③ 不把 RC 风险扩散到第二套框架链。

### 8.2 SQLite 策略（证据已备，Phase 3 裁决）

候选对比（2026-10-09，官方源双路核验）：

| 候选 | 版本/状态 | 要点 |
|---|---|---|
| `better-sqlite3` | **13.0.3**（2026-08-05；engines `>=22`） | v13 起改用 N-API，预编译二进制随包发布 ⇒ **无 per-ABI 重编译风险**；成熟度高 |
| `node:sqlite`（Node 24 内置） | **Stability 1.2 = Release Candidate**（非 stable） | 零依赖；全同步 API + 严格类型映射 + 扩展加载 opt-in；免 `--experimental-sqlite` 自 v22.13/v23.4 起 |

- **建议（Decision，待批）**：以 `better-sqlite3` 为主力驱动；`node:sqlite` 待其转 stable 后再评估（届时可作为零依赖替代）。
- 数据访问：**显式 SQL + 版本化迁移**（计划 §9.1/§9.2 倾向，不引 ORM 为默认）；迁移脚本 + 已应用追踪 + 事务 + fresh/upgrade 双向测试（计划 §13.1 数据库测试层）。
- 约束复用：现有 `IRecordRepository`（findByKey/save）是第一个端口；新库实现应满足它（Decision）。

### 8.3 数据归属（Unresolved —— 待裁决第 1 项）

三种形态需用户裁决后才能设计：① 扩展 IDB 权威 + Server 只读镜像/分析（数据经 API 单向汇聚）；② Server SQLite 权威 + 扩展降级为采集器（需解决离线写入）；③ 双副本 + 同步协议（最复杂，现有 WebDAV 同步经验可借鉴但语义不同）。**任一形态都需先定「内部稳定 ID」与迁移策略**（§4.4/§4.5）。

---

## 9. 分阶段迁移计划（§16-10 / §14）

> 原则：每波可独立验证、留恢复点；**只认仓库级合并复跑**（本仓库信条）；每波结束跑「验证命令集」。

### Phase 1 — Monorepo 地基（建议波次）

| 波 | 内容 | 验证命令 |
|---|---|---|
| W1 | 根工作区骨架：`workspaces` + `packageManager` + `tsconfig.base.json`；扩展**原位不动** | `npm install`（锁文件 diff 仅元数据）→ 16 项门禁 → `npm run build` → `npm run test:unit` |
| W1.5 | 隔离 PoC：WXT 子目录 + hoisted deps 可行性（仿 ADR-026 W0.1 范式，不动仓库） | PoC 目录构建 + 挂载验证；失败 → 启用回退方案（根包 + `packages/*`） |
| W2 | `packages/domain` 抽取（git mv 9 文件 + 导入/别名/守卫更新） | 异步命令集（见下） |
| W3 | `apps/extension` 搬迁（migrate 脚本 + wxt/tsconfig/playwright/门禁/CI 路径同步） | **20 步全仓复跑**：16 静态门禁 + build + `test:unit` + `test:e2e` |
| W4 | `packages/contracts` 抽取（messages + 解除 provider 依赖 + `types/index.ts` 分类） | 异步命令集 |

**验证命令集（W2/W4）**：
```
npm run type-check && npm run arch:check && npm run ds:check && npm run scope:check \
&& npm run naming:check && npm run size:check && npm run doc:check && npm run orphan:check \
&& npm run orphan:self-test && npm run any:check && npm run isolation:check && npm run console:check \
&& npm run cjk:check && npm run i18n:check && npm run lint && npm run format:check \
&& npm run build && npm run test:unit
```
（W3 追加 `npm run test:e2e`；e2e 约 6–9 分钟，需先 build。）

### Phase 2 — 边界隔离
package exports + 逐包依赖声明重排 + 跨包禁令守卫（计划 §5.2 可机器化子集）+ 既有 fail-open 清单复核（§4.1）。

### Phase 3 — 决策与 PoC
后端形态（§8.1）、SQLite 驱动（§8.2）、校验库、Web 前端栈、数据归属（§8.3）——全部先隔离 PoC 后裁决，产出新 ADR。

### Phase 4–8 — 领域/应用/数据库/Web/适配器/MCP
依计划 §14 原样推进；每阶段验收命令 = 计划 §13.2 清单（本仓库落地为上述命令集 + 新增包测试）。

### Phase 9 — 稳定化
全量复跑 + 边界与备份行为复核 + 安装/启动/测试/排障文档 + 剩余风险登记。

**Phase 1 风险登记**：WXT 子目录假设（§4.6）；门禁路径字面量同步疏漏（16+ 脚本）；Playwright 隔离面因文件分布变化重测；RC 栈不动原则。

---

## 10. 未决问题清单（§16「unresolved questions」）

1. **数据权威源与三端关系**（§8.3）——最高优先，阻塞数据库设计。
2. **内部稳定 ID / Marks / provenance / primary platform 的领域设计**（§4.4）——阻塞 domain 包最终形态与备份格式。
3. **Web 前端栈**：Nuxt 4.6.0（Vue 3.5.43 稳定线）vs Vite SPA（自选 Vue 版本、与扩展工具链同源）——证据已备（§7/§8.1），待裁决。
4. **SQLite 驱动**：`better-sqlite3` 13.x vs `node:sqlite`（RC）——证据已备（§8.2），待 Phase 3 裁决。
5. **后端框架**：A/B 形态裁决（§8.1）。
6. **MCP 权限与写操作边界**：初版仅读；本地服务鉴权模型（扩展↔服务/Web↔服务）未定。
7. **迁移期发布策略**：ADR-026 D4 双轨（main 冻结 / dev 分支）是否延伸至本次迁移。
8. **6 项既有悬置决策**与迁移的交叉顺序：`event-bus` 死通道、`neodbToken` 备份凭据、`tv::` 用户数据、adult-av 索引（v16）、CSS 分包、overlay 组件库合并——其中 3 项涉及用户数据面，建议在数据归属裁决时一并处理。
9. **AppSettings 边界**：哪些设置归扩展、哪些归 Web/Server（WebDAV 凭据、NeoDB token、语言等）。
10. **`apps/extension` 内部是否继续七层**（建议保留）与 `packages/*` 间的新增规则集（§6）。

---

## 11. 审计证据与方法（§13.3 口径）

- **只读执行清单（本会话实测，2026-10-09）**：
  - `npm run type-check` → exit 0；`npm run build` → exit 0（`dist/chrome-mv3` 总 2.44 MB，manifest mtime 11:54:51 +0800）
  - `npm run test:unit` → **2873 passed（45.3s）**
  - `npm run arch:check` → PASS（495 文件 / 1616 边 / 4 警告）；`npm run size:check` → PASS（基线 0）；`npm run orphan:check` → PASS（216 covered / 37-of-253 uncovered）
  - `npm ls --depth=0` 全绿；`git status` 干净；HEAD `29bfc30`
  - `npm run format:check` → **本机判红（伪红，已定位）**：本机 `core.autocrlf=true` 检出为 CRLF 工作树，而 `.oxfmtrc.json` 要求 `endOfLine: "lf"` ⇒ oxfmt 对全部文本文件判红（含未改动文件）。判据：`git ls-files --eol` = `i/lf w/crlf`；用 `git cat-file blob HEAD:<file>` 取索引内容复检 → "All matched files use the correct format"（exit 0）⇒ **committed 内容合规，CI（ubuntu，LF 检出）不受影响**。本机执行该门禁时应以索引内容复检为准，勿跑 `format` 全量重写工作树。
- **未执行（如实标注）**：`test:e2e` 本会话未复跑（对应用例沿用最近完整记录：235 例全绿，2026-10-01）。版本证据核查已完成并通过双路交叉验证（npm registry 直查 + 官方文档/仓库独立核查，结论一致；§7 已补录）。
- **复用材料**：见附录 A（5 份可引用来源 + 3 个只读子代理提取）。
- **恢复点（R1）**：HEAD `29bfc306b1920dda9574033158ebae18f80a590c`（写盘前记录）。
- **本会话新增文件（均未提交）**：`docs/architecture/implementation-plan.md`（计划书原文逐字节落盘，sha256 校验 `BODY_IDENTICAL: true`）；本报告；`.um.agents/memory/environment.local.md` 更新（旧版备份 `.um.agents/tmp/environment.local.md.bak-2026-10-09`）；`.um.agents/memory/artifact-decisions.local.md` 追加 1 行（`.workbuddy/` 工具目录豁免）。
- **人工确认记录**：面板（2026-10-09）Q1 范围=「完整 Phase 0 只读审计」/ Q2=「原文落盘+来源标注」/ Q3=「Qoder 等价映射+登记记忆」——均「仅本次」；本会话无 commit/push/release 动作（人工确认协议不适用，未执行）。
- **限制**：本审计不构成对计划书可行性的最终背书；各方案的隔离 PoC（Phase 1/3）仍是实施前置。

---

## 附录 A：复用材料索引

| 材料 | 用途 |
|---|---|
| `docs/audit/umpp-revisit-audit-2026-09-26.md`（147,917 B，628 行，更新至 2026-10-01） | 决策级/需求级核验、门禁口径、测试演进、悬置决策 6 项、复核信条 |
| `docs/audit/umpp-edge-perf-deps-2026-09-25.md` | 依赖/边界/性能专项（adm-zip 漏洞、Chrome119 基线、TS7 约束） |
| `docs/audit/research-architecture-perf-typed-2026-08-29.md` | 架构/性能/类型研究报告（七层映射成立度、单 chunk 约束） |
| `docs/audit/refactor-plan-wxt-alignment-2026-08-21.md` | WXT 工具边界；**全仓唯一一次 monorepo 提及**（Non-goal 排除，无评估过程） |
| `.um.agents/memory/umpp-codebase-audit-2026-09-25.local.md` | ADR-026 前置取证（五运行时域、消息链、Vapor 实测） |
| `docs/adr/ADR-026`（250 行）· ADR-017 · ADR-027 · ADR-025 · ADR-015 | 分层重写 / 工具边界 / WebDAV 同步 / 成人三表 / 事件刷新契约 |
| `AGENTS.md` · `CHANGELOG.md` · `.github/workflows/ci.yml` · `wxt.config.ts` · `package.json` | 现状一手事实源 |
