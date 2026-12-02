# ADR-055: 活文档的路径守卫（docs/DESIGN_GUIDE 等）与 14 处死指针清理

- **日期**: 2026-12-01
- **状态**: Accepted（`doc:check` 覆盖面从「源码注释」扩到「活文档」；修掉 14 处迁移前路径）
- **前置**: ADR-026 回访波（事实源指针守卫）、ADR-054（文档 vs 门禁的反向指导教训）
- **范围**: `apps/extension/scripts/check-doc-paths.cjs`、`docs/DESIGN_GUIDE.md`、`docs/architecture/extension-ui-webui-migration.md`、`packages/web-ui/README.md`、`AGENTS.md`

## 背景

`doc:check` 一直在守「源码/测试/包注释里写出的仓库根相对指针必须存在」，但它**刻意跳过了 `docs/`**：

> `docs/` 下的 ADR/审计不扫描：历史决策文档按当时路径书写属正确。

这条豁免对 **ADR 与审计**是对的（它们是历史记录），却把**活文档**一起豁免了。实测（2026-12-01）：

| 文档                                                | 死指针 | 例子                                                                                                                                              |
| --------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/DESIGN_GUIDE.md`                              | 13 处  | `src/content/douban/styles/`、`src/libraries/styles/style.css`、`scripts/check-design-tokens.cjs`、`tests/unit/web/template-consistency.spec.ts`… |
| `docs/architecture/extension-ui-webui-migration.md` | 1 处   | `apps/extension/src/libraries/styles/webui.css`（该文件已并入 `webui-bridge.css` / `webui-shadow.css`）                                           |
| `packages/web-ui/README.md`                         | 1 处   | 同上（`webui.css`）                                                                                                                               |

全部是 **monorepo 迁移（2026-10-09 W3）前的路径**。读者（尤其新加入的 agent）照 `DESIGN_GUIDE` 找
`src/content/douban/css-composer.ts` 会**找不到任何文件**——这类文档比没有文档更糟。

同轮还发现一处**计数漂移**：`DESIGN_GUIDE` §2 写「内置 33 组角色对断言」，而 `ds:check` 现在是 **84 组**
（ADR-036/037/040 扩面的累积结果）。

## 决策

### D1 `doc:check` 增加「活文档」扫描（ADR/审计仍豁免）

新增 `LIVING_DOCS`：`AGENTS.md`、`docs/DESIGN_GUIDE.md`、`docs/local-stack-guide.md`、
`docs/architecture/*.md`、`packages/web-ui/{README,QUALITY}.md`。

- **多基准解析**：文档里的 `src/…` 可能相对仓库根、`apps/extension`、包根（`packages/<pkg>/`）或文档自身
  目录，逐个基准尝试；命中即通过。这条是为了避免「包文档里的 `src/index.ts` 被误判」。
- **仍排除 ADR 与审计**：它们的职责就是记录当时的路径；扫它们只会制造噪声。
- 自检 6 → **10 例**（新增：活文档 app 相对指针零误报 / 活文档死指针被抓到 / 包文档包内相对零误报 /
  活文档 packages 死指针被抓到），并纳入 `gates:self-test`。

### D2 修掉 14 处死指针 + 1 处计数

- `DESIGN_GUIDE`：`src/…` → `apps/extension/src/…`、`scripts/…` → `apps/extension/scripts/…`、
  `tests/…` → `apps/extension/tests/…`（13 处）；「33 组角色对」→ **84 组**并注明「以 `ds:check` 输出为准」。
- 架构文档与 `packages/web-ui/README.md`：`webui.css` → `webui-bridge.css`（并注明 Shadow DOM 侧是
  `webui-shadow.css`）。
- `DESIGN_GUIDE` §10（组件重复实现审计）加**历史快照**标注：那是 2026-10 的越界审计，数量与文件位置已变
  （5 套徽章/按钮/卡片多数已并入 iOS 语义层 + `web-ui` 原语），保留是为了解释「为什么有这些约束」。

### D3 刻意不做

- **不**把 ADR/审计纳入扫描：它们是时间点快照，按当时路径书写正确，强行改会造成「历史被改写」的假象。
- **不**在本轮逐个复核 §10 的每一行表格（组件重复实现的历史清单）：它已标注为快照，且活文档指针
  由 D1 守住；数量核对属于「组件库台账」（`packages/web-ui/QUALITY.md`）的职责。
- **不**给活文档加「禁止出现 `src/` 前缀」之类的正则禁令：monorepo 里 `apps/extension/src/...` 是合法写法，
  禁令会误伤；存在性校验才是准确判据。

## 与既有守卫的分工（避免叠床架屋）

| 守卫                                       | 守什么                                  | 证据                             |
| ------------------------------------------ | --------------------------------------- | -------------------------------- |
| `doc:check`                                | 源码注释 + **活文档**里的路径**存在性** | 124 处源码指针 + 83 处活文档指针 |
| `ds:check`                                 | 令牌/字号/密度档/排版                   | 84 对比度 + 4 条排版规则         |
| `template-consistency` / `repo-invariants` | 文档里的**数字**（探针计数四源一致）    | README/QUALITY/AGENTS/ci         |

## 风险与剩余

1. 活文档扫描只认反引号包裹的路径（`` `src/…` ``）。代码围栏里的裸路径、以及 `…` 省略写法仍可能漂移；
   当前 `DESIGN_GUIDE` 的代码围栏里没有路径型内容（已核查），但将来若加，需要扩正则。
2. `33 → 84` 这类**数字**漂移不在 `doc:check` 覆盖范围（只有探针计数有四源守卫）。已用「以命令输出为准」
   的措辞降低误导，但根治要靠「数字也进守卫」——成本高、收益分散，暂不立项。
3. `docs/architecture/*.md` 新增文件会被自动纳入扫描；如果某篇是「历史方案记录」，应改放 `docs/adr/` 或
   在文件名上明确（当前无此情况）。
