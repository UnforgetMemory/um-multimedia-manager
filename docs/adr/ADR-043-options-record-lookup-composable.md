# ADR-043: Options 查询状态机收口——`useRecordLookup`（输入→识别→防抖查库）

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「响应式 composables」；输入 = 2026-11-25 只读 composable 审计 D4）
- **前置**: ADR-039（2-消费方提取规则、`useDebouncedQuery` 单一防抖源）
- **范围**: `entrypoints/options/use-record-lookup.ts`（新）+ `RatingTab.vue` / `LinkedTab.vue` 重接 + 相应测试

## 背景（实测）

1. **逐行重复 ~55 行 × 2**：RatingTab 与 LinkedTab 各自手写同一套状态机——`input` watch → `autoDetectPlatform`
   → 类型/片源/平台三个重查 watch → `useDebouncedQuery` → 「空输入清空 / 无效解析不查库 / 失败不冒充空结果」
   → onError 清空 + toast。差别只在**查库回调**（单条 `dbGet` vs 关联 `dbGetBulk`）。
2. **测试能力是源码文本锁**：SFC 在本 runner 无法编译，`options-query-feedback.spec` 只能断言两页签里
   字面出现 `useDebouncedQuery(` / `toast.error(...)`；状态机语义（无效输入 fail-closed、查过无记录 vs 没查、失败清空）
   无人直接验证。
3. **LinkedTab 没有点击级 e2e**（X83 审计：options 页多为 `page.evaluate` 注入），关联批量读路径从未被真实
   IndexedDB 端到端证明。

## 决策

### D1 唯一状态机 `useRecordLookup`

`apps/extension/src/entrypoints/options/use-record-lookup.ts`：

```ts
useRecordLookup<Result>({
  query: (target: { provider; type; providerId }) => Promise<Result | null>,
  onError: (error) => void,          // 页面各自决定可见通道（toast）
  delay?: number,                    // 测试覆盖防抖窗口
  initial?: { platform; domain; javSource },
}): { input, platform, domain, javSource, result, isQuerying, hasQueryed, parse, reset }
```

拥有：输入/平台/类型/片源 refs、`parseRecordInput` 解析、自动识别、三个重查 watch、防抖 + 在途重入守卫、
结果/已查/加载三态、失败清空。`query` 只收到 **parse 成功** 的 target（fail-closed 边界在 composable 内）。
位置：与 `record-input-parser` 同目录（options 入口的应用编排；分层守卫禁止 feature 反向依赖 app 层）。

### D2 语义与旧实现逐条等价

| 场景 | 行为 |
| --- | --- |
| 空白输入 | 结果/已查态清空，不查库、不自动识别 |
| 无效解析 | `query` **不得被调用**；不进入「已查无记录」空态（fail-closed） |
| 有效输入 | 自动识别平台/类型 → 防抖一次查库（先清旧结果与已查态） |
| 查库返回 null | `result=null`，`hasQueryed=true`（页面才能区分「查过没有」与「没查」） |
| 查库抛错 | `onError` 一次，结果/已查态清空，`isQuerying=false`（不冒充空结果） |
| 类型切换 | 输入非空且不在途 → 重查 |
| 片源切换 | 仅当平台为 `jav_ids` 且输入非空且不在途 → 重查 |
| 平台切换 | 输入非空且不在途 → 重查 |
| 保存路径 | `parse()` 与查询共用同一解析结果，避免二次解析漂移 |

### D3 页签只保留页面特有部分

- `LinkedTab`：`query` 回调保留「源记录 + linkedIds 按 store 分组 `dbGetBulk`」批量逻辑，返回
  `{source, linked}` 或 null；模板/文案/批量读语义零改动。
- `RatingTab`：`query` 回调只剩单条 `dbGet`；保存路径改用 composable 的 `parse()`；
  `parseResult` 计算属性继续驱动解析提示（现在只读共享解析）。
- 两页签的失败通道保持各自 `toast.error(t('common.loadFailed'), errorMessage(error))`（文案不迁移）。

### D4 测试升级（行为化）

- 新 spec `tests/unit/use-record-lookup.spec.ts`（9 例）：空白/无效/有效/无记录/抛错/清空/类型与片源切换
  （含非 jav 平台片源不触发）/jav 流程/`parse()` 一致性。bite 实证：删「错误时 reset」→ 2 红（composable +
  query-feedback 的 toast 用例），还原 15 绿。
- `options-query-feedback.spec` 从「源码字面锁」升级为「两页签委托 + 防抖/识别只在 composable 出现 +
  抛错查询经真实 `useRecordLookup` 落 toast」。
- `x95-options-tabs-interactions.spec` 新增 **2 个点击级 e2e**（LinkedTab 首个）：①空库查询落入
  「库中无记录」；②真实 `DB_PUT` 种子 + `linkedIds` → 源记录与关联记录都从 IndexedDB 读出（bulk 路径）。

### D5 刻意不做

- 不把查库回调（单条 vs 关联批量）也抽象进 composable：那是页面业务差异，合并会造参数化空抽象。
- 不把「哪些选择变化触发重查」做成配置项：两个消费方语义一致，无第二个实现。
- 不迁移 toast 文案/通道：失败的用户可见形式仍由页面决定。

## 影响与验证

| 项 | 结果 |
| --- | --- |
| 重复代码 | 两页签合计删除 ~110 行状态机（各自保留页面特有查询/模板） |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| 定向单测（use-record-lookup + options-query-feedback） | ✅ **15 passed** |
| bite 实证 | ✅ 删错误 reset → 2 红 → 还原 15 绿 |
| 扩展 e2e `x95`（含 2 个新 LinkedTab 用例） | ✅ **11 passed（17.6s）** |
| `test:unit` 全量 / 13 项静态门禁 / `build` | ✅ **3664 passed / 0 failed** / ALL PASS / exit 0 |

## 风险与剩余

1. composable 的 watchers 依赖组件 setup 生命周期（自动停止）；当前两个消费方都在 setup 调用，单测直接调用
   不自动 stop（测试进程短暂，可接受）。
2. 语义保存依赖 `useDebouncedQuery` 的在途重入守卫（未改动）；并发切换的极端时序仍由该层保证。
3. 失败通道仍是各页签 toast——若未来要统一错误文案/重试按钮，在页面层做，不污染 composable。
