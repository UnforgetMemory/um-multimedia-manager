/**
 * 「最后一次请求才有权写状态」的序号守卫。
 *
 * 场景：搜索连打、快速切筛选/类型时会有多个请求在飞。若不论先后都写状态，**先发后到的
 * 旧响应会覆盖新结果**——墙从「B 的 1 条」翻回「A 的空态」，用户看到的是闪回。
 *
 * 用法：
 * ```ts
 * const guard = createRequestGuard();
 * async function load() {
 *   const ticket = guard.begin();
 *   const result = await api.fetch(...);
 *   if (!ticket.isCurrent()) return;   // 已被更新的请求取代 → 丢弃
 *   entries.value = result.entries;
 * }
 * ```
 *
 * 为什么抽成独立模块（X146）：这段逻辑原先写在 `MoviesView.vue` 里（组件内 `let loadSeq`），
 * 无法单测——而对应的 e2e（`web-search-race.spec.ts`）**恰恰对它没有检验力**（移除守卫后
 * 用例仍绿，见 §142/§143）。把语义搬进可单测的纯模块，是让「守卫有效」这件事第一次
 * 有测试支撑的路径。
 */

export interface RequestTicket {
  /** 本票是否仍是最新一次请求（只有最新一次有权写状态）。 */
  isCurrent: () => boolean;
}

export interface RequestGuard {
  /** 开启一次新请求：会使此前所有未完成的票失效。 */
  begin: () => RequestTicket;
  /** 当前序号（测试/诊断用）。 */
  readonly seq: () => number;
}

export function createRequestGuard(): RequestGuard {
  let current = 0;
  return {
    begin(): RequestTicket {
      current += 1;
      const mine = current;
      return { isCurrent: () => mine === current };
    },
    seq: () => current,
  };
}
