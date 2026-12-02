# ADR-113: 内容脚本词典去重（zh-HK 派生）+ 早期入口叶片化

- **日期**: 2026-12-02
- **状态**: Accepted（zh-HK 426 键 → zh-TW 基底 + 17 覆盖；early 不再打包 i18n；总 1382 → 1315 KiB）
- **前置**: ADR-099/103（体积归因）、ADR-084（体积棘轮）
- **范围**: `content/i18n/locales/zh-HK.ts`、`scripts/check-i18n.js`、
  `scenario/sehuatang/background.ts`、`entrypoints/content/handlers/sehuatang-controls.ts`、
  `entrypoints/sehuatang-early.content/index.ts`、`scripts/check-bundle-budget.mjs`、
  `tests/unit/content-locale-zh-hk.spec.ts`

## A. zh-HK 与 zh-TW 是同一份词典的 17 处差异

实测两文件 **426 个键完全一致**，仅 17 个值不同（用词差异：添加/新增、保存/儲存、
磁力鏈接/連結、喺/在 等）。此前整份复制，导致每个内容脚本多打包约 19 KiB。

修法：

```ts
import zhTW from './zh-TW';
const OVERRIDES = {/* 17 项 */};
export default { ...zhTW, ...OVERRIDES };
```

`check-i18n.js` 增加 **spread 基底解析**：识别 `import x from './base'` + `...x`，
递归合并基底键集；其他 locale 行为不变。

**bite**：临时跳过基底合并 → `❌ zh-HK: 16/419`、内容词典不对称 **1 failed**；
恢复后通过（419 keys / zh-HK 419/419）。

新增 `content-locale-zh-hk.spec`：键集一致（426）、只有登记 17 键允许不同、其余逐值相等。

## B. 早期入口不再经 barrel 拖入整张 i18n

`sehuatang-early` 只调用 `paintSehuatangBackground`，却从 `sehuatang-controls` barrel 导入；
barrel 同时导出依赖 `t()` 的构建器。zh-HK 改为派生后，Rollup 对 locales 的副作用分析变化，
early bundle 从 10.5 → 28.6 KiB（整张词典被保留）。

修法：

- 把 `paintSehuatangBackground` 移到 **零 i18n/Vue 依赖的叶片** `scenario/sehuatang/background.ts`；
- 早期入口直接 import 叶片；
- controls barrel 保留 `export { paintSehuatangBackground }` 兼容测试与既有消费方。

结果：early **28.6 → 9.8 KiB**，回到基线内；同时保留 zh-HK 去重收益。

## 体积结果

| 入口                 | 改前                 | 改后         | 变化                 |
| -------------------- | -------------------- | ------------ | -------------------- |
| `douban-main.js`     | 733.0 KiB            | **716.4**    | −16.6                |
| `content.js`         | 215.0                | **198.3**    | −16.7                |
| `sehuatang-main.js`  | 193.3                | **176.6**    | −16.7                |
| `douban-early.js`    | 85.0                 | **68.3**     | −16.7                |
| `sehuatang-early.js` | 28.6（曾超 11 基线） | **9.8**      | −18.8                |
| **8 入口合计**       | **1382 KiB**         | **1315 KiB** | **−67 KiB（−4.8%）** |

棘轮收紧：`douban-main 740→720`、`content 216→200`、`sehuatang-main 198→178`、
`douban-early 85→70`；`sehuatang-early` 维持 11 KiB（当前 9.8，任何 i18n 回流都会跳到 28+ 被抓）。

## 验证

| 项                                      | 结果                             |
| --------------------------------------- | -------------------------------- |
| `content-locale-zh-hk.spec` + controls  | ✅ 12 passed                     |
| Sehuatang e2e（6 specs）                | ✅ 15 passed（26.5s）            |
| 全量扩展 e2e                            | ✅ **321/321 passed（9.8m）**    |
| `type-check` / `build` / `bundle:check` | ✅ 通过 / 通过 / 1315 KiB 基线内 |

叶片化还让 `i18n-init-wiring.spec` 的 `UNINITIALIZED_GAPS`（sehuatang-early 曾因
经浮岛构建器间接消费 locale 被静态高估）自然清空；按守卫要求同步删除该基线项（15 passed）。

## 边界

- 新增内容词典键必须同时出现在 zh-TW 与 zh-HK（zh-HK 继承基底，`i18n:check` 强制）；
- 香港用词只改 `OVERRIDES`，不再复制整份词典；
- 叶片模块不引 i18n/Vue，未来 early 入口新增依赖也必须保持叶片化。
