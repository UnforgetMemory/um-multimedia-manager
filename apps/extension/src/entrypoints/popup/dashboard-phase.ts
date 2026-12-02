/**
 * Popup 仪表盘的「视图阶段」判定（ADR-069）。
 *
 * 背景：popup 只认 `dataReady`——取数失败时 `dataReady` 永远是 false，于是**骨架屏无限转**，
 * 用户既看不到失败也等不到重试入口。这正是仓库一直禁止的「谎报」（把失败显示成加载中/空）。
 *
 * 因此把「store 状态 → 界面阶段」这件事抽成纯函数：
 * 1. 分支只有四处（loading / error / empty / ready），可以逐条钉死；
 * 2. 顺序本身就是契约：**错误优先**（有 error 就绝不显示骨架，也绝不显示 0）；
 * 3. 无副作用、不依赖 Vue，jsdom 里一行就能跑（SFC 在本 runner 无法编译，见 douban-mark-dialog-a11y 的说明）。
 */

/** 仪表盘的全部界面阶段（互斥）。 */
export type DashboardPhase = 'loading' | 'error' | 'empty' | 'ready';

/** 判定所需的 store 快照（刻意只取这三个字段：多一个都会让「阶段」名不副实）。 */
export interface DashboardPhaseInput {
  /** store 的失败文案（非空即失败）。 */
  error: string | null;
  /** 是否已经成功取过一次数据。 */
  dataReady: boolean;
  /** 记录总数（用于区分「确实为空」与「有数据」）。 */
  total: number;
}

/**
 * store 快照 → 界面阶段。
 *
 * 判定顺序即契约：
 * 1. `error` 非空 → `error`（失败必须如实上报，不能被「加载中」或「0」掩盖）；
 * 2. 还没成功拿到过数据（首次挂载）→ `loading`；刷新时保留上一次的值（不闪骨架）；
 * 3. 拿到了但总数为 0 → `empty`（真空态，不是失败）；
 * 4. 其余 → `ready`。
 */
export function resolveDashboardPhase(input: DashboardPhaseInput): DashboardPhase {
  if (input.error) return 'error';
  if (!input.dataReady) return 'loading';
  return input.total > 0 ? 'ready' : 'empty';
}

/**
 * 非 `ready` 阶段对应的横幅文案键（`loading` 用骨架屏，不需要文案）。
 * 只列需要文案的阶段，避免调用方在模板里写 if 链。
 */
export const DASHBOARD_PHASE_MESSAGE_KEY = {
  error: 'common.dataLoadFailed',
  empty: 'common.noData',
} as const satisfies Partial<Record<DashboardPhase, string>>;

/** 该阶段是否应该有「重试」入口（只有失败需要；空态应引导去管理面板，而不是重试）。 */
export function phaseHasRetry(phase: DashboardPhase): boolean {
  return phase === 'error';
}
