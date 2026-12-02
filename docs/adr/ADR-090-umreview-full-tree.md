# ADR-090: umreview 全树审查（五组只读扫描）— 发现、已修、遗留

- **日期**: 2026-12-02
- **状态**: **Accepted（审查结论）/ ⚠️ 变更仍未提交**（Critical 已修并复验；若干 must-fix 留给后续轮）
- **审查基准**: HEAD `3b6a9c7`，工作树 600 项未提交变更（round 1–54，ADR-046…089）
- **范围**: 注入层 CSS 链路、设计令牌与 44 个 overlay CSS、Web SPA、Popup/Options、门禁脚本与活文档

> **2026-12-02 闭环更新**：本 ADR 登记的 Critical 与 M1–M7 已在 ADR-091…097 逐项关闭
> （依赖高危、SPA 令牌单源、CSS fail-closed、探针对账、Web 过滤竞态、记录视图状态、
> 角色行高/星级字号、焦点窗口、打包治理）。本文件保留为审查起点。

## 方法

按 `umreview` 分册执行 P0–P7；文件量过大，按 5 组只读子代理并行审查（全部零修改），
主 agent 负责交叉验证（**子代理结论一律回源复核**）、修复、重审闭环与门禁复跑。

子代理曾报告 `run.mjs:335` 退出码反转；回源复核为 `? 0 : 1`（正确），**该发现作废**——
这条记录本身是方法的一部分：**只读审查也会幻觉，父 agent 必须回源**。

## Critical（已修复并复验）

### C1 发布/商店包完全缺注入层 CSS（ADR-086 的构建链缺口）

- **证据**：`npm run zip` 产物 **62 条目 / 0 个 `douban-css/*.css`**；`release.yml` Chrome/Firefox 直接
  `wxt build`，`dev:build` 也未接复制；旧方案只在 `npm run build` 后复制。
- **修法**：`copy-douban-css.mjs` 改为**构建前同步到 WXT `publicDir`**（`icons/douban-css/`，gitignored），
  `build/dev/dev:build/zip` + `release.yml`（Chrome/Firefox）+ `ci.yml` Build 矩阵全部接入。
- **复验**：Chrome ZIP **107 条目 / 45 CSS**（ZIP 内文件名与源码集合 diff=0）；Firefox `dist/firefox-mv2/douban-css` **45**；
  `x137`+`x138` 2 passed。
- **残留**：release/CI 仍无「产物 CSS 数量 + manifest WAR」断言（见 M4）。

### C2 `bundle:check` 三个 fail-open（守卫会假绿）

- **入口缺失**：`statSync` 不存在时按 0 处理 → 缺 `douban-main.js` 也 PASS。→ 现缺失即 ✗ 并失败。
- **数量掩盖**：删 `base.css` + 加任意 CSS 仍 45 个 → 现按 `CSS_CHUNK_NAMES` 逐名校验。
- **registry 解析失败**：`chunkNames` 为空 → 逐名检查退化为空检查。→ 现校验数量 45、无重复。
- 额外补：空文件即失败；`manifest.web_accessible_resources` 必须含 `douban-css/*.css`（MV3 对象 / MV2 字符串两种形态）。
- **bite（三条全红后恢复绿）**：缺 `douban-main.js` → 1；删 `base.css` 用 `zzz-unrelated.css` 补足 → 1；删 Firefox WAR → 1。

## Must-fix（未修，登记）

### M1 CSS 加载无超时、失败仍静默挂载

`css-assets.ts` 的 `defaultFetcher` 无 `AbortSignal`：fetch 悬挂会让壳的 spinner 永久停留；
空响应文本被当成功缓存；缺块时 composer 继续拼接、`mount-factory` 只 `warnLog`（生产默认静音），
且 `mount-app` 的重试复用同一份 partial CSS，**无法重新取回缺失块**。

修复方向：`fetchWithTimeout`（仓库已有，3000ms）；空文本视为失败；`BASE_SHARED` 缺失直接 reject →
mount-plan 走拆壳/重试并**重新 compose**；补四类测试（超时/空体/失败后重试/缺 base 拆壳）。

### M2 探针断言对账只比总数（ADR-079 的保证被高估）

