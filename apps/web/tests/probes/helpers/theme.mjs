/**
 * 探针共用的「主题切换并**确认过渡真的结束**」工具。
 *
 * 为什么需要（X136 实测取证）：
 * 1. 页面初始 `htmlTheme` 已经是 `"light"`（不是「无属性」）；
 * 2. 颜色过渡是 `--ui-dur-fast: 120ms`，切换后 **50ms 仍在中间态**
 *    （`offBg: rgb(111,106,101)`），**+200ms 才到终值** `rgb(40,35,32)`；
 * 3. 探针原先固定等 160ms——正好落在过渡窗口里，机器一慢就读到中间值，产生
 *    「同一个值跟自己比较判不等」的荒谬假红：
 *
 *    ```
 *    FAIL  switch.dark.off — rgb(246, 241, 233) vs rgb(246, 241, 233)
 *    ```
 *
 * **两个必须避开的坑（我都踩过）**：
 *
 * 1. **不要**用「临时挂在 body 上的 span 读 `var(--ui-*)`」当判据——临时元素没有
 *    transition，它的值在属性写入的同一帧就变了，判定「提前通过」而真实组件仍在过渡。
 *    第一版这么写，把「间歇失败」修成了「每次都失败」。
 * 2. **不要**用「连续两次采样相同」当判据——过渡是单调的但也可能在两帧间几乎不变，
 *    两次相同的中间值会被误判为「已稳定」。`ui-table` 的半透明选中色就这样偶发假红。
 *
 * 正确做法：**等动画系统报告过渡结束**（Web Animations API 的 `getAnimations()`），
 * 这是浏览器自己的判定，不依赖采样启发式。
 */

/** 读取某个 CSS 令牌在当前主题下的计算值（立即反映根变量，不反映组件过渡）。 */
export async function readToken(page, name) {
  return page.evaluate((tokenName) => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = `var(${tokenName})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return value;
  }, name);
}

/**
 * 等待文档内**所有**正在运行的动画/过渡结束。
 *
 * 用 `Animation.finished`（浏览器权威判定）而不是采样比对；再对整体加超时，
 * 避免某个无限动画（如 spinner）把探针挂死。
 *
 * @param page Playwright Page
 * @param timeoutMs 总超时（默认 5000ms）
 * @returns 超时被迫返回时为 true
 */
export async function waitForTransitions(page, timeoutMs = 5000) {
  return page.evaluate(
    async ({ budget }) => {
      const finished = () =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.playState === 'running')
            // 有限动画才有 finished 会 resolve 的保证；无限动画直接跳过（等它没有意义）
            .map((animation) => animation.finished.catch(() => undefined)),
        );
      const raced = await Promise.race([
        finished().then(() => false),
        new Promise((resolve) => setTimeout(() => resolve(true), budget)),
      ]);
      return raced === true;
    },
    { budget: timeoutMs },
  );
}

/**
 * 把根元素切到指定主题，等**所有过渡结束**后返回采样结果。
 *
 * @param page Playwright Page
 * @param theme 'dark' | 'light' | null（null = 移除属性）
 * @param read 探针自己的采样函数（返回该元素的可比较快照）
 * @param options.timeoutMs 过渡等待超时（默认 5000ms）
 */
export async function setTheme(page, theme, read, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  await page.evaluate((next) => {
    if (next === null) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', next);
  }, theme);
  // 属性写入后动画才被创建：先给一帧让浏览器启动过渡，再等它们全部结束。
  await page.waitForTimeout(16);
  await waitForTransitions(page, timeoutMs);
  return read();
}

/**
 * 轮询直到 `getter()` 连续两次返回相同值。
 *
 * ⚠️ 保留但**不推荐**用于过渡结束判定（见文件头第 2 个坑）：两次相同的中间值会被误判。
 * 仅适用于「本来就没有过渡、只是异步渲染」的场景。
 */
export async function waitForStable(getter, { timeoutMs = 5000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  let lastKey;
  while (Date.now() < deadline) {
    const value = await getter();
    const key = JSON.stringify(value);
    if (lastKey !== undefined && key === lastKey) return value;
    last = value;
    lastKey = key;
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  return last;
}
