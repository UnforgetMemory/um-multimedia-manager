# umreview 报告 — 深度完整性审计（2026-12-12，round 22）

## 审查

- 默认审计仍 `quick_check`；只有 query `deep=1` 才跑 `integrity_check`，避免每次操作变慢。
- Zod enum 限制 0/1；`deep=2` 返回 400。
- UI 复选框用 `UiCheckbox`，复用既有 audit 按钮/结果面板；不会自动触发全库深检。
- 响应 schema 不变；不持久化审计结果。

验证：type-check、server audit 3/3、单元 3835、server 184、Web e2e 173、门禁/构建通过。暂无未修复严重问题；深检大库耗时是可接受的显式维护成本。全部未提交。
