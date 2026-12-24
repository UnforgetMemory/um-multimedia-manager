# 本地全栈使用指南（安装 / 启动 / 使用 / 测试 / 排障）

> 状态：Active（2026-10-09）。口径：本文所有命令与现象均经本仓实测；架构决策见 `docs/adr/ADR-028-*.md`，依赖边界见 `docs/architecture/dependency-rules.md`。

## 1. 组成与数据流

| 部件     | 包                                   | 角色                                                          |
| -------- | ------------------------------------ | ------------------------------------------------------------- |
| 扩展     | `@umm/extension`（`apps/extension`） | 采集与管理记录；**数据权威源**（IndexedDB）                   |
| 本地后端 | `@umm/server`（`apps/server`）       | 只读镜像（SQLite）+ 接收推送（ingest）；同源托管 Web 构建产物 |
| 管理界面 | `@umm/web`（`apps/web`）             | 电影墙/记录镜像/数据仓库（分析检索）/三语/深浅色（只读）      |
| MCP      | `@umm/mcp`（`apps/mcp`）             | 只读工具面（stdio），供 AI 客户端查询镜像                     |

```
扩展 IndexedDB（权威）──LOCAL_SERVER_SYNC──► server SQLite（镜像）──HTTP──► web / mcp（只读）
        └── WebDAV 备份（独立链，不经过 server）
```

## 2. 环境与安装

- **Node 24（强制）**：`.nvmrc` 锁定；Node 22 跑单测会崩（见 AGENTS.md「环境」）。
- 一次性安装：`npm ci`（根目录；monorepo workspace 安装）。

## 3. 启动

### 3.1 后端（含静态 Web，一条命令）

```bash
npm run web:build   # 生成 apps/web/dist（server 存在即同源托管）
npm run server      # 默认 http://127.0.0.1:8787 —— API + Web UI 同源
```

| 环境变量                              | 默认                | 说明                                                                                                                                          |
| ------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `UMM_SERVER_HOST`                     | `127.0.0.1`         | 只绑回环；**不要**改为 0.0.0.0（无鉴权）                                                                                                      |
| `UMM_SERVER_PORT`                     | `8787`              | 端口                                                                                                                                          |
| `UMM_SERVER_DB`                       | `umm-server.sqlite` | SQLite 路径（另生成 `-wal/-shm` 旁文件；删三者=重置镜像）                                                                                     |
| `UMM_SERVER_WEB_DIR`                  | `apps/web/dist`     | 静态根；目录不存在则纯 API 模式                                                                                                               |
| `UMM_SERVER_MEDIA_BODY_MAX_BYTES`     | `4194304`（4MB）    | media 写接口请求体上限，范围 64KB–64MB；超限直接 413                                                                                          |
| `UMM_SERVER_MARK_BODY_MAX_BYTES`      | `262144`（256KB）   | marks 写接口请求体上限，范围 1KB–4MB                                                                                                          |
| `UMM_SERVER_OPERATION_RETENTION_DAYS` | `7`                 | media_operation 幂等登记保留天数，范围 1–3650；启动与写入时清理                                                                               |
| `UMM_SERVER_BACKUP_KEEP`              | `5`                 | 迁移前备份保留份数（`<db>.pre-v<N>-<时间戳>.bak`），范围 1–100；迁移前用 `VACUUM INTO` 生成并自检                                             |
| `UMM_SERVER_ACCESS_LOG`               | `errors`            | 访问日志模式：`off` / `errors`（4xx·5xx + 慢请求）/ `all`；输出到 stderr，UUID 段折叠为 `:id`                                                 |
| `UMM_SERVER_SLOW_REQUEST_MS`          | `1000`              | 慢请求阈值（ms），范围 1–600000；达到即记日志（即使 2xx）                                                                                     |
| `UMM_SERVER_INTEGRITY_CHECK`          | `quick`             | 启动时数据库完整性检查：`off` / `quick`（页级，默认）/ `full`（含索引）。页级损坏的库 SQLite 仍能打开，不查就会带着坏库继续跑；健康库上毫秒级 |
| `UMM_SERVER_SERVICE_TOKEN`            | 未设置              | 设置后**写接口**要求 `X-UMM-Token` 匹配（读接口保持开放）；未设置时与改造前一致——仅回环可写 |
| `UMM_SERVER_RATE_LIMIT_MAX`           | `0`                 | 每 IP 每分钟请求上限；`0` = 关闭。超限返回 `429` + `retry-after: 60` |

