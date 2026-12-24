# ADR-136 provider 孤儿关联审计与清理

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-129（审计）、ADR-135（孤儿 mark_links 清理）、ADR-031（media_provider_link）
- 范围：`packages/contracts/src/api-warehouse.ts`、`apps/server/src/warehouse/audit.ts`、`apps/server/src/routes/warehouse.ts`、`apps/web/src/warehouse/`

## 背景

ADR-135 只处理 `mark_links`；`media_provider_link.mediaId` 也可能指向已不存在的 media（历史 SQL/中途失败）。这类行不被审计统计，也无法从 UI 清理，且会占用 `(platform, providerId)` 唯一索引，阻止同一平台标识重新录入。

## 决策

### D1 审计

`audit.media` 新增 `orphanLinks`：`media_provider_link` 中 `mediaId` 不存在的行数。使用 `NOT EXISTS` 子查询，不扫文本。

### D2 清理

扩展 ADR-135 端点与函数：

- 同一确认请求 `{confirm:true}`；
- 同一事务内先删无主 `mark_links`，再删无主 `media_provider_link`；
- 响应 `{deletedMarkLinks, deletedProviderLinks}`；任一 >0 发 `audit.cleanup`；
- 只删无主行；有效 media 的 link 必须保留。

### D3 UI

- `auditIssues` 计入 media.orphanLinks；`canCleanup` 取 mark/provider 孤儿总数；
- 媒体行展示「孤儿链接」；确认框提示两种表；toast 显示两类删除合计；
- 按钮仍只在存在孤儿时出现。

### D4 不采纳

| 项 | 理由 / 重评条件 |
| --- | --- |
| 自动清理 | 破坏性；必须 confirm |
| 删除后重建 link | 无主 link 无 media 语义，删除即可 |
| 审计深扫 providerId 格式 | 不是无主问题；由唯一索引/契约负责 |
| 迁移 v17 | 清理是数据修复，不需要 schema |

## 影响

- audit schema 增加字段（向后兼容：旧消费方忽略）；
- cleanup response 增加字段；旧客户端只读 deletedMarkLinks 仍可用；
- 释放被无主 link 占用的 provider 唯一键，可重新录入；
- 无 schema 变更。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 审计 | server spec：ghost provider link → media.orphanLinks 1；空库 0 |
| 清理 | confirm 后 deletedProviderLinks 1；再审计 0；有效 provider link 仍 1 |
| 确认 | `{}` → 400 |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |
