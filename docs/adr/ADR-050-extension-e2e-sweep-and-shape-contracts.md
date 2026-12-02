# ADR-050: 扩展 e2e 全量巡检——a11y 改造后的「形状契约」长红与 CI 冒烟扩面

- **日期**: 2026-12-01
- **状态**: Accepted（修 6 条**长期红着**的 e2e；并把锁形状的用例纳入 CI）
- **前置**: ADR-026 D8（门禁清单）、web-ui a11y 改造（可点元素改真 `<a>`）、ADR-047（焦点兜底阈值耦合）
- **范围**: `apps/extension/tests/e2e/{x44,x65,x94}-*.spec.ts`、`apps/extension/tests/unit/web/web-focus-retry.spec.ts`、`.github/workflows/ci.yml`

## 背景

本轮第一次把**扩展 e2e 全量**（74 specs / 317 用例，headed Chromium + 真构建产物）跑通：

```
310 passed · 7 failed · 11.9m
```

7 条里 **1 条是负载抖动**（`x100` 入场类与视口，单跑连过 2 次），另外 **6 条是确定性红**，
且都能在**其余 16 道门禁全绿**的情况下长期存在——因为 CI 的扩展 e2e 只跑 `x115` 一条冒烟。

三处红的共同根因是同一件事：overlay 里「可点元素」早已从 `div`/`span` + click handler 改成
**真 `<a href target=_blank rel=noopener>`**（a11y 改造，语义正确），但**锁形状的用例没跟着改**：

| 用例     | 旧断言（已失效）                                                  | 真实 DOM                                                                    |
| -------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `x94` ×4 | 统计项 `role="button"` + `tabindex="0"`（惰性项 `tabindex="-1"`） | 有 URL → `<a class="umm-statbar-item--clickable" href=…>`；无 URL → `<div>` |
| `x65` ×1 | `.umm-poster > div` 可点                                          | `.umm-poster > a`（`@click.prevent` 后 `openLink`）                         |
| `x44` ×1 | `.umm-section-link span[style*="cursor: pointer"]`                | `.umm-section-link > a`（同样 `cursor:pointer` 留在 `<a>` 上）              |

> 「锁形状」的用例一旦与产品 DOM 脱钩，就变成「红着的文档」——红久了要么被忽略（删掉/加 skip），
> 要么在真回归时提供不了信号。这比没有用例更糟，所以本轮按**新契约重写**而不是放宽。

## 决策

### D1 用例改锁「更强的契约」，而不是放宽容差

| 位置                        | 新断言                                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `x94` movie-profile         | `<a>` 的 `href` **等于宿主** `#db-movie-mine` 自己那条计数链接、`target=_blank`、`rel` 含 `noopener`；点开只有一个标签且 URL 与宿主一致 |
| `x94` book/user-profile     | `<a>` `target=_blank` + `rel` noopener（跳转与去重断言原样保留）                                                                        |
| `x94` music-profile（惰性） | **没有** `href` 且标签是 `DIV`——「非交互标签」本身表达语义，比人工 `tabindex="-1"` 更强                                                 |
| `x65`                       | `.umm-poster > a` 点击后打开的 URL == 宿主 `#mainpic a` 的 href                                                                         |
| `x44`                       | `.umm-section-link a` 逐个点开，仍断言「同 subject 作用域 + 只允许三个文档化 section 路径 + 不重复」                                    |

价值面没有削弱：值 == 宿主计数、跳转目标 == 宿主链接、去重、域限制、惰性不跳转全部保留。

### D2 CI 冒烟子集从 1 条扩到 4 条（成本实测 23.2s）

```yaml
- run: >-
    npm run test:e2e --
    tests/e2e/x115-options-local-mirror-live.spec.ts
    tests/e2e/x44-island-navigation.spec.ts
    tests/e2e/x65-detail-links.spec.ts
    tests/e2e/x94-statbar-interactions.spec.ts
```