### 3.2 Web 开发模式（热更新）

```bash
npm run server   # 另开终端
npm run web      # vite dev（/api 与 /health 代理到 127.0.0.1:8787）
```

**三个视图**：默认「我的媒体库」；顶栏可切「记录镜像」（IndexedDB 镜像浏览）与
「数据仓库」（`/api/warehouse/overview|search|events`：概览、类型/状态/平台/评分/年份/题材分布、
高分榜、近 7 日活动、跨实体检索、服务流事件）。事件持久化在 SQLite（保留 30 天，重启后仍可回看）；
数据仓库的检索结果可直接打开电影墙详情（hash 深链接 `#media=<id>`）。

### 3.3 扩展

```bash
npm run dev:build   # → dist/chrome-mv3-dev（全量确定性；日常联调推荐）
# chrome://extensions → 开发者模式 → 加载已解压的扩展 → 选 dist/chrome-mv3-dev
# 打开扩展选项页 → Sync → 「本地镜像」子页 → 填 server 地址 → 保存 → 立即同步
```

> 推送范围 = 记录库（`RECORD_STORES`），整库快照语义（删除会传播）；单库失败不中断其余，结果在子页展示。

**自定义写上限 / 幂等保留窗口（可选）**：默认值适合本地镜像；大库/长会话可按需覆盖（PowerShell 示例）：

```powershell
$env:UMM_SERVER_MEDIA_BODY_MAX_BYTES='8388608'   # 8MB
$env:UMM_SERVER_OPERATION_RETENTION_DAYS='30'
npm run server
```

非法值（非整数/越界）会在启动时直接抛 `RangeError`，不会静默回退默认值。

### 3.4 MCP 客户端接线（**已实测的 spawn 形态**）

stdio 通道纪律：**stdout 只允许 JSON-RPC**。实测结论：

| 形态                                         | stdout                                | 结论               |
| -------------------------------------------- | ------------------------------------- | ------------------ |
| `npx tsx apps/mcp/src/main.ts`（cwd=仓库根） | 纯 JSON-RPC ✅                        | **推荐**           |
| `npm run --silent mcp`                       | 纯 JSON-RPC ✅                        | 可用               |
| `npm run mcp`（非 silent）                   | 先输出 npm banner ⇒ **污染协议流** ❌ | 不要用于客户端配置 |

Claude Desktop / VS Code（`.vscode/mcp.json` 等）配置示例：

```json
{
  "mcpServers": {
    "umm-local": {
      "command": "npx",
      "args": ["tsx", "apps/mcp/src/main.ts"],
      "cwd": "<仓库根绝对路径>",
      "env": { "UMM_MCP_SERVER_URL": "http://127.0.0.1:8787" }
    }
  }
}
```

工具：`list_stores` / `search_records` / `get_record`（记录镜像）/ `list_media` / `get_media` / `list_marks`（媒体库：类型/状态/标题/标注/题材/评分过滤 + 详情含 marks/links + 标注清单供取 id；全部只读；server 未启动时工具报 HTTP 连接错误）。**`list_media` 的剧集 `seasons` 是摘要**（无逐集明细，`media.seasonsOmitted=true`）——要看分集明细必须调 `get_media`。

### 3.5 扩展数据的导出 / 导入（ZIP）

扩展的 IndexedDB 数据可以用 ZIP 打包归档，或从归档恢复到浏览器里。

```bash
npm run data:export -- pack <file.json>   # 把一个 JSON 打包成 ZIP（纯 Node，可自动化）
npm run data-export                       # 打印导出步骤（需人在浏览器里点导出）
npm run data:import                       # 解压最新 ZIP + 校验 + 打印导入步骤
```

**能力边界（重要）**：这两个脚本**不能直接读写 IndexedDB**——浏览器安全模型不允许。
它们能自动完成的是「解压 / 打包 / 校验结构 / 打印记录数与版本」；
真正的导出与导入必须在扩展界面里点。

**界面入口**（脚本会打印，但先记下更省事）：

1. 打开扩展的 **Options 页**——`chrome://extensions` → 详情 → 「扩展程序选项」，
   或右键扩展图标选「选项」。**不是 Popup 弹窗**（Popup 里没有数据管理入口）；
