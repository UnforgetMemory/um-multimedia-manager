# ADR-130 删除撤销（toast action，快照重建）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-123（CAS 真删除）、ADR-032（marks 定义/关联分离）、ADR-130 前置的备份导入快照映射
- 范围：`apps/web/src/movies/{MovieDetail.vue,MoviesView.vue,delete-undo.ts}`

## 背景

ADR-123 删除是**硬删除**：误删只能靠备份恢复。完整回收站需要 `archivedAt` 列、全查询过滤、回收站视图，成本高。更小的安全网：删除成功后 toast 提供 6 秒「撤销」，用删除前完整快照重建。

## 决策

### D1 快照来源与重建

- `MovieDetail` 删除成功（含 404 视为已删）时 emit **完整 `MediaEntryResponse`**（media + links + marks），父级在抽屉 after-leave 后 toast「已删除」+「撤销」。
- 点撤销：动态加载 `delete-undo.ts`，`buildRecreateRequest(entry)` → `POST /api/media`；随后：
  - 原 `locked=true` → `PATCH { locked: true }`（create 契约无 locked）；
  - 有 marks → `PUT /media/{id}/marks` 用原 mark ids（marks 定义不随 media 删除）。
- 成功后 `loadEntries()` + `refreshStats()`（服务端排序/筛选重新计算）；失败 toast 带 message。

### D2 语义

- **新主体**：id/recordVersion/updatedAt 都是新的；旧 id 404 是预期。
- **不恢复** `sources`/`origin`/`createdAt`：重建走手工创建，sources 归 manual（与备份导入一致）。
- **不恢复** `lockedAt`：只补 `locked` 布尔；时间戳由 update 侧决定。
- 硬删除仍是权威；撤销窗口只在 toast 存续（默认 6s，行动按钮自动延长），关闭/超时后不可撤销。
- 若 link 已被他人占用 → 409，恢复失败并提示；不会覆盖现有主体。
- 有服务端筛选时撤销后按当前筛选重拉，卡片可能不出现（数据已恢复）；toast 成功文案仍表达恢复。

### D3 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 回收站（archivedAt） | 需要 schema + 全查询过滤 + 回收站 UI；先给最小安全网 |
| 保留原 id/version | server 删除硬删；伪造 id 会与未来 id 冲突 |
| 前端本地「软删除」不落 server | 刷新/多标签页即穿帮 |
| toast 内存快照持久化 | 无需跨刷新撤销；备份/导入负责长期恢复 |

## 影响

- `deleted` 事件载荷从 id 变为完整条目；父级 pending 存快照，删除提示带行动按钮。
- `delete-undo.ts` 为懒加载 chunk，主包不背请求构造；预算未变（bundle 3/3）。
- 删除确认文案从「不可撤销」改为「可在提示中撤销」。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 纯逻辑 | `web-delete-undo.spec` 3 例：空值不下发/links；locked 补 update；无 locked 无 update、无 marks 不打标 |
| e2e | `web-movies-delete-undo.spec`：删除 → toast 撤销 → 卡片 2、旧 id 404、新主体带 2 标注、marks usage 各 1 |
| 保留删除 | `web-movies-delete.spec` 仍绿（hash 清理/平台释放） |
| 预算 | bundle 3/3；首屏/总包基线内 |
| 回归 | 单元 **3831/3831**；server **184/184**；Web e2e **170/170**；type-check/构建/bundle/15 门禁绿 |
