# umreview 报告 — MCP 数据仓库工具（2026-12-12，round 13）

> 基准：HEAD 仍 2478119；审查 5 个只读 MCP 工具、输出 schema、stdio/InMemory 清单。**全部变更未提交**。

## 1. 变更范围

- `apps/mcp/src/server.ts`（5 工具）
- `mcp-server.spec`/`mcp-stdio.spec` 工具清单；新增 `mcp-warehouse.spec`
- ADR-131 等文档

## 2. 审查发现

### 已处理

**[Low][Test] 两处工具清单硬编码 6 个，新增后失效**
- Impact：InMemory 与 stdio 两条测试红。
- Evidence：工具清单断言只列旧 6 个。
- Recommendation（已执行）：两处同步为 11 个（含排序）。

**[Low][Schema] 新工具结构化输出用宽松 recordShape**
- Impact：MCP 客户端拿不到逐字段 schema 提示，但能读取完整 JSON。
- Evidence：`{overview: recordShape}` 等。
- Recommendation：保持宽松（HTTP 契约已是唯一权威）；如客户端需要强 schema 再逐字段展开。

### 未修复（非阻断）

**[Optional][Security] 只读工具仍依赖 stdio + 回环 HTTP**
- Impact：本地用户启动的 MCP 子进程继承权限；无远程暴露。
- Evidence：`baseUrl` 默认 127.0.0.1:8787；无 service token 时沿用 server 边界。
- Recommendation：需要时在 server 启用 `UMM_SERVER_SERVICE_TOKEN` 并给 MCP 加头（当前无）。

**[Optional][Product] 无写工具**
- Impact：agent 不能导入/删除/编辑。
- Evidence：ADR-131 明确只读；写路径需要确认/并发/回滚语义。
- Recommendation：未来做带确认的写工具或保持只读。

**[Optional][Size] backup 全量在 MCP 响应内**
- Impact：大库响应大；客户端可能截断/慢。
- Evidence：`/api/media/backup` 全量。
- Recommendation：需要时加分页/保存到文件工具。

## 3. 逐文件检查矩阵

| 文件 | 结论 | 证据 |
| --- | --- | --- |
| `apps/mcp/src/server.ts` | 已检查；无异常 | 5 工具路径/参数/输出；只读 |
| `mcp-server.spec.ts` | 已检查；已修 | 11 工具清单 |
| `mcp-stdio.spec.ts` | 已检查；已修 | stdio 11 工具清单 |
| `mcp-warehouse.spec.ts` | 已检查；无异常 | 5 工具真实 HTTP |
| ADR-131/AGENTS/CHANGELOG/QUALITY | 已检查；无异常 | 口径/计数同步 |

## 4. 清洁 / 私货 / gitignore

- 无删除应用代码；无新依赖/端口/文件写入。
- 无敏感信息；只读。
- gitignore 不变。

## 5. 验证证据

| 项 | 结果 |
| --- | --- |
| `type-check`（6 workspace） | 通过 |
| 单元 | **3832 passed**（1.2m） |
| server 子集 | **184 passed** |
| Web e2e | **170 passed**（上一轮全量，Web 未改动） |
| 构建 / bundle / 15 门禁 | 全部 exit 0 |

## 6. 溯源矩阵

| 修改点 | 上游 | 下游 | 结论 |
| --- | --- | --- | --- |
| overview/search | 分析 HTTP 面 | MCP structuredContent | totalMedia/hits 对齐 |
| audit | ADR-129 | MCP | v16/ok |
| events | ADR-121 | MCP | limit/总数 |
| backup | ADR-125 | MCP | formatVersion/media |
| 清单 | MCP server | 两处测试 | 11 工具一致 |

## 7. 重审记录

| 轮次 | 触发 | 修改 | 证据 |
| --- | --- | --- | --- |
| R1 | 初审 | 清单测试红 | 两处更新 |
| R2 | R1 后 | 新 spec/格式 | mcp 8/8；format 绿 |
| R3 | R2 后 | 全量 | unit 3832、server 184、15 门禁 |
| 终态 | — | 无代码修改（文档） | 未提交 |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查
