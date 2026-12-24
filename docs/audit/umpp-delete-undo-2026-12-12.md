# umpp 报告 — 删除撤销（2026-12-12，round 11）

> 目标继续：误删安全网，不引入回收站 schema。umreview 见 `docs/audit/umreview-delete-undo-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

ADR-123 删除是硬删除，误删只能靠备份。完整回收站要 `archivedAt` + 全查询过滤 + 回收站 UI；先给 6 秒 toast 撤销：用删除前完整条目重建 media/links/marks。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 快照 | MovieDetail 删除成功/404 时 emit 完整 `MediaEntryResponse` | ADR-130 D1 |
| 重建 | `delete-undo.ts`：createMedia（links/fields/status/rating/comment/seasons）→ locked 补 update → setMediaMarks | D1/D2 |
| UI | 删除 toast「撤销」；动态 import 重建模块；成功重拉列表/统计；失败 error toast | D2 |
| 语义 | 新 id/version；不恢复 sources/lockedAt；link 被占用 409 失败 | D2/D3 |
| 测试 | 3 个纯逻辑单测 + 真 server e2e（重建/标注/旧 id 404） | 行为变更 |

## 3. 变更文件

- `apps/web/src/movies/{MovieDetail.vue,MoviesView.vue,delete-undo.ts}`
- `apps/web/src/locales/{zh-CN,zh-TW,en}.ts`（撤销/恢复文案，删除确认改为可撤销）
- `apps/extension/tests/unit/web/web-delete-undo.spec.ts`、`apps/web/tests/e2e/web-movies-delete-undo.spec.ts`
- `docs/adr/ADR-130-delete-undo.md`、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 纯逻辑 | 3 例：空值不下发/links；locked 补 update；无 locked 无 update、无 marks 不打标 |
| e2e | 删除星际穿越 → 卡片 1 → toast 撤销 → 卡片 2；旧 id 404；新主体 2 标注；usage 各 1 |
| 保留删除 | `web-movies-delete.spec` 仍绿（hash/平台释放） |
| 全量 | 单元 **3831/3831**；server **184/184**；Web e2e **170/170**；构建/bundle/15 门禁绿 |

## 5. 风险与剩余

- 撤销窗口仅 toast 存续（默认 6s）；关闭/超时后不可撤销。
- 重建是新主体：id/recordVersion 变化，外部深链接指向旧 id 会 404。
- 不恢复 sources/lockedAt；locked 布尔恢复。
- 若 link 被抢占 → 409，恢复失败并提示。
- 有服务端筛选时恢复后按当前筛选重拉，卡片可能不出现（数据已恢复）。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
