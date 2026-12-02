# ADR-080: 密度阶梯的运行时证明（X136）+ JS 侧断点禁令

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `x136-options-density-ladder.spec.ts` 2 用例；`ds:check` 新规则 + 自检 31→**33 例**）
- **前置**: ADR-046 D1（密度阶梯）、ADR-054（固定排版刻度）、ADR-070（组件禁用视口断点）、ADR-076（`--ui-shell-max`）
- **范围**: `apps/extension/tests/e2e/x136-options-density-ladder.spec.ts`、`apps/extension/scripts/check-design-tokens.cjs`、`packages/web-ui/QUALITY.md`、`AGENTS.md`

## 背景：一个只有静态证据的设计决策

ADR-046/054 把排版做成「4 档密度阶梯」（1920 / 2560 / 3200 三处断点上移），ADR-076 又把壳宽收成
`--ui-shell-max`。但这些**只在 CSS 里声明过**：没有任何测试证明浏览器真的在这三档上切了值。

静态门禁（`ds:check`）只读源码字符串——令牌写错档、媒体查询单位写成 `max-width` 的重复之外的形式、
壳宽被 Tailwind 类名顺序盖掉，它全都看不出来。这正是「ADR 写了、门禁绿了、行为不对」的典型缝隙。

## 决策

### D1 X136：读**计算值**，不读源码

四个视口跨三档，每档读三类值并交叉验证：

| 断言                                   | 读法                              | 防的是什么                                                   |
| -------------------------------------- | --------------------------------- | ------------------------------------------------------------ |
| `--ui-shell-max` 令牌                  | `getPropertyValue`                | 某档漏写/写错值                                              |
| `main` 的 computed `max-width`         | `getComputedStyle(main).maxWidth` | **令牌声明了但没被消费**（类名顺序、`width` vs `max-width`） |
| `text-ui-body` 的 computed `font-size` | `getComputedStyle(el).fontSize`   | 排版阶梯没生效（`--ui-font-size-body` 未被角色类消费）       |

视口 → 期望：1600→1920/14 · 2000→2240/16 · 2700→2560/18 · 3300→2880/20。
第一档同时验证「**不得越档**」：1600 宽必须是 1920 壳宽。

### D2 窄屏哨兵：`max-width` 语义

第二个用例把视口压到 320：`main` 必须由 `w-full` 兜住（宽度 > 280px、无横向溢出），
但 `max-width` 仍应是令牌值 1920px。这防的是「令牌写成 `width` 而不是 `max-width`」——
这类错法在宽屏下完全看不出来。

### D3 `ds:check` 新增「JS 侧断点禁令」

既然布局响应式由 CSS 拥有（ADR-026 13 档断点 + ADR-070 容器查询），JS 里就不该再出现断点判定：

| 禁止                                              | 理由                                            |
| ------------------------------------------------- | ----------------------------------------------- |
| `innerWidth/innerHeight` 与 ≥320 的数字字面量比较 | 断点搬进运行时；JSDOM/SSR 下 `innerWidth === 0` |
| `matchMedia('(min-width: …)')` / `(max-width: …)` | 布局断点判定应在 CSS                            |

**允许**：几何计算（`rect.left > globalThis.innerWidth`，右侧非字面量）、媒体特性查询
（`prefers-color-scheme / -reduced-motion / -contrast`）。当前扫描：**0 处违规**（32767 行）。

自检 31 → **33 例**。

## 验证

| 项                                                                       | 结果                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| X136（真实扩展 + 真构建产物）                                            | ✅ **2 passed（3.2s）**                                    |
| bite：把第二档壳宽改成 2000px                                            | ✅ 失败于 `第二档（1920–2559） 的 --ui-shell-max`          |
| 自检                                                                     | 31 → **33 例**                                             |
| bite：`Select.vue` 加 `innerWidth < 768`                                 | ✅ `视口字面量断点（window.innerWidth < 768）`             |
| bite：`Select.vue` 加 `matchMedia('(min-width: 1024px)')`                | ✅ `JS 里的 (min                                           | max)-width 媒体查询` |
| `repo-invariants`                                                        | ✅ 5 passed（e2e 规格登记未漂）                            |
| `test:unit` / 18 门禁 / `gates:self-test` / `build` / `web:build` / 探针 | ✅ 3743 / 全绿 / 10 对 / 0 / 0 / 28 探针 1085 断言对账通过 |

## 风险与剩余

1. X136 只在 Options 首屏验证。Popup 与 Web 管理界面**没有**同类运行时证明——若它们的壳宽/排版另走一套值，
   这条 spec 抓不到。补法同构，但要有第二套期望值。
2. `text-ui-body` 的选择器用 `[class~="text-ui-body"]` 精确匹配（`class*=…` 会先命中 `text-ui-body-sm`）。
   OverviewTab 是异步组件，壳的 `main` 可见不代表正文已挂载；spec 先等待
   `[class~="text-ui-body"]` 可见再测量。若将来首屏没有该角色类，字号断言会失败（不会跳过），
   因此**新增首屏区块时不要移除唯一的 `text-ui-body`**。
3. 断点禁令只扫 `.vue/.ts`；`.mjs` 探针与 `.cjs` 脚本里量视口是合法的（它们本就是测量代码）。
