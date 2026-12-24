# ADR-120 Web 视图级词典：按需 chunk 注册（首屏预算棘轮下的 i18n 扩展）

- 状态：Accepted
- 日期：2026-12-12
- 依据：ADR-041（web 轻量 i18n 运行时）、ADR-111（web 首屏预算棘轮）、ADR-118/119（数据仓库视图）
- 范围：`apps/web/src/i18n.ts`、`apps/web/src/warehouse/locales.ts`、`apps/web/src/locales/*`

## 背景

ADR-118/119 给 web 增加了「数据仓库」按需视图，需要约 60 个三语文案键（概览/分布/检索/事件/错误态）。
第一版把它们放进主词典 `apps/web/src/locales/{zh-CN,zh-TW,en}.ts`，结果：

- `web:build` 首屏 JS gzip 74.8 KiB，越过 ADR-111 的 74.0 KiB 棘轮（`web-bundle-budget.spec` 实测失败）；
- 但数据仓库 chunk 本身是 `defineAsyncComponent` 按需加载的——为「永不首屏显示」的视图文案让所有用户付费。

ADR-111 明确预算只紧不松，禁止为通过测试放宽；削减文案会牺牲空态/错误态的可解释性。因此需要让**词典也按视图分片**。

## 决策

### D1 视图 chunk 自带词典，加载时注册

`apps/web/src/i18n.ts` 新增：

```ts
export function registerMessages(extra: Record<WebLocale, Record<string, string>>): void {
  for (const target of LOCALES) Object.assign(MESSAGES[target], extra[target]);
}
```

数据仓库的词典搬到 `apps/web/src/warehouse/locales.ts`（纯导出 `WAREHOUSE_MESSAGES`），
由 `WarehouseView.vue` 的 setup 在首帧渲染前调用 `registerMessages(WAREHOUSE_MESSAGES)`。
运行时 `t()` 仍读同一张扁平表，插值/复数/回退语义零改动。

### D2 键命名与守卫

- 视图键统一 `<view>.` 前缀（如 `warehouse.*`），**不得与主词典撞键**（测试直接断言 `MESSAGES[locale][key] === undefined`）；
- 三语键集严格一致、en 纯 ASCII、中文无复数管道——独立 spec（`web-warehouse-locales.spec`）与主词典守卫同口径；
- `registerMessages` 幂等（重复挂载不会重复键）；spec 注册探针键后**必须清理**，避免 worker 内泄漏；
- 主词典只保留壳层共享键：`nav.warehouse`（顶栏导航与 `index.html` 首帧标题字典都需要）。

### D3 不采纳的替代

| 方案 | 否决理由 |
| --- | --- |
| 放宽 74 KiB 预算 | ADR-111 的棘轮语义被破坏；预算存在的意义就是挡住这类「顺手长胖」 |
| 精简/删除文案 | 牺牲空态与错误态的可解释性，把成本转给用户 |
| 把词典拆成独立 JSON 动态 import，再按 locale 懒加载 | 需要三语同时可见的当前界面语言切换；网络往返 + 失败态反而更复杂 |
| 用 CSS `content` / 硬编码文案 | 破坏三语与 i18n 事实源（ADR-041） |

## 影响

- 首屏主词典体积回到视图新增前；仓库文案随仓库 chunk（约 +9 KiB raw / +3 KiB gzip）只在进入该视图时下载。
- 新增视图的文案必须自带 `locales.ts` 并补键集守卫；**禁止**把按需视图文案塞回主词典（否则预算会再次报警）。
- 现有三语切换、`<html lang>`、首帧标题字典行为不变（e2e 已验证英文界面整页切换）。

## 验证（2026-12-12）

| 项 | 证据 |
| --- | --- |
| 首屏预算 | `web-bundle-budget.spec` 3/3 绿：首屏 gzip 73.7 KiB ≤ 74.0 KiB |
| 仓库词典 | `web-warehouse-locales.spec` 4/4：键集/ASCII/无管道/占位符/注册幂等与清理 |
| 三语渲染 | `web-warehouse.spec` 全链路用例切 en → 标题 `Data Warehouse`、`document.title` 同步 |
| 视图文案可见 | 同 e2e 断言统计卡、分布、检索、事件与空态文案 |
