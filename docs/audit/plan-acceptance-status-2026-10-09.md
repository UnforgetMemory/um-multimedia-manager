# 计划验收状态审计（Plan Acceptance Status）

> 状态：Active（2026-10-09）。判据 = `implementation-plan.md` §15「The initial local-first foundation is complete when…」全部 18 条。
> 口径（§13.3）：逐条给出**已核实**证据；未满足/部分满足项给阻止原因与登记处，不代以意图声明。
> 执行证据锚点：本文成文当期（2026-10-09）的仓库级复跑 **run41**（unit 2960 / e2e 268 / web-e2e 5 全绿；`.um.agents/tmp/p52b-run41-ledger.txt`；后续轮次见同名台账链）+ 本文内当场复核项（标注日期）。

| # | §15 验收判据 | 状态 | 证据锚点 |
|---|---|---|---|
| 1 | 既有行为已盘点 | ✅ | `docs/audit/phase0-monorepo-audit-2026-10-09.md` + `docs/audit/umpp-revisit-audit-2026-09-26.md` |
| 2 | 既有依赖与运行时要求已文档化 | ✅ | 同上 + AGENTS「环境」节（Node 24 强制 / TS 6 / Chrome 119 基线）+ `version-policy.md` §2 |
| 3 | 版本约束与未决版本决策已记录 | ✅ | `version-policy.md`（§3 逐包行）+ `phase3-decision-brief.md` + `risks-and-deferred.md` |
| 4 | 单一、显式 workspace 与 lockfile 策略 | ✅ | 根 `workspaces` + 单 `package-lock.json`（`git ls-files` 计数 = **1**，2026-10-09 当场复核） |
| 5 | 迁移结构下扩展可构建 | ✅ | run41 `build=0`（chrome）；**firefox 本地复演 exit 0**（`dist/firefox-mv2`，2.48 MB，2026-10-09 当场复跑；与 CI `Build (chrome\|firefox)` 同命令） |
| 6 | 浏览器与服务端运行时隔离 | ✅ | `arch:check` G 规则（扩展禁引 database/server/mcp）+ D2 白名单 + 正反夹具钉住（run41 arch=0） |
| 7 | 共享包职责与依赖方向清晰 | ✅ | `dependency-rules.md` §3/§4 + `arch:check` D2 实包边界（含 platform-adapters 22 文件真树扫描） |
| 8 | 无意外循环 workspace 依赖 | ✅ | D2 白名单为**方向性集合**（每条边单向且反向引用即 FAIL，含夹具）⇒ 环在构造上不可达；无例外申报 |
| 9 | Domain 与应用操作可独立测试 | ⚠ 部分 | Domain：规格族全绿（record/identity/platform/marks）。**application 层未立项**——登记 `risks-and-deferred.md` §5（计划 §4.4/§7，触发条件=真实跨端编排需求） |
| 10 | SQLite schema 变更版本化 | ✅ | `packages/database/src/migrations.ts`（登记表只可追加 + `user_version`）；`phase9-db-backup-migration-review` §1 |
| 11 | DB 初始化与迁移测试通过（或记录阻止项） | ✅ | IDB 五组 spec（含 v12→v15 升级保数据/冲突策略/回填等价）+ SQLite 三例；run41 unit 2960 全绿 |
| 12 | 本地后端暴露**经验证**的应用操作 | ✅ | `routes.ts` zod 校验 + `server-api.spec`（请求校验/错误面/静态护栏）＋ ingest 合约（upsert/sync 语义） |
| 13 | Web 支持核心浏览**与编辑**工作流 | ⚠ 部分 | 浏览/搜索/详情/导出/三语/主题 ✅（web e2e 5 例，run41 web-e2e=0）。**编辑 = D1 第一期只读边界**（ADR-028 D1：写回属升级路径 C，需用户裁决）——登记 `risks-and-deferred.md` §3 |
| 14 | 既有平台适配器可增量迁移 | ✅ | P7 收口：22 文件六平台 + common；协议=逐字搬移→冻结薄再导出→仓库级收口（AGENTS「适配器层」节） |
| 15 | 元数据 provenance 与手动覆盖保全 | ✅ | 字段形状 + 读边界校验 + SQLite `sources` 列 + web 展示 + 谓词模块；**Provenance P1+P2（2026-10-10，run58 全绿）**：manual 标记与「manual 永不覆盖」写边界保护（`applyProvenance`，域+handler 规格 13 例）＋ 17 处采集写面 `origin` 标注。余项 P3 评估已完成（`linkedIds`/`primaryPlatform` 均不纳入，重评触发见 `risks-and-deferred.md` §12） |
| 16 | MCP 构建于应用操作而非直连数据库 | ✅ | `apps/mcp/src/server.ts` 全经 HTTP 打 server（头注+实现）；静态守卫（D2/G）+ `mcp-server.spec`（真 server 端到端 + 输入校验先于传输的计数见证） |
| 17 | 安装/类型检查/测试/相关构建有记录结果 | ✅ | `local-stack-guide.md` §4 + run41 台账（npm ci→type-check×5→16 门禁→build/web-build→web-e2e→unit→e2e）+ CI 工作流 |
| 18 | 未授权不引入云部署或无关依赖升级 | ✅ | 云=非目标（计划 §6.7，risks §7）；依赖变更均经 `version-policy.md` 登记（Node 24 / TS 6 / zod / tsx / better-sqlite3 等） |

## 结论

- **16 条满足**；**2 条部分**（#9 application 层、#13 编辑面）——均为「用户裁决 / 需求触发型挂账」，已在 `risks-and-deferred.md` 登记。（#15 provenance：原 ⚠ 部分经 P1+P2（2026-10-10）落地后转 ✅；余 P3 为可选评估。）
- 因此当前状态是：**local-first foundation 已落地至「用户裁决 / 执行立项边界」**；本审计与 `risks-and-deferred.md` 共同构成 §13.3 意义上可复核的收口证据。
- 维护约定：任一挂账项动工后，本表对应行与源文档需同波更新（与 risks 表尾注一致）。
