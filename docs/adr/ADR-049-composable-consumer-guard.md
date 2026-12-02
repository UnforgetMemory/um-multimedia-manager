# ADR-049: composable 的「共享层 ≥2 消费方」守卫（ADR-039 的可执行化）

- **日期**: 2026-12-01
- **状态**: Accepted（把 ADR-039 的口径变成 `arch:check` 的一道门禁，并修掉实测出的唯一违规）
- **前置**: ADR-039（composable 提取纪律）、ADR-042（`useMeasuredElement` 只抽象触发时机）、ADR-043（`useRecordLookup`）
- **范围**: `apps/extension/scripts/check-architecture.cjs`（新增 H 段）、`apps/extension/src/entrypoints/options/use-debounced-query.ts`（从 `feature/composables/` 下沉）、相关 unit spec 与 AGENTS 约定

## 背景

ADR-039 写着「**≥2 个真实消费方才提取**」，但它一直只是文档口径——**没有任何门禁**。
于是共享层（`packages/web-ui/src/composables/`、`apps/extension/src/feature/composables/`、
`scenario` 下各级 `shared/composables/`）里出现只有一个消费方的 composable 时，全套 16 道门禁都不会响。

实测扫描（2026-12-01，全仓 `use-*.ts` × 非测试导入方）：

| 位置                                                                               | 消费方                                              | 结论                         |
| ---------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------- |
| `packages/web-ui/src/composables/use-measured-element.ts`                          | 4                                                   | ✅ 共享成立                  |
| `packages/web-ui/src/composables/use-overlay.ts`                                   | 6                                                   | ✅                           |
| `feature/composables/use-storage-mirror.ts`                                        | 3                                                   | ✅                           |
| `feature/composables/use-locale-sync.ts` / `use-platform-meta.ts` / `use-stats.ts` | 2 / 2 / 2                                           | ✅                           |
| **`feature/composables/use-debounced-query.ts`**                                   | **1**（`entrypoints/options/use-record-lookup.ts`） | ❌ 违规                      |
| `apps/web/src/movies/use-*.ts`（4 个）                                             | 1                                                   | ⚠️ 见 D2（尺寸泄压阀，允许） |

`use-debounced-query` 是唯一真违规：它是 `use-record-lookup` 的实现细节，却住在**共享层**。

## 决策

### D1 共享层判据：非测试导入方 ≥ 2

`arch:check` 新增 **H 段**：对共享层的每个 `use-*.ts`，统计**非测试**文件中形如
`from '…/use-foo'` 或 `import('…/use-foo')` 的导入方，< 2 即失败。

- **测试直连不算消费方**：测试是"证明"不是"复用"，把测试算进去恰好会掩盖被清理的那类情形。
  （`debounced-query.spec.ts` 确实直连该模块——这正是它此前"看起来有人用"的原因。）
- 统计独立于 `arch:check` 已有的 `files`（那是 extension-only 的文件集）：web-ui 原语库的消费者
  分散在 `packages/web-ui/src` 与 `apps/web/src`，复用那套边集会把他们算成 0。
- 共享层范围：`packages/web-ui/src/composables`、`apps/extension/src/feature/composables`、
  `scenario` 下各级 `shared/composables`（递归收集，当前共 10 个）。

### D2 应用/页面本地 composable **允许**单消费者（尺寸泄压阀）

`apps/web/src/movies/use-detail-selection.ts`、`use-media-client-filters.ts`、`use-media-deep-link.ts`、
`use-media-server-filters.ts` 各只有 `MoviesView.vue` 一个消费者，但它们是**尺寸上限的泄压阀**：

- `MoviesView.vue` 实测 **592 行**，`size:check` 上限 **600 行**——把 4 个 composable 内联回去必然破限；
- 拆分理由不是「复用」而是「内聚」（各自是一台状态机：详情选择 / 客户端筛选 / 深链 / 服务端筛选）。

因此 ADR-039 的规则按**层**重述：

| 层                                                                          | 判据                                                           | 守卫                          |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------- |
| 共享层（原语库 / feature/ / shared/）                                       | ≥2 个非测试导入方                                              | `arch:check` H 段（本 ADR）   |
| 应用/页面本地（`apps/web/src/movies/`、`scenario/**/pages/*/composables/`） | 允许 1 个消费者（内聚/尺寸），必须 `use-*.ts` 且与消费者同目录 | `naming:check` + `size:check` |

### D3 修掉唯一违规：`use-debounced-query` 下沉

`feature/composables/use-debounced-query.ts` → **`entrypoints/options/use-debounced-query.ts`**（与唯一消费者
`use-record-lookup.ts` 同目录，导入改为相对路径 `./use-debounced-query`）。

- 行为零变化（文件内容逐字未动）；只改位置与两条导入；
- `debounced-query.spec.ts` 的模块路径、`options-query-feedback.spec.ts` 的源码锁定路径同步更新；
- 反向可验证：把它放回共享层 → `arch:check` 立即红（见验证表）。

## 守卫与验证

| 项                                                                | 结果                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------- |
| `arch:check`                                                      | ✅ 新增行 `H. 已检查 10 个共享层 composable 的消费方数量` |
| bite ①：把 `use-debounced-query.ts` 复制回 `feature/composables/` | ✅ 红：`消费方不足（1）…（ADR-039/049）`                  |
| bite ②：新建零消费方 `use-nobody-uses-this.ts`                    | ✅ 红：`消费方不足（0）…`                                 |
| bite ③：删除临时文件后                                            | ✅ PASS（10 个共享层 composable）                         |
| 移动后 `type-check`（6 workspace）                                | ✅ exit 0                                                 |
| `debounced-query.spec.ts` + `options-query-feedback.spec.ts`      | ✅ 18 passed                                              |
| `naming:check` / `orphan:check`                                   | ✅ PASS / PASS（移动后仍有测试引用）                      |

## 风险与剩余

1. **判据是文本级**：`import { useFoo } from 'x'` 与 `import('…')` 都能识别，但 `export { useFoo } from './use-foo'`
   这类再导出会**多算**消费方（当前共享层零此类写法；真出现时它确实是"中间层"，多算也合理）。
2. 同文件内定义 + 使用（例如一个文件里用两次）不算两个消费方——判据是**文件级**，这是刻意的：
   同文件复用不构成抽象理由。
3. 应用层单消费者目前**不做**自动理由登记（D2 用文档 + 尺寸守卫兜底）；若将来这类文件增多到需要
   逐个说明，可加 `@single-consumer <reason>` 头注并要求守卫检查该标记。