2. 顶部选 **「数据同步」** 标签；
3. 进入 **「导入/导出」** 子页。

> 历史缺陷：脚本原本打印的是「Popup 界面 → 设置 → 数据管理」——三个词全错，
> 用户按提示找不到入口（X156 取证修正）。

产物目录：导出到 `apps/extension/data-exports/`，导入从 `apps/extension/data-imports/` 取。

### 3.6 批量导入媒体

把一批采集到的媒体灌进本地库（不走 Web UI，也不依赖扩展）：

```bash
npm run media:ingest -- <file.json>     # 导入（POST /api/ingest/media）
npm run media:ingest -- <file.json> -n  # 只校验，不写入
npm run media:ingest -- <file.json> --url http://127.0.0.1:8787
```

文件内容**就是**请求体，不另立格式（能直接 `curl` 打出去的东西不容易腐坏）：

```json
{
  "origin": "batch-import",
  "entries": [
    {
      "link": { "platform": "tmdb", "providerId": "438631", "storeKey": "movie::438631" },
      "fields": { "title": "沙丘", "year": 2021 },
      "updatedAt": "2026-11-17T00:00:00.000Z"
    }
  ]
}
```

**`link.storeKey` 别漏**（形如 `movie::1292052`）：kind 由它的 type 前缀派生，
只给 `link.store` 会导致整条被跳过。CLI 末尾会打印
`新建 N / 更新 N / 无变化 N / 跳过 N（原因×数）`；**全部被跳过时退出码为 2**，
并逐条给出处置建议。三个跳过原因的含义与动作不同：

| 原因            | 含义                                    | 该怎么办             |
| --------------- | --------------------------------------- | -------------------- |
| `no-kind`       | link 无法派生 kind（多半缺 `storeKey`） | **修数据**，重试无用 |
| `dangling-link` | link 指向的主体已不存在（脏数据）       | 人工排查             |
| `cas-exhausted` | 并发抢写重试耗尽                        | **可重试**           |

另注意「重放」不是跳过：同一批再导一次是 `unchanged`（幂等），不是错误。

### 3.7 备份与恢复

每次**需要迁移**时，server 会在库文件旁自动写一份 `VACUUM INTO` 快照
（`<库文件名>.pre-v<旧版本>-<时间戳>.bak`，写完立即重开自检）。

```bash
npm run db:restore -- --list            # 列出当前库旁的备份（新的在前）
npm run db:restore -- <备份文件>         # 恢复到默认库
npm run db:restore -- <备份文件> --db <目标库>
```

纪律（三条都实测过）：

1. **恢复前先停 server**——库被占用时无法移走原库，CLI 会明确报「请先停止 server」；
2. **原库不会被删除**，只改名为 `<库>.corrupt-<时间戳>` 留证供事后排查；
3. **备份文件只复制不移动**，恢复失败可重试，原备份不会丢；恢复后会重开验证
   （完整性检查 + 读 user_version），失败会尽量把原库放回原位。

## 4. 测试与门禁

```bash
npm run type-check    # 五个 workspace 全链（extension/web/server/mcp/platform-adapters）
npm run test:unit     # 单元（Playwright chromium；含 server/mcp/web/备份全链用例）
npm run test:e2e      # 扩展级真实浏览器（需先 npm run build；headed）
npm run web:e2e       # Web 端到端（**先 web:build** 再跑；真 server+preview；无扩展依赖，可无头）
npm run arch:check    # 及 ds/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format —— 提交前全跑
```

- **本机（Windows）伪红提示**：`format:check` 在本机因 CRLF 检出可能全红——这是检出层现象，判据与 CI 等价复检方法见 `.um.agents/memory/gotchas.local.md`（勿用 `npm run format`「修复」）。`ds:check` 曾属同类，**2026-10-10 已修复**（THEME_VARS 解析容 CRLF，四象限探针验证）——本机与 CI 现一致绿。
- **`npm ci` 报 EPERM（unlink node_modules/...）**：有进程持有依赖（本仓真实案例：残留的 `tsx`/`esbuild` 服务）。先结束持有进程再重试；不要无视——半删的 node_modules 会让后续所有命令假红。

## 5. 故障排查

