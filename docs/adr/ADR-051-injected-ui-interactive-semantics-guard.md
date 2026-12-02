# ADR-051: 注入界面的交互语义门禁（E3）与 e2e 全量纪律

- **日期**: 2026-12-01
- **状态**: Accepted（承接 ADR-050 的发现：把「形状漂移」的一半挡在写代码时，另一半写进纪律）
- **前置**: ADR-050（e2e 全量巡检 / 6 条长红）、ADR-026 D8（门禁清单）、ADR-049（`arch:check` H 段先例）
- **范围**: `apps/extension/scripts/check-architecture.cjs`（新增 E3 段）、`AGENTS.md`（e2e 现实与纪律）

## 背景

ADR-050 修掉 6 条「锁形状」的长红时，根因是**可点元素从 `div`/`span` + click handler 改成了真
`<a>`/`<button>`**（a11y 正确），而用例没跟上。当时只做了两件事：改用例、把 3 条形状契约塞进 CI 冒烟。

剩下两半没人管：

1. **写代码这一半**：谁再写一个裸 `<div @click>`，门禁不会响（下一轮同样会漂，只是漂到别处）；
2. **验证节奏这一半**：什么时候必须跑 9 分钟的扩展 e2e 全量，只在 ADR 里说过，AGENTS 没有。

## 决策

### D1 `arch:check` 新增 E3：注入界面的交互语义

规则：`src/entrypoints/content/**` 与 `src/scenario/**` 的 `.vue`/`.ts` 里，`<div>` / `<span>` 起始标签
若带 `@click` / `onclick` / `addEventListener('click'`，**必须同时有 `role` 与 `tabindex`**（或改用
`<a>`/`<button>`）；否则失败并给出 `file:line`。

- 属性区按**起始标签**截取（引号内的 `>` 不截断），不是「后 N 行」——多行属性也判得准；
- 判据只认 `role` + `tabindex` **两者都有**：只写一个仍是「屏幕阅读器无角色」或「键盘不可达」；
- **零基线棘轮**：当前 298 个注入界面文件里，裸挂 click 的 div/span = **0**，所以任何新增都是净增风险，
  没有历史欠账需要豁免。

### D2 AGENTS 记录 e2e 现实与纪律（口径与 CI 对齐）

```
扩展 e2e 全量 = 74 specs / 317 用例 / ≈9 分钟（headed Chromium + 真构建）
CI 冒烟 = 4 条（x115 真 server 全环 + x44/x65/x94 形状契约）/ 11 用例 / 23.2s
纪律：改 DOM 形状或 a11y 语义（div/span → a/button、改选择器、改 role/tabindex）必须本地跑一次全量
```

写进 AGENTS「质量门禁」段而不是只留 ADR：这是**每次改代码都要看的地方**。

### D3 本轮同时做了仓库级全量复跑（跨套件证据）

改完 E3 与文档后，一次性跑完所有套件（不是分波）：

| 套件                                    | 结果                              |
| --------------------------------------- | --------------------------------- |
| `type-check`（6 workspace）             | ✅ exit 0                         |
| `test:unit`                             | ✅ **3708 passed**                |
| 14 项静态门禁                           | ✅ ALL PASS（含新 E3、H）         |
| `build`（chrome+firefox） / `web:build` | ✅ exit 0 / exit 0                |
| `web:e2e`                               | ✅ **156 passed（8.0m）**         |
| `web:probes`                            | ✅ **22/22、1072 断言（217.8s）** |
| 扩展 e2e 全量（上一轮，同一棵树）       | ✅ **317 passed（8.9m）**         |

### D4 刻意不做

- **不**把 E3 扩到 `apps/web` / `packages/web-ui`：那里是 SPA/原语，`@click` on `div` 由 Vue 组件契约与
  `web-ui-axe` 覆盖，且 `<div @click>` 在受控组件里可能是合法容器（如拖拽把手 + 显式键盘处理）。
- **不**要求 `keydown`：E3 只判「语义与可达性」，键盘处理是否完成由 e2e（x94 的 Enter 用例）证明。
- **不**把全量 e2e 塞进 CI（ADR-050 D2 的结论不变）：headed + 9 分钟对 PR 反馈太慢。

## 风险与剩余

1. E3 是**文本级**：`h('div', { onClick })` 这类渲染函数写法不会被抓（当前注入界面零此类写法；
   真出现时应在渲染函数层加同一判断）。
2. 白名单机制刻意没做：需要「div + click 但没有 role/tabindex」的合法场景，应当改用 `<a>`/`<button>`
   或在 ADR 里追加规则，而不是逐个加例外。
3. 「形状波次跑全量」仍是**纪律**（AGENTS），不是机器强制；第二次出现同类长红时，应升级为钩子/PR 模板检查。
