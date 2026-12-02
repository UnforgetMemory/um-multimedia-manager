# ADR-098: Web 首屏性能——记录视图按需加载 + 首屏预算独立度量

- **日期**: 2026-12-02
- **状态**: Accepted（RecordsView 改 `defineAsyncComponent`；首屏 raw **−22.4 KB** / gzip **−5.9 KB**；新增首屏预算）
- **前置**: ADR-038（Web 首屏性能约束）、ADR-062（记录视图拆壳）、ADR-094（记录会话状态）
- **范围**: `apps/web/src/App.vue`、`apps/web/tests/e2e/web-bundle-budget.spec.ts`

## 问题：预算只量「全部 chunk 之和」，量不到首屏

`web-bundle-budget.spec.ts` 原来把 `dist/assets` 下**所有** JS/CSS 相加，包含详情、对话框、
Gallery（dev-only）等懒加载 chunk。它无法回答「用户首屏到底下载多少」，也无法阻止
懒加载代码被重新推回入口。

实测（2026-12-02，改前）：

| 范围                        | raw          | gzip        |
| --------------------------- | ------------ | ----------- |
| 首屏（index.html 直接引用） | **306.0 KB** | **92.5 KB** |
| 全部 chunk                  | 366.3 KB     | 111.8 KB    |

记录视图是第二个 tab，却静态 import 在入口里，首屏也要解析它。

## 决策

1. `RecordsView` 改为 `defineAsyncComponent(() => import('./records/RecordsView.vue'))`；
2. 保留 `v-if="view === 'records'"`，会话状态由 ADR-094 的 store 保持；
3. 预算 spec 新增 `measureInitial()`：从 `dist/index.html` 的
   `script/modulepreload/stylesheet` 引用直接计算首屏资源，独立设置：
   - `initialJsGzip ≤ 78 KB`（当前 72.3 KB）；
   - `initialRaw ≤ 300 KB`（当前 283.6 KB）；
4. 原「全部 chunk」预算保留（120 KB gzip / 400 KB raw），防止懒加载 chunk 总量失控。

## 实测结果

| 指标            | 改前     | 改后         | 变化                                     |
| --------------- | -------- | ------------ | ---------------------------------------- |
| 首屏 raw        | 306.0 KB | **283.6 KB** | **−22.4 KB**                             |
| 首屏 gzip       | 92.5 KB  | **86.6 KB**  | **−5.9 KB**                              |
| 首屏 JS gzip    | 78.2 KB  | **72.3 KB**  | −5.9 KB                                  |
| 全部 chunk gzip | 111.8 KB | 114.9 KB     | +3.1 KB（多一个懒加载 chunk 的固定开销） |

总量略增、首屏明显下降：这是按需加载的正常交换。首屏更快，第二 tab 第一次点击才加载
RecordsView（约 20.6 KB raw / 7.1 KB gzip）。

## 测试与 bite

- 新增首屏预算用例（`web-bundle-budget.spec`）：3 passed；
- **bite**：把 RecordsView 改回静态 import → 首屏 raw 回到 306 KB，预算用例 **1 failed**；
  复原 → 3 passed；
- 相关 web e2e（records / motion-app / reflow）**15 passed**，覆盖记录 tab、视图切换与持久化。

## 验证

| 项                                                              | 结果            |
| --------------------------------------------------------------- | --------------- |
| `web:build` / budget spec                                       | ✅ 0 / 3 passed |
| 相关 web e2e                                                    | ✅ 15 passed    |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §69      |

## 边界

- 从电影 tab 第一次切记录时，异步 chunk 加载期间显示空内容/过渡，无骨架（RecordsView 本身有表格骨架）；
- 直接以 `view=records` 刷新时，异步加载完成后进入记录视图，e2e 已覆盖；
- Gallery 仍是 DEV-only + async，未受影响。