| 现象                                | 处理                                                                                                                                                                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run server` 端口占用           | 换 `UMM_SERVER_PORT` / 结束占用进程                                                                                                                                                                                                                                          |
| Web 打开 404 / 空白                 | 未构建产物：`npm run web:build`；或直接用 `npm run web` 开发模式                                                                                                                                                                                                             |
| 「立即同步」全库失败                | server 未启动；或本机扩展未获回环权限（host 权限为**暂定静态项**，待裁决确认）                                                                                                                                                                                               |
| 镜像数据想重来                      | 停 server → 删除 SQLite 三文件 → 再启动                                                                                                                                                                                                                                      |
| e2e 起不来                          | 需 headed 浏览器；先 `npm run build`（e2e 载入已构建扩展）                                                                                                                                                                                                                   |
| 单测瞬间全灭                        | `node -v` 是否 24.x                                                                                                                                                                                                                                                          |
| 启动报「数据库文件存在但为 0 字节」 | 库文件被误截断/复制中断/从空备份恢复；**不要**直接删文件（先确认是否能从备份恢复），确知不需要旧数据再删                                                                                                                                                                     |
| 启动报「不是有效的 SQLite 数据库」  | 文件被其它程序覆盖或磁盘损坏；从备份恢复                                                                                                                                                                                                                                     |
| 启动报「数据库完整性检查失败」      | 库文件页级损坏（磁盘错误/异常断电/覆盖写入）。从 `<库文件名>.pre-v*.bak` 迁移前备份恢复——**用 `npm run db:restore -- --list` 找到备份，再 `npm run db:restore -- <备份文件>` 恢复**（先停 server；原库会改名保留）；或用 `UMM_SERVER_INTEGRITY_CHECK=off` 临时跳过（不建议） |
| 改了前端源码但 e2e 行为没变         | e2e 页面由 server 托管 `apps/web/dist` 构建产物；用根 `npm run web:e2e`（会自动 build），或先 `npm run web:build`                                                                                                                                                            |

## 6. 安全边界（当前）

- server 仅回环、**无鉴权**：不得通过端口转发/局域网暴露；远程访问属独立立项（计划 §8.3）。
- **JSON 响应按 `Accept-Encoding` 压缩**（br → gzip，阈值 1 KB）：列表可达百 KB 级，压缩后通常只剩 1/10；响应头带 `vary: accept-encoding`，代理必须按编码分键。静态资源同策略（共用 `apps/server/src/compression.ts`）。
- **启动时做数据库页级完整性检查**（`UMM_SERVER_INTEGRITY_CHECK`，默认 `quick`；可选 `off`/`quick`/`full`）：文件头合法但页损坏的库 SQLite 仍能打开，不检查就会带着坏库继续跑。健康库上该检查毫秒级。
- **env 存在但为空串会显式失败**（`UMM_SERVER_HOST`/`DB`/`WEB_DIR`/`PORT` 等）：空 host 会让无鉴权服务绑到所有接口、空 DB 会让 SQLite 开无名临时库、空 PORT 会变成随机端口。想用默认值就**不要设置该变量**。
- **写接口只接受 `Content-Type: application/json`**（其它一律 `415`）。理由：同机浏览器里任意网页都能向 `127.0.0.1:8787` 发**跨站简单请求**（`text/plain` / form 编码）——那类请求不触发 CORS 预检，浏览器虽丢弃响应但**请求已生效**；而 `application/json` 不在简单请求白名单，强制 JSON 即把这条 CSRF 式写入路径堵死。这是纵深防御，不是替代鉴权。
- 只读 GET 不校验 `Content-Type`（没有 body），带任意 header 都可读。
- MCP 为本地 stdio 子进程：权限继承自启动它的客户端；生命周期随客户端——启动即连、退出即止，无守护进程、无监听端口。
- 镜像为可重建副本：权威数据在扩展 IndexedDB 与 WebDAV 备份。

## 7. 关联文档

- 决策：`docs/adr/ADR-028-*.md`（本地全栈基线）；`docs/adr/ADR-029-*.md`（适配器迁移协议）、`ADR-030-*.md`（MCP 集成）；`docs/architecture/marks-design-brief.md`（Marks 待裁四问）
- 版本：`docs/architecture/version-policy.md`；边界：`docs/architecture/dependency-rules.md`
- 欠挂与风险登记：`docs/architecture/risks-and-deferred.md`
- 门禁与项目约定：仓库根 `AGENTS.md`
