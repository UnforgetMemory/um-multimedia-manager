# umreview 报告 — 全库平台 facets（2026-12-15，round 30）

- `MediaFacetsResponse.platforms` 为附加字段，server SQLite 聚合 `media_provider_link`，按 kind 收窄；unit 断言 all=tmdb2/douban1、movie=tmdb2。
- Web composable 使用全库 platforms，API 失败时 fallback entries；平台 selector/chip 保持 accessible UiSelect/UiChip。
- 不新增 migration；兼容旧消费者。
- 定向 facets/composable 4/4，unit 3835、server 184、Web 174、门禁/build/bundle 通过。全部未提交。
