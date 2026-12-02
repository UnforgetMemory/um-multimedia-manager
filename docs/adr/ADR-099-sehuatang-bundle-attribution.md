# ADR-099: 色花堂注入层体积归因（201.3 → 197.0 KiB）与 CSS 外置的取舍

- **日期**: 2026-12-02
- **状态**: Accepted（剥离运行时 CSS 注释 **−4.3 KiB**；CSS 外置延后并记录理由）
- **前置**: ADR-084（体积棘轮）、ADR-086（Douban CSS 外置）、ADR-090（审查台账）
- **范围**: `apps/extension/src/scenario/sehuatang/styles.ts`、`apps/extension/scripts/check-bundle-budget.mjs`

## 归因（构建实验，逐项 stub 后测量）

`sehuatang-main.js` 基线 **201.3 KiB**，同一 IIFE 内包含全部页面编排：

| 移除项                                                | 结果      | 贡献         |
| ----------------------------------------------------- | --------- | ------------ |
| CSS 模板字符串（8 段）                                | 175.2 KiB | **26.1 KiB** |
| 列表页应用 `app.ts`                                   | 182.2 KiB | 19.1 KiB     |
| 搜索页应用 `app-search.ts`                            | 195.0 KiB | 6.3 KiB      |
| 首页应用 `app-home.ts`                                | 196.1 KiB | 5.2 KiB      |
| 其余（共享 domain/contracts/i18n/legacy 样式/运行时） | —         | ≈110 KiB     |

所有实验后均恢复原文件并重新构建（`restored: 201.3 KiB`）。

## 决策 1：CSS 外置（26.1 KiB）**暂不做**

技术上可行（与 Douban 同路线：复制到 publicDir + `web_accessible_resources` 资源 + WAR + 异步注入），但代价明确：

- `attachSehuatangOverlay()` 目前**同步**注入样式后才挂载内容；改异步会让首帧 loading 骨架多等一次 fetch；
- 4 个页面编排入口都要改 `await`，且失败时的降级语义（还原原页面）需要重写；
- 26.1 KiB 是 content script 的解析成本，不是网络抖动（本地扩展资源），收益小于改动风险。

按 ADR-084 的原则：先把**无风险的部分**做掉，把有架构代价的优化留在有明确预算压力时再做。

## 决策 2：剥离 CSS 模板内的注释（**已做**）

CSS 模板字符串会**原样**进入 bundle（不像 `.css?inline` 会被压缩），其中 4.3 KiB 是注释。

处理：删除模板内注释，章节说明保留在 TS JSDoc；文件头注明「运行时只发声明」。

| 指标                | 改前      | 改后                    |
| ------------------- | --------- | ----------------------- |
| `sehuatang-main.js` | 201.3 KiB | **197.0 KiB（−4.3）**   |
| 8 个内容脚本合计    | 1398 KiB  | **1393 KiB**            |
| `bundle:check` 基线 | 202 KiB   | **198 KiB**（棘轮收紧） |

### 验证

- `sehuatang-styles.spec` + `motion-discipline.spec`：**54 passed**；
- Sehuatang e2e（index/list/risk/chunked/live-locale/panels）：**15 passed**；
- **bite**：塞回 2 KiB 注释 → 构建 199.0 KiB → `bundle:check` **1 failed**（+1.0 KiB 超基线）；复原绿。

## 后续可选项

1. 若将来需要继续压缩：优先把 `app-home`/`app-search` 拆到独立 content script 入口
   （按 URL 精确 matches），避免列表页也加载它们（≈11.5 KiB）；
2. CSS 外置仍可作为需要时的第二步（26.1 KiB）；
3. 共享层（≈110 KiB）是 i18n 词典 + legacy 样式 + 运行时，需单独立项。
