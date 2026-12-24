# ADR-142 审计报告导出

- 状态：Accepted
- 日期：2026-12-14
- 依据：ADR-129/140（审计）、ADR-135/136（孤儿清理）

审计面板在取得审计结果后提供「导出报告」按钮，下载 `umm-audit-YYYY-MM-DD.json`，载荷为 `{exportedAt,audit}`。导出是客户端只读快照，不新增 server endpoint、不写库；按钮在尚未运行审计时禁用。使用原生 Blob/download，报告可留存或交给人工分析。

验证：warehouse e2e 运行深检后下载 JSON 并断言 schemaVersion/integrity；全回归 3835 单元、184 server、174 Web e2e、15 门禁/构建/bundle 通过。
