# ADR-114: 豆瓣 early 壳只带 31×4 条首帧字幕（68.3 → 21.2 KiB）

- **日期**: 2026-12-02
- **状态**: Accepted（early 不再引入完整 content i18n；8 入口 1315 → 1268 KiB）
- **前置**: ADR-113（early 叶片化）、ADR-041/034（内容 i18n 与首帧约束）
- **范围**: `scenario/douban/early.ts`、`entrypoints/content/i18n/early-subtitles.ts`、
  `libraries/utils/early-locale.ts`、`scenario/sehuatang/constants.ts`、
  `tests/unit/{early-subtitles,i18n-init-wiring}.spec.ts`、`scripts/check-bundle-budget.mjs`

## 问题

`douban-early`（document_start）只需要 **一个 loading 副标题**，却 import 了完整
`content/i18n`：**426 键 × 4 语言** 全部进入 early bundle。ADR-113 之后实测 **68.3 KiB**，
其中约 59 KiB 是词典；首帧只为显示一行字。

## 修法

1. 生成 `early-subtitles.ts`：只含 `douban.loading.*` **31 键 × 4 语言**（zh-HK 沿用 zh-TW
   的 31 条，17 处 zh-HK 用词差异都不在 loading 键）；
2. 抽出零依赖 `libraries/utils/early-locale.ts`（localStorage → navigator.language），
   Douban 与 Sehuatang early 共用；
3. `early.ts` 用 `resolveEarlyLocale()` + `subtitleFor()` 同步定调；异步存储升级改用
   `chrome.storage.local.get('language')`，只更新 `.ov-subtitle` 文本节点；
4. early 直接 import `overlay/create-overlay` 叶片，绕开 `overlay` barrel 里的
   `mount-failure`（它消费 `t()`，会把完整 i18n 重新拖回图内）。

## 守卫

- `early-subtitles.spec`：31 键 × 4 语言逐键逐值等于完整词典；early 源码不得再 import
  `@/entrypoints/content/i18n`；`LANGUAGE_STORAGE_KEY === STORAGE_KEYS.LANGUAGE`；
- `i18n-init-wiring.spec`：douban-early 的“消费完整 locale”基线清空；渲染入口下限从 4
  调到 3（early 已退出完整 i18n 消费），并断言 early 不再 `initI18nSync()`。

## 体积

| 入口              | 改前         | 改后         | 变化                 |
| ----------------- | ------------ | ------------ | -------------------- |
| `douban-early.js` | 68.3 KiB     | **21.2**     | **−47.1**            |
| **8 入口合计**    | **1315 KiB** | **1268 KiB** | **−47 KiB（−3.6%）** |

early 基线从 70 → **20 KiB**。

## 验证

| 项                                      | 结果                             |
| --------------------------------------- | -------------------------------- |
| early-subtitles + i18n-init-wiring      | ✅ 17 passed                     |
| `test:unit`                             | ✅ **3774 passed**               |
| Douban 语言/早期启动 e2e（6 specs）     | ✅ 26 passed（42.1s）            |
| 全量扩展 e2e                            | ✅ **321/321 passed（9.6m）**    |
| `type-check` / `build` / `bundle:check` | ✅ 通过 / 通过 / 1266 KiB 基线内 |

## 边界

- 字幕表放在 `entrypoints/content/i18n/`（locale 数据区），避开 `scenario/douban` 的裸中文棘轮；

- zh-HK 的 17 处用词差异都不在 loading 键，因此直接复用 zh-TW 表（表格对象别名），不再复制 31 条；
- 31 条字幕是**首帧文案**，不是通用词典；新增 `douban.loading.*` 键必须同时更新
  `early-subtitles.ts`（守卫会红）；
- 其余 395 个键只在 document_idle 的完整 i18n 中使用；
- 异步存储读取失败时保留同步解析的副本，不阻塞首帧。
