# umreview — 平台过滤 HTTP 契约（2026-12-15，round 32）

- server API spec 直接覆盖 `platform=tmdb` 命中 2、`platform+kind` 交集 2、`platform=imdb` 空结果。
- 这固定了 query schema、application、repository provider-link EXISTS 的全链路口径。
- 定向 2/2；全量 unit 3835、server 184、Web e2e 174、15 门禁/build/bundle 通过。全部未提交。
