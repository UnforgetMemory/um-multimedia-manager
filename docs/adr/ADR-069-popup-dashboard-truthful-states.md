# ADR-069: Popup 仪表盘的诚实状态（阶段判定抽成纯函数 + 失败横幅与重试）

- **日期**: 2026-12-01
- **状态**: Accepted（新增 `entrypoints/popup/dashboard-phase.ts`；DashboardPage 接阶段；unit 8 例 + popup e2e bite）
- **前置**: ADR-038（首屏约束）、ADR-041（web 侧 i18n shim；**本 ADR 属扩展 SPA，仍用 vue-i18n**）、ADR-057（诚实性守卫的先例：记录视图「不得谎报为空」）
- **范围**: `apps/extension/src/entrypoints/popup/dashboard-phase.ts`（新）、`pages/DashboardPage.vue`、`tests/unit/popup-dashboard-phase.spec.ts`（新）、`tests/e2e/popup-options.spec.ts`

## 背景

popup 仪表盘只读 `dataReady`：

```ts
const { dataReady, appVersion } = storeToRefs(appStore);   // error / loading 从未被使用
```

而 store 早就有 `loading` 与 `error`。后果是**取数失败时用户什么也看不到**：
`dataReady` 永远 false → 8 张统计卡的骨架屏无限转，既没有失败提示，也没有重试入口。
这与仓库一贯的「不谎报」原则直接冲突（记录视图的注释写着「取数失败由横幅如实上报，不得谎报镜像为空」）。

## 决策

### D1 把「store 状态 → 界面阶段」抽成纯函数

```ts
export type DashboardPhase = 'loading' | 'error' | 'empty' | 'ready';
export function resolveDashboardPhase(input: DashboardPhaseInput): DashboardPhase {
  if (input.error) return 'error';      // 1. 错误优先
  if (!input.dataReady) return 'loading'; // 2. 还没拿到数据
  return input.total > 0 ? 'ready' : 'empty'; // 3./4. 真空态 vs 就绪
}
```

- **判定顺序就是契约**：失败必须胜过「加载中」与「0」——否则错误会被骨架屏或零值掩盖；
- 纯函数、不依赖 Vue：本 runner 无法编译 SFC（见 `douban-mark-dialog-a11y.spec.ts` 的说明），
  把分支抽出来才能真正逐条钉住；
- 附带 `DASHBOARD_PHASE_MESSAGE_KEY`（只有 error/empty 需要文案）与 `phaseHasRetry`（只有失败给重试）。

### D2 SFC 只做投影

```ts
const phase = computed(() => resolveDashboardPhase({ loading, error, dataReady, total }));
const showSkeleton = computed(() => phase.value === 'loading');   // 失败时不再转骨架
```

模板：`UiAlert` 横幅（`error` → `tone=error` + 「重试」；`empty` → `tone=info` 只提示「暂无数据」），
骨架屏绑定从 `!dataReady` 改为 `showSkeleton`。**空态不给重试**——空不是失败，重试没有意义；
空态的真问题是「去管理面板」，而那个按钮本来就在。

### D3 复用既有 i18n 键

`common.dataLoadFailed` / `common.noData` / `common.retry` 都已存在（三语齐全），本轮**不新增键**，
避免为 3 行文案动三份词典。

### D4 验证：单测钉分支 + e2e 钉真实渲染

- `tests/unit/popup-dashboard-phase.spec.ts`：6 条判定 + 2 条附属约定（重试归属、文案键集合），共 **8 例**；
- popup e2e 增加一条：成功路径**不得**出现 `role="alert"`；
- **端到端 bite**：在 store 里强制抛错 → 重建 → popup e2e 变红（`getByRole('alert')` Expected 0 / Received 1）
  → 还原 → 重建 → 绿。这证明「失败真的会渲染成横幅」，而不只是纯函数被测过。

## 验证

| 项 | 结果 |
| --- | --- |
| 单测 | ✅ **8 passed**（6 条判定 + 2 条附属） |
| popup e2e | ✅ 2 passed（含新增的「成功路径无 alert」） |
| 端到端 bite | ✅ 强制失败 → `alert` 数量 1（断言 0）→ 红；还原后绿 |
| `type-check` / `lint` / `format:check` / `i18n:check` / `orphan:check` | ✅ 全绿（`dashboard-phase.ts` 被新 spec 覆盖，不进孤儿基线） |
| 全量 | 见当轮收口 |

## 风险与剩余

1. `empty` 目前只给一句「暂无数据」；更好的做法是引导「导入/同步」入口，但那需要新文案与产品决策，本轮不扩。
2. 失败文案沿用 store 的固定字符串（`数据加载失败，请重试`）而不是底层错误详情——popup 空间小，
   详情应留给 Options 页；若将来需要在 popup 显示原因，应把 `error` 传上去而不是在这里重写 store。
3. 该阶段判定目前只服务 popup；Options 页有各自的加载/错误处理。若两处继续分叉，
   应考虑把判定上提到共享 composable（但共享层要求 ≥2 个非测试消费方，见 ADR-039/049）。
