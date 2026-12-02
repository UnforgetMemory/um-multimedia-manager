# ADR-066: 活文档事实源审计（代码块路径 + `Ui*` 组件名），附第 30 轮全量认证

- **日期**: 2026-12-01
- **状态**: Accepted（`doc:check` 新增两条规则 + 自检；`DESIGN_GUIDE` §1/§7.2/§7.3/§9.2 校正；QUALITY 原语数 26→32）
- **前置**: ADR-026（门禁体系）、ADR-055（活文档路径守卫）、ADR-056（活文档 `.umm-*` 类名守卫）、ADR-035（去 `umm:` 前缀）
- **范围**: `apps/extension/scripts/check-doc-paths.cjs`、`docs/DESIGN_GUIDE.md`、`packages/web-ui/QUALITY.md`、`docs/architecture/extension-ui-webui-migration.md`

## 背景

ADR-055 的路径守卫只认**反引号**里的路径。`DESIGN_GUIDE.md` §1 的架构图与文件树**全在 fenced 代码块里**，
于是它们完全逃过守卫，静默腐化：

| 位置 | 文档写的 | 实际 |
| --- | --- | --- |
| §1 架构图 | `Entry: src/shared/styles/style.css` | `apps/extension/src/libraries/styles/style.css` |
| §1 架构图 | `Prefix: umm: (如 umm:bg-background)` | **无前缀**（ADR-035 已移除，`template-consistency.spec` 守卫） |
| §1 架构图 | `Style: Raw CSS via composeStyles()` | `scenario/douban/css-composer.ts` |
| §1 架构图 | `43 CSS files` | **44** |
| §1 架构图 | Layer 3 `Hardcoded hex/rgba` / `无 CSS 变量` | `THEME_VARS`（`--umm-*` 变量）+ `html[data-umm-theme]` 翻转 |
| §1 文件树 | `src/shared/`、`src/content/douban/styles/`、`shared/ui/badge/index.ts ← badgeVariants cva` | 全部不存在（`cva` 已随 ADR-035 移除） |
| §7.2 | `// src/utils/cn.ts` | `apps/extension/src/libraries/utils/cn.ts` |
| §9.2 | `// src/stores/theme.ts` | `apps/extension/src/store/theme.ts` |

另有一处计数漂移：`QUALITY.md` 写「26 个原语」，实际导出 **32 个 `Ui*`**。

「文档里写着 `umm:` 前缀、而门禁禁止该前缀」是最糟的一类不一致：**读者会照着文档写出被门禁判红的代码**。

## 决策

### D1 `doc:check` 新增「代码块路径」规则

扫活文档 fenced 代码块里的仓库相对路径（`src|apps|packages|scripts|tests` 开头 + 已知扩展名），
用与反引号路径**同一套多基址解析**（仓库根 / `apps/extension` / 包根 / 文档目录）。
时间线日志类文档（`docs/architecture/extension-ui-webui-migration.md`）豁免——它记录的是当时存在的路径。

### D2 `doc:check` 新增「`Ui*` 组件名存在性」规则

活文档里反引号点名的 `` `UiXxx` `` 必须真的从 `packages/web-ui/src/index.ts` 导出
（与 ADR-056 的 `.umm-*` 类名检查同构，只是换成组件名）。这条能抓住「文档教人用 `UiDrawer`，
而 `UiDrawer` 已改名/删除」这类假承诺。

### D3 全部漂移一次性校正

按上表改写 §1 三段（架构图 / 使用场景表 / 文件树），§7.2/§9.2 路径改为真实路径，
§7.3 把 shadcn 时代的 `badgeVariants = cva(...)` 示例换成当前 `UiBadge` 的两种真实用法
（`status` 圆点 / `tone` 语义色），并注明 `cva` 已移除。QUALITY 的「26 个原语」改为
「32 个原语，以 `packages/web-ui/src/index.ts` 为唯一事实源」。

### D4 刻意不做

- **不**把历史迁移日志里的旧路径改写成今天的路径：那会篡改记录；只加一行「历史提案，未落地」标注。
- **不**给 `Ui*` 检查加白名单：100 处引用当前全部有效，零基线可行。
- **不**在文档里重复枚举 32 个原语：清单会漂移，指向 index.ts 更稳（现有列举保留为「常用」示意）。

## 验证

| 项 | 结果 |
| --- | --- |
| `doc:check` | ✅ `127 处源码指针 + 87 处活文档指针 + 8 处代码块路径全部可解析；37 个 .umm-* 类名、100 个 Ui* 组件全部存在` |
| 自检 | 13 → **15 例**（新增「代码块可解析」「代码块死路径」两组正反例） |
| bite 1 | ✅ 把 `apps/extension/src/libraries/utils/cn.ts` 写回 `src/utils/cn.ts` → `docs/DESIGN_GUIDE.md:667 (code block) → src/utils/cn.ts` |
| bite 2 | ✅ 把 `` `UiButton` `` 改成 `` `UiNopeButton` `` → `docs/DESIGN_GUIDE.md: → UiNopeButton (web-ui 未导出)` |
| 质量门禁 | ✅ type-check / 18 门禁 / gates:self-test / build 全绿 |

### 第 30 轮全量认证（本次会话首次三套全绿）

| 套件 | 结果 |
| --- | --- |
| 原语探针 | **22/22 通过**（wall 85.6s；runner 的「总耗时 214.9s」是**各探针耗时之和**，非墙钟） |
| Web e2e | **156 passed（9.0m）** |
| 扩展 e2e | **317 passed（11.2m）** ← 第 25 轮那两条负载抖动加固后首次全量全绿 |
| 单元测试 | 3735 passed |

## 风险与剩余

1. 代码块扫描只认 `src|apps|packages|scripts|tests` 前缀的路径；`docs/…` 形式的引用仍不受检（`doc:check` 对反引号路径同样如此）。
2. `Ui*` 规则只覆盖**反引号**里的名字；正文里裸写的 `UiDrawer` 不检查（避免误报普通英文词）。
3 `docs/architecture/extension-ui-webui-migration.md` 是 5000+ 行的时间线日志，其中的历史数字（「115 e2e / 20 探针」）
   与今天的 156/22 并存——这是记录，不是断言；读者应以 `AGENTS.md` / `QUALITY.md` 的当前值为准。
