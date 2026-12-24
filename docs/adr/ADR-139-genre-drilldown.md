# ADR-139 题材分布下钻

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-137（年份下钻）、ADR-138（评分下钻）、ADR-127/128（题材 facets）

数据仓库题材 Top10 行改为 `UiButton`。点击题材后经 `WarehouseView → App → MoviesView` 一次性设置单选 `genres` preset；MoviesView 消费后清空 preset，重复点击可再次触发。复用既有 `/api/media?genres=` OR 语义，不新增 API/schema。题材缺失/空态仍保持只读空态；本轮只支持单题材下钻，复杂多题材集合留待后续。

验证：warehouse e2e 新增「科幻」题材测试片 → 电影墙单卡；单元 **3835/3835**、server **184/184**、Web e2e **173/173**、15 门禁/构建/bundle 全绿。首屏 raw 预算因 preset wiring 由 288→289 KiB，仍在性能设计硬上限内。
