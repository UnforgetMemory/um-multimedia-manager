# umreview 报告 — 审计报告导出（2026-12-14，round 25）

- 报告按钮仅在 audit 有结果时可用；不运行审计时 disabled。
- JSON 快照用 Blob/download，文件名含日期；不写 server/SQLite，不改变审计状态。
- e2e 真实下载并解析 report.audit；type-check/门禁/build 通过。
- Modern Web：原生 Blob 与 download 行为足够，不添加下载依赖；按钮保持可访问命名。

全部未提交。
