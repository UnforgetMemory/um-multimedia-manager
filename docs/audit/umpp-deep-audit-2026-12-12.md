# umpp 报告 — 深度完整性审计（2026-12-12，round 22）

审计端点新增 `deep=1`，切换到 SQLite `integrity_check`；默认 quick_check 不变。Web 面板增加深度检查复选框，明确由用户触发。非法 deep 值 400，结果结构兼容。

验证：server audit spec quick/deep/非法参数；Web e2e 勾选「深度检查」后真实请求 `?deep=1` 并再次显示未发现问题；单元 3835、server 184、Web e2e 173、静态门禁/构建/bundle 通过。全部未提交。

## ⚠️ 状态: COMPLETED
