import { test, expect } from '@playwright/test';
import { createRequestGuard } from '@umm/web/movies/request-guard';

/**
 * 「最后一次请求才有权写状态」的序号守卫。
 *
 * 为什么这段要有单测（X146）：它原先写在 `MoviesView.vue` 里（组件内 `let loadSeq`），
 * 而对应的 e2e（`web-search-race.spec.ts`）**对它没有检验力**——§142 实测：把两处
 * `if (seq !== loadSeq) return;` 全移除后用例仍然通过（迟到响应在测试里根本触发不了）。
 * 也就是说这个守卫此前**没有任何测试真正证明它有效**。把它抽成纯模块后，语义才第一次
 * 可以被确定性验证。
 */
test.describe('createRequestGuard', () => {
  test('单请求：票据在完成后仍是 current', () => {
    const guard = createRequestGuard();
    const ticket = guard.begin();
    expect(ticket.isCurrent(), '唯一在途请求应有权写状态').toBe(true);
  });

  test('后发请求使先前票据失效（核心语义：旧响应被丢弃）', () => {
    const guard = createRequestGuard();
    const slow = guard.begin(); // 先发的慢请求
    const fast = guard.begin(); // 后发的快请求

    expect(slow.isCurrent(), '先发的慢请求已过期').toBe(false);
    expect(fast.isCurrent(), '后发的才是 current').toBe(true);
  });

  test('三次连打：只有最后一张票有效（中间的全部作废）', () => {
    const guard = createRequestGuard();
    const first = guard.begin();
    const second = guard.begin();
    const third = guard.begin();

    expect([first.isCurrent(), second.isCurrent(), third.isCurrent()]).toEqual([
      false,
      false,
      true,
    ]);
  });

  test('票据是快照语义：判断结果不随之后 begin 而「回填」成 true', () => {
    const guard = createRequestGuard();
    const ticket = guard.begin();
    expect(ticket.isCurrent()).toBe(true);
    guard.begin();
    // 同一张票被问第二次仍然 false —— 防止「先判断为真、后又变假」的实现差异被忽略
    expect(ticket.isCurrent()).toBe(false);
    expect(ticket.isCurrent()).toBe(false);
  });

  test('多张票互不干扰：各自只认自己那一代', () => {
    const guard = createRequestGuard();
    const a = guard.begin();
    const b = guard.begin();
    const c = guard.begin();
    // b 已作废，但 a 的作废不是 b 造成的——两者都 false 且与 c 无关
    expect(a.isCurrent()).toBe(false);
    expect(b.isCurrent()).toBe(false);
    expect(c.isCurrent()).toBe(true);
  });

  test('seq：每次 begin 递增，可用于诊断', () => {
    const guard = createRequestGuard();
    expect(guard.seq()).toBe(0);
    guard.begin();
    expect(guard.seq()).toBe(1);
    guard.begin();
    expect(guard.seq()).toBe(2);
  });

  test('独立实例互不影响（不会误用全局单例）', () => {
    const guardA = createRequestGuard();
    const guardB = createRequestGuard();
    const ticketA = guardA.begin();
    guardB.begin();
    expect(ticketA.isCurrent(), 'B 的请求不该让 A 的票失效').toBe(true);
  });

  test('模拟真实竞态：慢旧请求先发、快新请求后发 → 旧响应写不进去', async () => {
    const guard = createRequestGuard();
    const written: string[] = [];

    /** 模拟一次请求：延迟 delayMs 返回，回来时按票决定是否写状态。 */
    const load = async (label: string, delayMs: number): Promise<void> => {
      const ticket = guard.begin();
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (!ticket.isCurrent()) return;
      written.push(label);
    };

    // 旧查询慢（40ms）、新查询快（5ms）——后发先至
    await Promise.all([load('旧查询结果', 40), load('新查询结果', 5)]);
    expect(written, '只有新查询的结果能写进状态').toEqual(['新查询结果']);
  });

  test('模拟反向竞态：新请求先返回、旧请求后返回 → 旧响应仍被丢弃', async () => {
    const guard = createRequestGuard();
    const written: string[] = [];

    const load = async (label: string, delayMs: number): Promise<void> => {
      const ticket = guard.begin();
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (!ticket.isCurrent()) return;
      written.push(label);
    };

    await Promise.all([load('旧查询结果', 5), load('新查询结果', 40)]);
    // 旧请求先返回时它**是** current（新请求还没 begin？不——Promise.all 同时启动，
    // begin 顺序由数组决定：旧的先 begin，新的后 begin，所以旧的很快就已作废）
    expect(written, '旧响应即使在途返回也被丢弃').toEqual(['新查询结果']);
  });
});
