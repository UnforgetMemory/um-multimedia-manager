# umpp 报告 — 题材分布下钻（2026-12-12，round 21）

数据仓库题材 Top10 支持点击下钻：题材行使用 `UiButton`，App 一次性保存 genre preset，电影墙用既有 `genres` 服务端过滤后消费 preset。题材空态不显示按钮，当前只做单题材下钻。

验证：题材 e2e 新增「科幻」测试片 → 单卡；单元 3835、server 184、Web e2e 173，门禁/构建/bundle 通过。全部未提交。

## ⚠️ 状态: COMPLETED
