# Dependency Rules — workspace 依赖方向与隔离

> 状态：Active（随 Phase 推进增量更新）
> 落盘：2026-10-09（Monorepo Phase 1 收口时）
> 上位文档：`docs/architecture/implementation-plan.md` §5；审计：`docs/audit/phase0-monorepo-audit-2026-10-09.md` §4.2/§5

## 1. 当前 workspace 拓扑（Fact）

```
apps/extension (@umm/extension) ──► packages/contracts (@umm/contracts) ──► packages/domain (@umm/domain)
        │                                     │                                     ▲
        └──────────────► packages/domain ─────┘                                     │
                                                                                    │
apps/server (@umm/server, P5-2) ──► packages/database (@umm/database, P5-1) ────────┤
        │                              │                                            │
        │                              └──► packages/application (@umm/application) ─┘（ADR-031 D6，2026-10-16）
        └──► packages/contracts / packages/domain ──────────────────────────────────┘

apps/web (@umm/web, P6 起) ──► packages/contracts（仅线形；浏览器侧，不碰 server/database/extension）

apps/mcp (@umm/mcp, P8 起) ──► packages/contracts（仅线形；Node 侧，工具经 HTTP 打 apps/server，不碰 database/extension）
                                            （跨包均经声明的 exports：`./*` → 包内源码）
```

`packages/platform-adapters`（P7 起）──► packages/domain / packages/contracts（仅此二者；DOM→纯数据，不触数据库与应用状态）。

- `apps/extension`：扩展全部实现（含 app 侧类型 barrel `src/types/index.ts`，re-export contracts）。
- `packages/contracts`：消息协议（`messages.ts`）+ 设置镜像 + 共享数据形状 + 集成线形 + HTTP 线形（`api.ts`：请求 schema + 响应形状）；**允许**引用 domain。
- `packages/domain`：纯领域模型（record/identity/platform/marks）；**零跨包引用**（构造上不可能漂移）。
- `packages/database`（P5-1）：SQLite 持久化（better-sqlite3；显式 SQL + `user_version` 迁移 + `IRecordRepository` 实现）；**server 专属**，允许引用 domain。
- `packages/application`（ADR-031 D6，2026-10-16）：应用操作层（media upsert / link 维护 / 冲突合并编排）；编排 domain 纯函数 + database 持久化原语。D2 白名单**仅 {domain, database}**：不触 contracts（zod 线形校验在 HTTP 边界完成）、不引任何 app；时间戳由调用方显式提供（编排层不取系统时钟）。
- `apps/server`（P5-2）：本地 Node 后端（node:http + zod + `@umm/database`；tsx 直跑 TS）。运行时隔离双向成立：**扩展（浏览器）禁引** `@umm/database`/`@umm/server`（G 规则）；**server 禁引** `@umm/extension`（D2 白名单外一律违规）。npm 依赖：database→`better-sqlite3`（+`@types/better-sqlite3`），server→`zod`（+dev `tsx`）。
- `apps/web`（P6 起）：本地管理界面（Vite SPA + Vue）。D2 白名单**仅 contracts**：引 `@umm/server`/`@umm/database`/`@umm/extension` 或 `@/` 别名一律违规（取数走 HTTP `/api`，dev·preview 经 vite proxy）。
- `apps/mcp`（P8 起）：MCP stdio 服务（只读工具面）。D2 白名单**仅 contracts**：工具经 HTTP 打 `apps/server`（「构建在应用操作之上」，不触数据库实现）；扩展侧禁引（G 规则）。
- `tsconfig.base.json`：共享编译基线（非包）；根 `overrides` 仅根生效（npm 语义，见 version-policy §4）。

## 2. 机器强制（现状；全部列于 CI Static Gates）

| 机制                | 内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arch:check` A      | src 侧层映射完备（485 文件全可映射）                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `arch:check` B/C/D  | 七层方向单向向下；libraries 纯度；domain 纯度（夹具树）                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `arch:check` **D2** | **实包边界**：包内必须相对导入；跨包限白名单（contracts→domain；database→domain；**application→{domain,database}**；**platform-adapters→{domain,contracts}**；server→{domain,contracts,database,application}；**web→{contracts,web-ui}**；**web-ui→无**（共享 UI 层）；**mcp→{contracts}**；domain→无）；禁 `@/` 别名；禁越出包根的相对导入；**白名单外的任何 `@umm/*` 引用 = 违规**（含 server 侧反向依赖 `@umm/extension`、web/mcp 侧引 server/database、application 侧引 contracts/apps） |
| `arch:check` **G**  | **运行时隔离（浏览器侧）**：`apps/extension/src` 不得引用 `@umm/database` / `@umm/server` / `@umm/mcp`（仅能在 Node 运行时存活的包）；数据面跨界一律走消息层（扩展）/ HTTP（server、mcp）                                                                                                                                                                                                                                                                                                    |
| 守卫自证            | `tests/unit/architecture-guard.spec.ts`（包边界合法/违规/方向违规 + server→@umm/extension 反向 + G 双形态夹具 + 既有 B–F 用例，全部经畸形导入形态夹具）                                                                                                                                                                                                                                                                                                                                      |
| 依赖声明            | 每个 workspace 在其 `package.json` 声明导入的 workspace（extension→{domain,contracts}、contracts→{domain}、database→{domain}、**application→{domain,database}**、platform-adapters→{domain}、server→{contracts,database,domain,application}、web→{contracts,web-ui}、**web-ui→无**、mcp→{contracts}）                                                                                                                                                                                        |
| 广度扫描            | any / orphan / naming / size / doc 门禁均覆盖 `packages/*`（含 platform-adapters）、`apps/server/src`、`apps/web/src(+tests)` 与 `apps/mcp/src`（多根解析：app 相对 + 仓库根 packages/apps）                                                                                                                                                                                                                                                                                                 |

## 3. 计划 §5.2 十条隔离约束 —— 落地映射

| #   | 约束                                | 状态                                                                                                                                                                                                                                                       |
| --- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | domain 独立于 UI/传输/持久化框架    | **已强制**（D 纯度 + 零跨包引用 + 包 tsconfig `types: []`）                                                                                                                                                                                                |
| 2   | contracts 不引应用入口/基础设施实现 | **已强制**（D2 白名单 + 禁 `@/`；W4 已把 2 处 provider 类型反转进本包）                                                                                                                                                                                    |
| 3   | application 不引 apps               | **已强制（ADR-031 D6，2026-10-16）**：`packages/application` 已建，D2 白名单仅 {domain,database} ⇒ 引 contracts/apps/`@/` 一律 FAIL（夹具钉住）                                                                                                            |
| 4   | database 不拥有领域规则             | 包已建（P5-1：仅 persistence + 行映射 + 端口实现）；规则随首个业务查询波次核                                                                                                                                                                               |
| 5   | platform-adapters 不直写数据库      | **部分强制（P7 起）**：包已建且迁移收口（六平台 + common 共 22 文件纯件；app 侧各路径保留冻结薄再导出；`Domain`/`UrlIdentity` 同步下沉 domain/contracts）；D2 白名单仅 {domain,contracts} ⇒ 引 `@umm/database` 一律 FAIL（夹具钉住）；后续适配器迁入同规则 |
| 6   | 扩展专属模块不被 server 运行时导入  | **已强制**（D2：server 包内 `@umm/extension` 等白名单外 `@umm/*` 一律 FAIL；夹具钉住）                                                                                                                                                                     |
| 7   | server 专属模块不被浏览器运行时导入 | **已强制**（G 规则：扩展 src 引 `@umm/database` / `@umm/server`（含裸后缀两形态）即 FAIL；夹具钉住）                                                                                                                                                       |
| 8   | UI 包不引他应用私有实现             | **部分强制（P6 起）**：`apps/web` 的 D2 白名单仅 contracts ⇒ 引 `@umm/server`/`@umm/database`/`@umm/extension` 一律 FAIL；独立共享 UI 包（`packages/ui`）未建（审计 §6 不强行合并）                                                                        |
| 9   | 跨 workspace 导入须用声明的 exports | **已强制**（包 exports `./*`→源码 + tsconfig paths；深路径逃逸由 D2 判）                                                                                                                                                                                   |
| 10  | 禁循环 workspace 依赖               | **构造性成立**（D2 方向白名单使环不可构造；如需例外须登记并改白名单）                                                                                                                                                                                      |

## 4. 扩展规则程序（先例：W4 引入 contracts 包）

1. 新包：在 `check-architecture.cjs` 的 `PKG_ROOTS` 登记（名称 / env 夹具变量 / allowed 白名单）。
2. 必配**双向夹具用例**：合法（白名单跨包引用与包内相对导入 → PASS）+ 违规（`@/` 别名、越根相对、反向跨包 → FAIL），并入 `architecture-guard.spec.ts`。
3. 更新 `orphan:check` 的 `SCOPE_ROOTS` 与解析前缀（新包模块须被 spec 图可达，否则触发孤儿棘轮）。
4. 在导入方与被导入方 `package.json` 双向声明；`npm install` 后核对锁文件仅出现 link/声明差分。
5. 全量复跑（`npm ci` + 门禁 + build + unit + e2e）后方可收波。

## 5. 已知豁免与局限（记录在案，非疏漏）

- `types/` 跨切面豁免方向检查（被各层反向引用是设计使然）；`*.d.ts` 不参与层映射。
- 正则导入提取的口径：注释里被引号包裹的 `from '…'` 文本会被当作真实导入（包内注释避免该写法；已在 arch 头注标注）；含插值模板字面量导入无法静态解析（现仓库无此写法）。
- 裸 npm 依赖不判向：database→`better-sqlite3`、server→`zod`（+dev `tsx`）已登记且仅包内使用；新增 npm 依赖时应在本文件与守卫头注登记。
- G 规则只覆盖 `apps/extension/src`（ARCH_SRC 根）；若未来出现第二个浏览器侧包，须并入同口径。
- `libraries` 允许依赖 `domain`/`types`（依赖倒置）；其余向上依赖一律违规。
