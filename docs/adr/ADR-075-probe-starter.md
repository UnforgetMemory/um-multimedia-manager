# ADR-075: 探针启动器 `startProbe()`（5 个 lab 的重复 setup 收成一份）

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `probes/helpers/start-probe.mjs` 78 行；5 个 lab 的 setup 各减约 10–14 行；探针 28 / 断言 **1085 全部不变**）
- **前置**: ADR-067/071/072/073/074（五次拆分产生了 5 个 lab，各自复制同一段 setup）
- **范围**: `apps/web/tests/probes/helpers/{start-probe,lab,toast-lab,overlay-lab,input-lab,surfaces-lab}.mjs`

## 背景

五次拆分（`ui-states` / `ui-toast` / `ui-overlay` / `ui-input` / `ui-surfaces`）之后，
`probes/helpers/` 下有 **5 个 lab**，每个都复制了同一段启动代码：

```js
const WEB_UI = fileURLToPath(new URL('../../../../../packages/web-ui/src', import.meta.url));
const SHOTS = fileURLToPath(new URL('../../../test-results/probes/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const APP_URL = process.env.UMM_WEB_URL ?? 'http://127.0.0.1:5173/';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { … } });
const consoleErrors = [];
page.on('console', …);
page.on('pageerror', …);
await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);
```

这段代码不属于任何一条断言的主题，却决定**所有探针的起点**：视图尺寸、错误捕获口径、
「等多久」「要不要点进组件画廊」。它此前有 5 份拷贝，且每份的相对路径深浅都靠人记。

## 决策

### D1 `startProbe({ width, height, openGallery, settleMs })` 是唯一入口

```js
const { browser, page, consoleErrors } = await startProbe({ width: 1200, height: 900 });
```

- 内部固定三件事：**launch → newPage(viewport) → 采集 console/pageerror → goto + 等待**；
- `openGallery: true` 时额外点进「组件画廊」（仅 `ui-states` 系探针需要）；
- `PROBE_PATHS = { webUi, shots, appUrl }` 由本文件位置算出——**探针不必再关心相对层级**，
  这条直接消灭了 ADR-067/071/072 三次重演的「路径深一层」坑。

### D2 `finishProbe()` 统一收口

「控制台零错误断言 → 打印汇总 → 关浏览器 → 按 failures 退出」只有一处实现；
各 lab 的 `finish()` 退化成一行转调（保留自己的断言 id，如 `overlay.console`）。

### D3 刻意不做

- **不**把 17 个自持 launch 的探针（`ui-table` / `ui-rating` / …）一起迁移：它们都能过门禁、也能独立运行，
  改成 `startProbe` 只是风格统一，收益低于风险；**等下次真需要改它们时再顺带迁移**。
- **不**把 `read()` 快照、夹具挂载搬进 `startProbe`：那些是各 lab 的**业务**（挂什么、读什么），
  只有「起页面」是共同的。
- **不**改任何视图尺寸与等待时长：本轮是纯搬移（1440×1400 / 1200×900 / 1200×760 与 300/500ms 全部保留），
  因此断言总数 1085 不变是最直接的证据。

## 验证

| 项 | 结果 |
| --- | --- |
| 探针（串行） | ✅ **28/28**，断言 **1085**（与重构前完全一致） |
| 探针（`--jobs 3`） | 见当轮收口 |
| `lint`（`--deny-warnings`） | ✅ 0（清理了搬移后产生的 6 条未用变量/导入） |
| `size:check` | ✅ 基线仍为 **0 项**（新模块 78 行） |
| lab 行数 | `lab` 436→429、`toast-lab` 156→150、`overlay-lab` 239→230、`input-lab` 354→345、`surfaces-lab` 372→363 |
| 全量 | 见当轮收口 |

## 风险与剩余

1. **17 个探针仍各持一份 launch**。盘点的判据应写进 QUALITY：新探针**必须**用 `startProbe`，
   老探针允许保留直到下次修改——避免「为了统一而统一」的大范围无收益改动。
2. `startProbe` 的 `settleMs` 是固定等待（沿用既有行为）。若将来要消除固定等待（改用 `getAnimations` 等浏览器权威判据），
   应该只改这一处——这正是把 setup 收成一份的额外收益。
3. `PROBE_PATHS.appUrl` 支持 `UMM_WEB_URL` 覆盖；CI 自起服务时走默认值（与 `run.mjs` 的 `BASE_URL` 一致）。