`run.mjs` 只比较「文档总断言数 == 实测总数」，`assertionsPerProbe` 只写不读：
两条探针断言互换、或文档多一个已不存在的探针，仍可绿。修复方向：逐探针 Map 相等 + 探针集合相等。

### M3 Web 过滤竞态：`A → B → A` 显示 B 的数据却标记 A

`use-media-server-filters` 的 `loaded` 用「响应回来时的当前签名」写标记；B 在途时切回 A，
watcher 判定已加载不再发请求，B 响应到达后把 `loaded` 写成 A。子代理用 `node --import tsx` 复现：
`{"calls":[["A"],["B"]],"visible":["B"],"currentFilter":["A"]}`。修复方向：请求发出时捕获签名，
回写前比对；补交错单测。

### M4 记录视图状态在 tab 切换后丢失（ADR-062「无行为变化」不成立）

`App.vue` 用 `v-if="view === 'records'"` 挂载 `RecordsView`，筛选/页码/搜索/选中详情原本在 App 常驻，
现在全是组件局部 ref → 「记录 → 电影 → 记录」全部重置。需二选一：`<KeepAlive>`/状态提升，或
明确接受重置并改 ADR-062 + 补 e2e。

### M5 依赖高危（P3 安全审计）

`npm audit --omit=dev`：**6 high**。`vue-i18n <11.4.14`（`srcdoc` XSS，CVSS 7.2）、
`zod <4.6.6`（超限集合内存耗尽，CVSS 7.5）；两者 `fixAvailable: true`。
zod 的攻击面被 server 的 body 上限（media 4 MiB / mark 256 KiB）部分缓解，但不消除；vue-i18n 消息源是本地词典。
**建议下一轮升级并跑全量门禁**。

### M6 焦点兜底窗口与重试次数不一致

`use-overlay` 注释称 100 帧≈1.6s，实际 `maxAttempts: 60 × 16ms ≈ 960ms`（起点 400ms 后），
约 1.36–1.6s 的焦点丢失不会被捞回。修复方向：让 60/1600 两个数字同源。

### M7 x137 等待竞态

只等 host attached + 2 RAF，慢 CI 上 Vue 未挂载即读 computed 指标 → 潜在假红。
修复方向：先等 `style[data-umm-page-css]` 含 `--umm-page-scale` 且 `.umm-detail-root` 存在。

### M8 令牌/对比度/Firefox WAR（子代理报告，部分未回源）

- 报告称 `webui-bridge.css` 为无 layer `:root`，压过 `style.css` 的 `@layer base` 别名 →
  `--umm-color-status-watched` 实为 wish 紫；且 `--*-on` 系列暗色对比度不足（1.78–3.05）。
  **未回源复算**（需浏览器实测），按 High 风险登记。
- `interest.css` 用 `--umm-star-font: 22–46px` 直给字号，可能绕过字号棘轮；消费点未在 CSS 侧找到，待查。
- 已实测：QUALITY/README 探针计数 25 vs 实测 28 已修；`--umm-page-scale` 与 CSS 名逐项已核。

## 追加发现（五组全部回收后，按严重度）

### H1 生产 SPA 级联被无 layer 的 bridge 覆盖（High，未修）

`webui-bridge.css` 的 `:root` **没有 @layer**，而 `style.css` 的 shadcn 别名在 `@layer base` 内。
按 Cascade Layers 规则，**无 layer 声明优先**（不只是加载顺序）。结果：`--umm-color-status-watched`
在 bridge 里变成 wish 紫；`--success-on/--error-on/--info-on/--destructive-foreground`
暗色实测对比度 **1.98 / 2.82 / 2.75 / 2.82**（`--warning-on` 亮/暗 3.05/1.78），全部低于 AA 4.5。
`spa-token-bridge.spec` 只读 `style.css`，因此假绿。修复方向：bridge 合入同一 layer 或成为唯一来源；
on-color 改为主题感知 token；对比度进 `ds:check`。

### H2 CSS 缺失继续挂载（High，未修）—— 与 M1 同一根因的两面

见 M1：`BASE_SHARED` 六块应 fail-closed（缺失即拆壳/重试并**重新 compose**），页级块才允许降级。

### H3 焦点兜底窗口自相矛盾（Medium，已复核）

