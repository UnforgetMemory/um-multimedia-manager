# umpp 报告 — 筛选降级与年份排序（2026-12-12，round 14）

> 目标继续：筛选选项在 facets 不可用时不再空、列表可按年份浏览。umreview 见 `docs/audit/umreview-facet-fallback-year-sort-2026-12-12.md`。**全部变更未提交**。

## 1. 问题定义

- dev mock 无 `/api/media/facets`，年份/题材面板会空；真实端点短时失败也会空。
- 列表排序只有 updated/title/rating，没有发行年份。

## 2. 工程规格

| 层 | 变更 | 依据 |
| --- | --- | --- |
| 降级 | `facet-fallbacks.ts`：年份去重倒序；题材 Top14 + 已选保留；**仅 facets 为空时** | ADR-132 D1 |
| 排序 | 契约/repo `sort=year`：`year IS NULL, year DESC, id ASC`；Web 选项「年份」 | D2 |
| UI | Dialog 接收 entries；facets 优先，空时 entries 兜底；主包不增 | D1 |
| 测试 | fallback 2 例；server sort=year；现有年份/题材 e2e | 行为变更 |

## 3. 变更文件

- `packages/contracts/src/api-media.ts`、`packages/database/src/media-repository.ts`
- `apps/web/src/movies/{facet-fallbacks.ts,MediaFilterDialog.vue,MediaFilters*,use-media-filters.ts,mock.ts}`、三语
- 测试：`web-facet-fallbacks.spec.ts`、`server-api-media-facets.spec.ts`、`web-media-filters.spec.ts`
- 文档：ADR-132、AGENTS、CHANGELOG、QUALITY

## 4. 验证

| 项 | 证据 |
| --- | --- |
| fallback | 年份 2023/2014 去重倒序；题材 Top14 + 已选 count0/空串 |
| sort=year | server 2023/2019/2014 |
| 面板 | 年份/题材 e2e 仍绿 |
| 全量 | 单元 **3834/3834**；server **184/184**；Web e2e **170/170**；构建/bundle/15 门禁绿 |

## 5. 风险与剩余

- dev fallback 只覆盖已加载 entries；跨页长尾仍不可见（dev 可接受）。
- facets 正常时仍全库口径，不退回局部。
- 年份区间仍无；当前 exact + sort。
- `sort=year` 未知年份排最后。

## 6. 提交状态

未提交。

## ⚠️ 状态: COMPLETED
