# Version Policy — 工具链与依赖版本治理

> 状态：Active（随 Phase 推进增量更新）
> 落盘：2026-10-09（Monorepo Phase 1 收口时）
> 上位文档：`docs/architecture/implementation-plan.md` §6；审计：`docs/audit/phase0-monorepo-audit-2026-10-09.md` §7

## 1. 目的

统一运行时 / 包管理器 / 工具链 / 框架 / 依赖的**版本事实与升级程序**，避免三处漂移：指令与代码漂移、清单与锁文件漂移、验证过的兼容性与「看起来能装」漂移。

## 2. 已核实基线（Fact，2026-10-09 双路核验）

| 领域 | 值 | 证据 / 约束 |
|---|---|---|
| Runtime | Node `>=24 <25`（本机 24.19.0） | `.nvmrc` / `.node-version` 单一事实源；CI `node-version-file: '.nvmrc'`；Node 22 加载 jsdom 崩溃（见 AGENTS.md） |
| 包管理器 | npm（`packageManager: npm@11.17.0`） | 根 package.json 字段 + 单一 `package-lock.json`（lockfileVersion 3）；CI `npm ci` |
| 语言 | TypeScript `^6.0.3` | **不得升 TS 7**：TS 7 原生编译器不再暴露 `typescript/lib/tsc`，`vue-tsc` 直接 `ERR_PACKAGE_PATH_NOT_EXPORTED`（AGENTS.md） |
| 扩展框架 | WXT `0.21.4` | 单一构建所有者；`vp build` 不接管（ADR-026 D8） |
| UI 框架 | Vue `3.6.0-rc.9`（pin + 12 项 overrides） | ADR-026 D3：预发布 peer 排除导致的 overrides 为**必需项**；npm dist-tags `latest=3.5.43`、`rc=3.6.0-rc.10`（3.6 未 stable） |
| i18n | `vue-i18n` `^11.4.12` | 扩展既有依赖；web 复用同版（两应用均扁平点号键口径） |
| 构建 | Vite `8.x` + `@vitejs/plugin-vue 6.0.9` + Tailwind `4.x` | plugin-vue peer 排除预发布 → overrides 源头（ADR-026 D3） |
| 测试 | Playwright `1.63.x`（单测 + e2e 同套）+ jsdom / fake-indexeddb | 单测跑 chromium 真实浏览器；e2e 需 headed + 已构建扩展 |
| 静态门禁 | oxlint `1.85.x` / Oxfmt `0.70.x` | 零告警门禁；Oxfmt 风格 semi/singleQuote/printWidth 100/LF |
| Chrome 运行时基线 | `minimum_chrome_version: 119` | 可安全用 ES2024 运行时 API；`using`（134）/`fromAsync`（121）禁用（wxt.config.ts 头注） |

## 3. 新栈位（**ADR-028 已裁决**，2026-10-09）

| 领域 | 已核实候选值（官方源） | 备注 |
|---|---|---|
| 后端形态 | 独立 Node API + Vite SPA（**已选定**，ADR-028 D2） | 备选 Nuxt `4.6.0` 未采纳（engines 覆盖 Node 24，但 SSR-manifest 问题未解 + Vue 3.5.43 线分叉） |
| SQLite | `better-sqlite3` `13.0.3`（**已选定**，ADR-028 D3；**已落地 `@umm/database` P5-1**） | 隔离 PoC：性能同量级、互有胜负；备选 `node:sqlite`（Stability 1.2 RC）待 stable 后复评；类型经 `@types/better-sqlite3@^9.6.0`（DT 版本线滞后于运行时，仅用稳定核心面） |
| 校验库 | `zod` `4.6.5`（**已选定**，ADR-028 D4；**已落地 P5-2**——`packages/contracts/src/api.ts` 线形 + `apps/server` 入参校验，非法入参 → 400 带 `formatIssues`，由 `server-api.spec.ts` 钉住） | v4 稳定；MCP v2 Standard Schema 兼容 |
| 服务运行时加载器 | `tsx` `^4.23.15`（dev；**已落地 P5-2**） | `apps/server` 以 tsx 直跑 TS 源码（Node 原生 ESM 对仓库风格的无扩展名相对导入报 `ERR_MODULE_NOT_FOUND`——实测于 P5-2 起点）；仅启动工具，不进扩展 bundle |
| MCP SDK | `@modelcontextprotocol/server` + `@modelcontextprotocol/client` `2.3.1`（**已落地 P8**，2026-10-09 复核：npm latest=2.3.1；服务端 zod peer `^4.2` 与本仓 4.6.5 兼容；`registerTool`/`InMemoryTransport`/`StdioServerTransport` 形态经本地 `.d.ts` 核实） | v2 稳定线（旧 `@modelcontextprotocol/sdk` 停留 1.32.1，仅维护） |

> 纪律：本表不预填臆测版本；新栈落地时把对应行升为「已核实基线」并附构建/运行实测证据（先例：W1.5 WXT monorepo PoC）。

## 4. 版本来源职责（单一事实源）

| 值 | 唯一来源 | 同步机制 |
|---|---|---|
| 产品版本（5.x） | `apps/extension/package.json` | `npm run package:*` 同时更新 `apps/extension/wxt.config.ts` 的 `VERSION`；根 package.json **不持版本** |
| Node 版本 | `.nvmrc` / `.node-version` | `engines` 为守卫性声明，须与之一致 |
| Vue 家族 pin | 根 `package.json` 的 `overrides` | **npm 仅读取根 overrides**；workspace 内 overrides 被忽略（迁移时勿把 overrides 下沉） |
| 依赖解析结果 | 唯一根 `package-lock.json` | 禁手工编辑；版本变更必须 `npm install` 同改 |

## 5. 升级程序（任何有意版本变更必须走完）

1. 说明理由与动机（修复/安全/能力，不接受「顺手升级」）。
2. 标识受影响 package 与 workspace。
3. 核验官方兼容信息（发布说明 / peer 范围 / `npm view` 元数据；**禁**臆测版本号）。
4. 审查破坏性变更与 peer 约束（注意预发布 semver 排除规则，ADR-026 D3 曾据此定位 4 处 ERESOLVE）。
5. 清单与锁文件一起更新（`npm install`），并检查 `git diff package-lock.json` **无意外版本漂移**。
6. 跑验证矩阵：`npm ci` → type-check → 全部门禁 → `npm run build` → `npm run test:unit` → 关键路径 `npm run test:e2e`。
7. 记录结果与遗留风险；兼容性无法确立时**停止并上报冲突**，不得用 overrides 强压。

## 6. 已知例外（记录在案，非疏漏）

- Vue 3.6.0-rc.9 + 12 项 overrides：RC 栈为 ADR-026 D3 的显式用户裁决；升级至 rc.10 / stable 各属独立决策。
- 本机（Windows，`core.autocrlf=true`）`format:check`、`ds:check` 会出现 CRLF 检出层伪红——判据见 `.um.agents/memory/gotchas.local.md`（2026-10-09 四条）；CI（LF 检出）不受影响。**P5-2 补正**：`format:check` 此前因 W3 遗留的 ignore 锚定缺陷从未真正覆盖 `apps/extension`（`extension/` 裸模式 + `.oxfmtignore` 根锚定失效，均已修复）；本机伪红的 CI 等价判据 = LF 归一化临时树复检（工作树含未提交改动时索引法不适用）。
