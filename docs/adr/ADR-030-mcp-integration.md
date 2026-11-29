# ADR-030 MCP 集成基线（Phase 8 执行决策）

- 状态：accepted
- 日期：2026-10-09
- 决策者：计划书（用户批准）规定架构原则（§12）；**transport/依赖/工具面的具体选择为本工作流的执行决策**（本篇即记录）
- 依据：`implementation-plan.md` §12（预置条件/初始能力/安全限额/传输）、§14 Phase 8；`version-policy.md` §3（SDK 行）；`local-stack-guide.md` §3.4（spawn 实测表）
- 前置：ADR-028（D4 zod 已预告「同一套 schema 复用于 Phase 8 MCP 输入校验」）

## 背景

计划 §12 把 MCP 定位为**后置集成层**：构建在应用操作之上、先做有界只读、不提前引入远程/鉴权；§12.4 要求按实际本地部署模型选 transport。需要把「原则」落成可复核的选择。

## 决策

### D1 架构 = 构建在应用操作之上（HTTP→apps/server），不触数据库

- 选择：`apps/mcp` 工具面全部经 HTTP 打本地 server 的只读端点；不自建 SQL、不引 `@umm/database`。
- 强制：`arch:check` D2 白名单（mcp→{contracts}；引 database/server 一律 FAIL）+ G 规则（扩展禁引 @umm/mcp）；spec 用真 server（临时端口 + `:memory:`）端到端验证。
- 理由：唯一数据入口收敛在 server 的校验边界（zod）；MCP 侧无第二套 SQL 面。

### D2 传输 = stdio；生命周期随客户端

- 选择：`StdioServerTransport`；进程即生命周期（随 MCP 客户端启停，无守护进程、无监听端口）；`UMM_MCP_SERVER_URL` 默认回环 8787。
- 明确推迟：远程传输 / 云部署 / 鉴权（§12.4/§6.7——无具体需求前不引入）。
- 纪律：**stdout 只允许 JSON-RPC**（实测：`npx tsx` 与 `npm run --silent` 干净；普通 `npm run mcp` 的 npm banner 会污染协议流——guide §3.4 表）。

### D3 依赖 = `@modelcontextprotocol/{server,client} 2.3.1` + zod（peer）

- 证据：npm latest 复核 + 本地 `.d.ts` 核实 API 形态（`registerTool(name,{inputSchema,outputSchema})` / `InMemoryTransport.createLinkedPair`）；zod peer ^4.2 兼容既有 4.6.5（ADR-028 D4 复用落地）。
- 实测纠偏记录：SDK 对工具入参校验失败返回 **`isError:true` 结果**（消息 `Input validation error: …`），非协议层 reject——单测按实测形态钉住。

### D4 工具面 = 第一期只读三件；写工具明确后置

- 选择：`list_stores` / `search_records`（status/q/limit≤500/offset）/ `get_record`；媒体库面：`list_media`（kind/status/q/**markIds/genres/minRating**/limit≤200/offset + 全库 stats）/ `get_media`（详情含 links/marks）/ `list_marks`（标注定义清单，供取 id 后用 markIds 过滤）；错误语义=HTTP 非 2xx → 工具 `isError`（消息带状态码与远端 error 文本）。
- 写操作：**仅当权限、确认行为、数据完整性规则确立**后引入（§12.2 原文）；Marks / 编辑面落地前不复评。
- 安全限额（§12.3 落地）：每个输入 zod 界（store≤64 / key≤256 / limit 1–500）；计数 fetch 见证「校验先于传输」；注入形态 store 只读空集（参数化 SQL）。

## 影响

- 计划 §12.2 初始能力中「搜索/详情/来源可见（get_record 携带 sources）」✅；「按 Marks 过滤 / 集合检索」随 Marks 波（risks §4）后置。
- CI 类型链含 `@umm/mcp`（五 workspace）；孤儿/尺寸/命名/格式门禁均覆盖 `apps/mcp/src`。

## 证据与约束（复核用）

- 规格：`tests/unit/mcp/mcp-server.spec.ts`（工具清单/结构化输出/404→isError + 输入校验先于传输与隔离两用例 + **真 stdio 部署链用例**〔initialize→tools/call 真跑、stdout 零污染见证，run45 起在册〕）；run42 全量绿（部署链用例随 run45 台账）。
- 重访条件：客户端生态要求 Streamable HTTP/SSE transport；或写工具的安全规则与 Marks/编辑面就绪 ⇒ 届期重评并增补 ADR。