`FOCUS_FLOOR_MS = 1600` 与 `maxAttempts: 60 × 16ms ≈ 960ms`：约 1.36–1.6s 的焦点丢失不被采样。

### H4 密度档行高塌缩（Medium，已复核）

`Checkbox.vue` 的 `text-ui-body leading-5` / `text-ui-small leading-4` 用固定 px 行高压过角色行高：
4K 档 body 20px 仍 20px 行高（1.00）、hint 16px 仍 16px。修复方向：删除固定 `leading-*`，用角色行高。

### H5 字号棘轮被自定义属性旁路（Medium，已复核）

`interest.css` 的 `--umm-star-font: 22–46px` 经 `font-size: var(--umm-star-font)` 绕过刻度检查
（守卫对 `var(` 直接放行）。修复方向：解析同文件简单自定义属性，或映射到合法刻度。

### H6 角色字号仍被原始工具类绕过（Low，已复核）

`Toaster.vue` 关闭钮仍是 `text-lg`；`checkVueTypography` 只抓 `text-[Npx]`，`typography-contract`
不覆盖 `packages/web-ui`。

### H7 源注释里的退役管线（Low，已复核）

多处注释仍写 `?raw`、`css-map`、`common.css`、`webui.css` 与旧路径 `content/douban/styles`；
`style.css` 主题过渡仍用已退役的 `[class*='umm:bg-']` 选择器，注释推荐的 `text-ui-ink*` 类不存在。

## 已修的文档/注释漂移（Review P2/P6）

| 位置                                  | 修正                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| QUALITY/README                        | 探针 25 → **28**；`douban-main` 1010.5 → **736.8 KiB（基线 740）**                       |
| ci.yml                                | 扩展 e2e 74/317 → **77/321**、约 9 分钟 → **约 17 分钟**                                 |
| wxt.config / css-assets / budget 脚本 | “构建后复制” → **构建前同步 publicDir**                                                  |
| ADR-087 / ADR-069                     | 前置引用 ADR-033→**069**、ADR-050→**057**                                                |
| x136 / x130                           | 注释档位 1800→**1600**、KPI 7→**4 张**                                                   |
| audit §60                             | 「样式就绪 246–368ms 远低于一帧」→ **交付窗口 1–3ms 低于一帧；246–368ms 是含导航端到端** |
| orphan baseline                       | 剔除已删除的 `css-map.ts`（棘轮只缩）                                                    |

## 治理级发现（未改，需人工决策）

`scripts/package.js` 在 `package:patch` 流程中**自动 `git add` / `commit` / `tag`**，
而 AGENTS 写的是「版本号 + 构建 + 打包」，且它并不重新构建（只检查已有 `dist`）。
这与「commit/tag 必须人工确认」的禁令冲突——建议下一轮改为「只做版本号 + 校验产物」，
把提交与打 tag 交回人工。

## 验证（本轮修复后复跑）

| 项                                     | 结果                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `type-check` / `lint` / `format:check` | ✅ 0 / 0 warnings / 0                                                                                 |
| `bundle:check`                         | ✅ 8 入口 1397 KiB 基线内、45 CSS、缺 0（3 条 bite 均红后恢复绿）                                     |
| Chrome ZIP / Firefox build             | ✅ 107 条目·45 CSS / 45 CSS                                                                           |
| `x137` + `x138`                        | ✅ 2 passed（X138 交付窗口 1ms）                                                                      |
| unit                                   | ✅ **3746 passed**（415 files）；一次全量跑出现 `adult-av-transport` 负载瞬态失败，单跑与整跑复跑均绿 |
| 18 门禁 / build                        | ✅ 全绿（`ds/arch/scope/naming/size/doc/orphan/any/isolation/console/cjk/i18n/lint/format`）          |
| popup e2e                              | ✅ `x126` 3 passed（含 error 态隐藏数字后的回归）                                                     |
| 文档计数                               | unit 3746 / web 160·44 / ext 321·77 / probes 28·1085，均已与磁盘对齐                                  |

## ⚠️ 状态: NOT COMMITTED — 全部变更等待人工审查

Critical 已关；M1–M8 与治理项需在提交前决定（修复或显式接受）。
