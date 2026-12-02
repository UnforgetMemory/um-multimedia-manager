# ADR-077: 令牌同值重复声明清零（18 处）+ 守卫

- **日期**: 2026-12-01
- **状态**: Accepted（`style.css` 删除 18 处同值重复声明；`ds:check` 新规则 + 自检 29→**31 例**）
- **前置**: ADR-054（排版刻度）、ADR-046 D1（密度阶梯）、ADR-076（同一轮「设计系统后门」清理的延续）
- **范围**: `apps/extension/src/libraries/styles/style.css`、`apps/extension/scripts/check-design-tokens.cjs`

## 背景

`style.css`（扩展 SPA 的样式入口，含 `@theme` + `@layer base` + `.dark`）里有两类**同值重复声明**：

| 组 | 处数 | 位置 | 后果 |
| --- | --- | --- | --- |
| `--breakpoint-xs … --breakpoint-8xl` | **12** | `@theme` 与 `@layer base` 各写一遍 | 改断点要记得「两处都改」；断点与主题无关，第二份纯属复制 |
| `--chart-2` / `--warning` / `--warning-on` / `--umm-color-surface` / `--umm-color-text-primary` / `--umm-color-text-secondary` | **6** | `:root` 与 `.dark` 都声明且值相同 | `.dark` 里「显式重复亮色值」没有语义收益——它既不翻转也不说明意图，只是让 diff 变长 |

这些重复**不改变任何计算值**（同选择器层叠下后者覆盖前者、且值相同），却把「单一事实源」变成了「两处事实源」。

## 决策

### D1 删除 18 处同值重复，保留首次声明

- `@layer base` 里的 12 个 `--breakpoint-*` 整块删除（连同注释），断点只保留 `@theme` 一份；
- `.dark` 块里的 6 个同值声明删除（值不同 = 真覆盖的其余声明原样保留）。

### D2 守卫：同文件内「同值重复声明」直接失败

`ds:check` 新增 `checkDuplicateTokenDeclarations`：

- 逐文件剥离注释后，收集 `--prop: value`；
- 同一 `--prop` 声明 ≥2 次**且值完全相同** → 失败，并在消息里点明「同值重复不改计算值」；
- **不同值放行**（主题覆盖、密度阶梯正是靠不同值实现——这是规则的关键边界，否则会把整个 `.dark` 块判死）。

当前：`custom properties: 0 same-value duplicates (160 declarations in 1 file)`。
自检 29 → **31 例**（不同值放行 / 同值两处被抓）。

### D3 刻意不做

- **不**把规则扩到全部 CSS（`movies.css`、`components/*.css`）：它们当前就有 0 处同值重复，
  等真出现时再扩；先让规则在「已清理干净」的文件上稳定运行。
- **不**改任何值或结构：本轮是纯删除，`ds:check` / `build` / 17 条 SPA e2e 全绿即证明计算值未变。
- **不**顺手把 `.dark` 里的「同值声明」改成注释说明：那只是把重复换成另一种噪声。

## 验证

| 项 | 结果 |
| --- | --- |
| 同值重复声明 | 18 → **0**（`style.css` 160 条声明全扫） |
| 自检 | 29 → **31 例** |
| bite | 在 `@layer base` 里加回一行 `--breakpoint-xs: 0px` → 点名 `声明了 2 次且值相同（0px）` |
| 括号平衡 | `{` 32 / `}` 32（删除整块后仍平衡） |
| `test:unit` / 18 门禁 / `gates:self-test` / `build` / `web:build` | ✅ 全绿 |
| 扩展 e2e（popup + options + 响应式） | ✅ **17 passed（40.3s）** |
| SPA 构建产物 | `webui-bridge-C-aiD1jQ.css` 84,689 B（未回退） |

## 风险与剩余

1. 规则只扫 `libraries/styles/style.css`（`SPA_TOKEN_FILES`）。其余 CSS 若要纳入，先跑一遍确认 0 违规再加。
2. 「同值重复」之外还有一类冗余：**同值但在不同媒体查询里**（例如某令牌在 4 个断点写同一个值）。
   本规则抓不到（它会看到 4 次同值 → 其实会被抓到，只是语义上是「合法的密度声明」）。
   **因此扩面时要注意**：若某文件确实需要在多档写同值（例如「本档不改」的显式声明），
   应改用「只写在变化的档位」的写法，而不是靠守卫豁免。
3. 断点令牌现在只有 `@theme` 一份；若将来要在 `.dark` 或媒体查询里改断点，先想清楚「断点不该随主题变化」这条前提。
