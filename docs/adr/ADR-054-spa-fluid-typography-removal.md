# ADR-054: 删除 SPA 最后一批流式字号（含文档纠偏与 SPA 层字号门禁）

- **日期**: 2026-12-01
- **状态**: Accepted（扩展 SPA CSS 产物 −1,869 B；设计语言在「字号」这条轴上真正统一）
- **前置**: ADR-033（iOS 角色刻度）、ADR-034 D3（douban 流体字号清零）、ADR-037（legacy 并入 iOS）、ADR-046（密度档完备性 + web 排版令牌化）
- **范围**: `apps/extension/src/libraries/styles/style.css`、`apps/extension/scripts/check-design-tokens.cjs`（§5 新守卫）、`docs/DESIGN_GUIDE.md` §3、`apps/extension/tests/unit/web/typography-contract.spec.ts`（注释）

## 背景

到本轮为止，「禁止流式字号」已经在三处落地：douban 浮层（ADR-034 D3 清零）、legacy 注入层（ADR-037）、
web/web-ui（ADR-046：密度档 + `text-ui-*`）。**唯一没被覆盖的是扩展 SPA（popup / options）**：

`apps/extension/src/libraries/styles/style.css` 的 `:root` 里还留着 7 组流式令牌：

```css
--umm-font-display-size: clamp(2rem, 1.5rem + 1.5vw, 4rem);   /* 32 → 64px */
--umm-font-h1-size:      clamp(1.25rem, 1rem + .75vw, 2.25rem);
--umm-font-body-size:    clamp(.875rem, .75rem + .375vw, 1.25rem);
--umm-font-caption-size: clamp(.75rem, .625rem + .375vw, 1rem); /* 12 → 16px */
…（另有 h2/h3/mono 与 21 个 weight/line-height 伴生令牌）
```

它们的唯一消费者是同一文件里的 7 个工具类 `.umm-font-{display,h1,h2,h3,body,caption,mono}`；
而 SPA 模板早已迁到 `text-ui-*` 角色类（`typography-contract.spec.ts` 从 2026-11 起就在禁旧 clamp 类）。

**实测引用为 0**：

- 全仓 `class="…umm-font-…"` 命中 **0**（`.ts` 里也没有动态拼接）；
- 21 个 `--umm-font-*-{size,weight,line-height}` 令牌在 `style.css` 之外引用 **0**；
- douban 浮层用的是**另一套同名族的固定 px 令牌**（`breakpoints.css`：12/13/14/16/20/24），与本文件无关。

也就是说：这批令牌与工具类是**纯死代码**，同时又是「流式字号」在仓内最后的落点，也是
`DESIGN_GUIDE.md` §3 那段过时文档的源头。

## 决策

### D1 删除死代码（令牌 + 工具类），字号统一到 `text-ui-*`

- 删除 21 个 `--umm-font-*` 流式令牌与 7 个 `.umm-font-*` 工具类，原位置留一段 ADR-054 说明
  （为什么删、去哪看替代、守卫在哪）；
- **不改任何调用点**：它们本来就没有调用点；SPA 的 `text-ui-*` 角色类由 `@import '@umm/web-ui/theme.css'`
  提供的 `--ui-font-size-*` 支撑（`style.css` 第 7 行，早已如此）。

### D2 新增「SPA 层字号」门禁（补覆盖缺口）

`ds:check` §5 增加 `checkSpaFluidTypography`：扫 `src/libraries/styles/*.css`，禁止

1. 流式 `font-size`（`clamp()` / `vw` / `vmin` / `vmax`）；
2. 旧的 `.umm-font-{display,h1,h2,h3,body,caption,mono}` 工具类；
3. 旧的 `--umm-font-*-size` 令牌定义。

**零基线棘轮**（当前违规 0），自检 11 → **14 例**（固定 px/角色令牌通过、clamp 变红、旧工具类变红）。
之所以要单独一条而不是复用 douban 的 ratchet：那条的 glob 是 `src/scenario/douban/styles`，SPA 层根本不在它的
视野里——这正是这批流式令牌能活到今天的原因。

### D3 `DESIGN_GUIDE.md` §3 重写（130 行 → 70 行）

原 §3 是**反向文档**：它教人写 `class="font-h1"`、`umm:text-xl`、clamp 刻度，并给了
「Rule of thumb: use `clamp()` for anything that varies with viewport」这类与门禁直接冲突的指导。
重写为：

| 小节 | 内容                                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------- |
| 3.1  | 主刻度（`text-ui-*` / `--ui-font-size-*`）含 9 角色 × 4 档实测表 + 守卫清单                                   |
| 3.2  | 注入浮层的 `--umm-font-*`（固定 px，13 档宽度断点只驱动布局 token）                                           |
| 3.3  | 字体族三层来源（含「为什么 SPA 用 `--umm-static-font-body` 而不是 `--font-body`」）                           |
| 3.4  | `clamp()` 允许/禁止矩阵 + **为什么字号禁用**（层级随视口漂移 vs 整档跳变会组合出「1080p 正文 > 1440p 标题」） |

## 验证

| 项                                                                  | 结果                                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 死代码确认                                                          | `class="…umm-font-…"` 全仓 0；21 令牌外部引用 0；`.ts` 无动态拼接              |
| `style.css` 源体积                                                  | 21,518 B / 618 行 → **21,110 B / 569 行（−408 B）**                            |
| **SPA CSS 产物**（`webui-bridge-*.css`）                            | **88,039 B → 86,170 B（−1,869 B / −2.1%）**——两次构建实测（HEAD 版 vs 新版）   |
| `ds:check --self-test`                                              | ✅ 14 cases（新增 3：SPA 固定 px 通过 / clamp 红 / `.umm-font-*` 红）          |
| `ds:check`（实树）                                                  | ✅ 新增行 `SPA typography: no fluid font-size (0 decls, 4 files)`              |
| bite                                                                | ✅ 把 `--umm-font-h2-size: clamp(...)` 加回 → `banned by ADR-054`；删除后 PASS |
| `typography-contract` / `web-ui-tokens` / `douban-webui-shadow-css` | ✅ 9 passed                                                                    |
| SPA e2e（popup-options + x95 tabs + x125 scroll + x130 dashboard）  | ✅ **21 passed（36.8s）**                                                      |
| `type-check` + `build`                                              | ✅ exit 0 / exit 0                                                             |

## 风险与剩余

1. `webui-bridge-*.css` 仍是 86 KB（Tailwind + web-ui 主题 + shadcn 桥接的整体）；本轮只吃掉其中
   与字号相关的死代码。后续若继续瘦身，方向是把仍挂旧 shadcn 语义的页面逐个迁到 `Ui*` 组件。
2. 应用层若**真的**需要新字号，应加刻度角色（`theme.css` 的 `--ui-font-size-*` + `@utility text-ui-*`），
   而不是恢复 `--umm-font-*`；`ds:check` 的密度档完备性会强制新角色在三档里都有值。
3. `DESIGN_GUIDE.md` 的 §4 起（间距/栅格）未在本轮复核；§2 以上已在前几轮校正过。文档仍有
   「最后一英里」的巡检空间。
