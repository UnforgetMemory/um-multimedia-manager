# ADR-125 媒体库备份导出（GET /api/media/backup）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-031（media/links）、ADR-032（marks）、ADR-123（删除）
- 范围：`packages/contracts/src/api-media.ts`、`packages/application/src/media-ops.ts`、`apps/server/src/routes/media.ts`、`apps/web/src/movies/`

## 背景

记录镜像在 Web 已有整库导出（`web-export.spec` + `/api/ingest/records` 回灌）；media 主体、平台关联与标注却只能逐条手工抄。误删/迁移/换机时没有可下载的媒体库快照，删除（ADR-123）也没有「导出后再删」的兜底路径。

## 决策

### D1 接口与格式

`GET /api/media/backup` → `MediaBackupResponse`：

```jsonc
{
  "formatVersion": 1,
  "exportedAt": "2026-12-12T...Z",
  "marks": [{ "id", "name", "color?", "createdAt" }],
  "media": [
    {
      "media": { /* MediaSnapshot：id/kind/fields/status/rating/locked/recordVersion/updatedAt/sources… */ },
      "links": [{ "platform", "providerId", "store", "storeKey", "updatedAt" }],
      "markIds": ["..."]
    }
  ]
}
```

- **只读快照**：不写事件、不改版本、不触发 flow；`Cache-Control: no-store`。
- `marks` 是定义全集（含未被使用的标注）；每个主体的标注经 `markIds` 引用，不重复定义。
- 不含派生记录表、`media_operation`、`flow_event`——那是另一条事实源/审计线，备份边界见 D3。
- `formatVersion` 为字面量 `1`；未来不兼容变更递增，导入端应按版本拒绝未知版本。

### D2 一致性

- 应用层 `exportLibraryBackup(at)` 按固定页 200 循环 `listMediaWithLinks`，每页 3 条查询（主体/links/marks），marks 定义一次查询。
- 本地单写者下 `total` 在一次请求内稳定；**不是**跨表快照事务。若未来并发写增多，再在单个 `db.transaction` 内取全量（SQLite `BEGIN` 后读一致）。
- 导出按 `updatedAt` 排序（列表同口径）；顺序不是契约的一部分，导入不得依赖。

### D3 边界与不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 导入（restore） | 本轮只做导出；导入需合并策略（provider link 冲突/标注按名映射/ID 保留）、破坏性确认与回滚，另立 ADR-126 |
| 导出派生记录/事件 | 记录镜像有独立整库导出；事件是观测日志，不是权威数据 |
| 直接导出 SQLite 文件 | 需要停写/一致性快照；JSON 语义稳定、可审阅、可跨版本迁移 |
| ZIP 压缩 | 媒体库通常 MB 级；JSON 可直接 grep/审阅。体积成问题时再加 `Accept-Encoding`/前端 zip |
| 自动定时备份 | 需要写目录/保留策略/权限；先给显式按钮，后续可接设置 |

### D4 Web

- 数据仓库页头「导出备份」→ `GET /api/media/backup` → 复用 `downloadJson`（Blob URL 延后释放，ADR 既有缺陷修复）；入口放仓库视图是为了不把代码/词典推回首屏（ADR-038/120）；
- 文件名 `umm-media-backup-<exportedAt 去冒号/毫秒>.json`；
- 导出在途按钮 loading；失败进既有错误横幅，不产生半截文件；成功 toast「已导出 N 个条目」；
- 不阻塞检索/事件；按钮在页头随标题行换行，窄屏不溢出。

## 影响

- 新增只读端点；`MoviesApi` 增加 `exportBackup`（mock 同步实现）。
- 工具栏多一个按钮；`web-movies-backup.spec` 覆盖下载内容。
- 备份格式成为后续导入的稳定输入；`MediaSnapshot` 字段演进需同步提升 `formatVersion`。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 空库 | server 测试：`formatVersion=1`、`exportedAt` 可解析、marks/media 空；`/api/media/backup` 不被 `/:id` 吞 |
| 完整快照 | 1 mark + 1 media：marks 定义（id/name/color/createdAt）、media 字段、links、markIds |
| Web API | `exportBackup` GET 静态路径 |
| Web e2e | 真下载：文件名模式、JSON 可解析、marks 2 条、2 主体 links/markIds、toast 计数 |
| 回归 | 单元 **3818/3818**；server **184/184**；Web e2e **167/167**；type-check/构建/bundle/15 门禁绿 |
