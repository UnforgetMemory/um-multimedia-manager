# umpp 报告 — provider 孤儿关联审计/清理（2026-12-12，round 18）

> 目标继续：补齐 ADR-135 未覆盖的 `media_provider_link` 无主行。umreview 见 `docs/audit/umreview-provider-orphan-links-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

`media_provider_link.mediaId` 指向不存在 media 时：审计不统计、UI 无法清理，并占用 `(platform, providerId)` 唯一键，阻止同一标识重新录入。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 契约 | audit.media.orphanLinks；cleanup 响应 deletedProviderLinks | ADR-136 D1/D2 |
| 审计 | NOT EXISTS 统计 provider 无主行 | D1 |
| 清理 | 同一事务先删 mark_links 再删 provider links；任一 >0 事件 | D2 |
| UI | 问题计数/媒体行/确认 hint/toast 合计 | D3 |
| 测试 | ghost provider + ghost mark → 各 1；清理后 0；有效 link 保留 | 行为变更 |

## 3. 变更文件

- contracts `api-warehouse.ts`；server `warehouse/audit.ts`、`routes/warehouse.ts`
- Web `WarehouseAudit.vue`、`locales.ts`
- `server-api-warehouse-audit.spec.ts`
- 文档 ADR-136、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| 审计 | 空库 media.orphanLinks 0；ghost link → 1 |
| 清理 | confirm → deletedMarkLinks1/deletedProviderLinks1；审计 0；有效 provider link 仍 1 |
| 确认 | `{}` → 400 |
| 回归 | 单元 **3835/3835**；server **184/184**；Web e2e **170/170**；15 门禁/构建/bundle 绿 |

## 5. 风险与剩余

- 只清无主行；不处理缺标题/缺 link/越界。
- 删除不可撤销（无主行无有效引用）。
- 审计仍 quick_check，不深扫。
- 旧 cleanup 客户端只读 deletedMarkLinks 仍兼容。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