- 选型标准写进注释：**锁 DOM 形状/a11y 语义**的用例优先（它们最容易在「其余门禁全绿」时静默失效）；
- 本地复演该命令：**11 passed（23.2s）**——冒烟子集本身仍远低于全量的 12 分钟；
- 全量 74 specs 仍不进 CI（headed 模式 + 12 分钟对 PR 反馈太慢），但**改 DOM 形状的波次必须本地全量跑一次**。

### D3 焦点兜底阈值 ↔ 动效时长的耦合变成可执行断言（ADR-047 风险 1）

`web-focus-retry.spec.ts` 新增一例，同时读两个文件：

- `packages/web-ui/src/composables/use-overlay.ts` 的 `FOCUS_FLOOR_FRAMES` / `FOCUS_FLOOR_MS` / `intervalMs: 16`；
- `packages/web-ui/src/theme.css` 的 `--ui-dur-fast`。

断言 `FOCUS_FLOOR_FRAMES × 16 > 2 × --ui-dur-fast`（out-in = 离场 + 入场）且总窗口 > 起点 + 过渡。
bite：把 `--ui-dur-fast` 从 120ms 改成 200ms → 立即红（`兜底起点 400ms 必须大于应用过渡窗口 400ms`）。
这正是 ADR-047 里那条「两处代码靠注释对齐」的已知耦合，现在有了守卫。

### D4 `x100` 的「单帧快照」也修了：断言收敛而不是冻结一帧

`x100` 在**全量**里两次复现（单跑两次都过），根因是用例在「图片加载完」后取**一帧快照**比较
「`umm-sht-enter` 类 vs 是否在视口内」。入场类是 `IntersectionObserver` 回调写入的，回调按帧对齐，
主线程繁忙时会晚落——单帧采样把「晚落」判成产品缺陷。

改成 `expect.poll` 断言**收敛到 0**（5s，间隔 50/100/200/400ms）：产品契约本来就是「最终一致」，
持续不一致仍会超时红（信号不减弱）。

### D5 刻意不做

- **不**把 74 specs 全量塞进 CI：headed + 12 分钟，PR 反馈不可接受；改为「改形状类波次必须本地全量」。
- **不**把产品 DOM 改回 `div` + role=button 去迁就旧用例——a11y 方向是对的，改用例。

## 验证

| 项                                         | 结果                                              |
| ------------------------------------------ | ------------------------------------------------- |
| 全量扩展 e2e（修复前）                     | ❌ 310 passed / **7 failed**（1 抖动 + 6 确定性） |
| `x94-statbar-interactions`（修复后）       | ✅ 5 passed（原 4 failed）                        |
| `x65-detail-links`                         | ✅ 2 passed                                       |
| `x44-island-navigation`                    | ✅ 3 passed                                       |
| `x100-sehuatang-index-chunked`（单跑两次） | ✅ 4 passed ×2（抖动，非回归）                    |
| `x100`（改成收敛断言后，全量套件内）       | ✅ 通过                                           |
| **全量扩展 e2e（修复后）**                 | ✅ **317 passed / 0 failed（8.9m）**              |
| CI 冒烟命令本地复演                        | ✅ **11 passed（23.2s）**                         |
| 焦点耦合断言                               | ✅ 9 passed；bite（`--ui-dur-fast: 200ms`）→ 红   |

## 风险与剩余

1. `x94` 的 `href == 宿主链接` 断言依赖宿主夹具的 `#db-movie-mine` 结构；夹具变了会红——这正是想要的信号
   （旧断言正是因为不断言 href 才让「合成 URL 指向别人主页」这类缺陷藏了很久）。
2. 全量 e2e 仍是本地动作（12 分钟 / headed）；「形状波次跑全量」靠纪律而非 CI 强制。若将来出现第二次
   同类长红，应把「改动 `scenario/douban/pages/**` 时跑全量」写进 PR 模板/钩子。
3. `x100` 已改为收敛断言（D4）；若将来产品真的**不再**为某些可见卡片加类，它会在 5s 后红——信号仍在。
