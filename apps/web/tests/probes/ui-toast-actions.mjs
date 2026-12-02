/**
 * UiToaster 实测（行动按钮与暂停集成）：撤销式行动按钮、同帧双击只执行一次、sticky 免淘汰、
 * 暂停/恢复的引用计数与「剩余时间」语义、与浮层深度（overlayDepth）的联动、窄屏与堆叠几何。
 * 核心语义（上限/ARIA/主题/几何）在 `ui-toast.mjs`（ADR-071 拆分）。
 */
import {
  page,
  browser,
  push,
  read,
  check,
  reporter,
  WEB_UI,
  checkNoConsoleErrors,
} from './helpers/toast-lab.mjs';

// ── F2. 行动按钮（撤销类操作）──────────────────────────────
await page.evaluate(() => {
  window.__toastActionCalls = 0;
  window.__toastApi.pushToast('标注已改名', {
    duration: 0,
    actionLabel: '撤销',
    onAction: () => {
      window.__toastActionCalls += 1;
    },
  });
});
await page.waitForTimeout(260);
const withAction = await read();
check(
  withAction.items[0]?.actionLabel === '撤销',
  'toast.action.label',
  String(withAction.items[0]?.actionLabel),
);
await push('普通提示（无行动）', { duration: 0 });
await page.waitForTimeout(220);
const mixed = await read();
check(
  mixed.items.some((item) => item.actionLabel === null),
  'toast.action.plain-none',
  JSON.stringify(mixed.items.map((item) => item.actionLabel)),
);
await page.locator('#ui-probe > div').getByRole('button', { name: '撤销', exact: true }).click();
await page.waitForTimeout(260);
const afterAction = await page.evaluate(() => window.__toastActionCalls);
const remaining = await read();
check(
  afterAction === 1 && remaining.count === 1,
  'toast.action.click-runs-and-dismisses',
  JSON.stringify({ calls: afterAction, count: remaining.count }),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F3. 同帧双击：行动按钮只执行一次（退场期间 DOM 仍在）──
await page.evaluate(() => {
  window.__toastDoubleCalls = 0;
  window.__toastApi.pushToast('双击验证', {
    duration: 0,
    actionLabel: '撤销',
    onAction: () => {
      window.__toastDoubleCalls += 1;
    },
  });
});
await page.waitForTimeout(240);
await page.evaluate(() => {
  const button = document.querySelector('#ui-probe [data-toast-action]');
  button.click();
  button.click();
});
await page.waitForTimeout(260);
const doubleCalls = await page.evaluate(() => window.__toastDoubleCalls);
check(doubleCalls === 1, 'toast.action.double-click-once', String(doubleCalls));
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F4. sticky：超上限时优先淘汰非 sticky（长任务进度不被顶掉）──
await page.evaluate(() => {
  window.__toastApi.pushToast('常驻进度提示', { duration: 0, sticky: true });
});
for (let index = 1; index <= 6; index += 1) await push(`后续提示 ${index}`, { duration: 0 });
await page.waitForTimeout(340);
const stickyView = await read();
check(
  stickyView.count === 5 && stickyView.items.some((item) => item.text.includes('常驻进度提示')),
  'toast.sticky.survives-cap',
  JSON.stringify(stickyView.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F5. 暂停期间新进提示也不倒计时（pause → push → 等待 > duration → 仍在 → resume 关闭）──
await page.evaluate(() => {
  window.__toastApi.pauseToasts();
  window.__toastApi.pushToast('暂停期间新提示', { duration: 120 });
});
// 负载下渲染可能晚于固定等待：轮询到出现/消失（暂停语义本身仍要求「一直存在」）。
let pausedPush = await read();
for (
  let i = 0;
  i < 20 && !pausedPush.items.some((item) => item.text.includes('暂停期间新提示'));
  i += 1
) {
  await page.waitForTimeout(100);
  pausedPush = await read();
}
check(
  pausedPush.items.some((item) => item.text.includes('暂停期间新提示')),
  'toast.pause.pending-push-held',
  JSON.stringify(pausedPush.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.resumeToasts());
let resumedPush = await read();
for (
  let i = 0;
  i < 20 && resumedPush.items.some((item) => item.text.includes('暂停期间新提示'));
  i += 1
) {
  await page.waitForTimeout(100);
  resumedPush = await read();
}
check(
  !resumedPush.items.some((item) => item.text.includes('暂停期间新提示')),
  'toast.pause.resume-dismisses-pending',
  JSON.stringify(resumedPush.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F6. 引用计数：悬停 + 浮层两个暂停源叠加，释放一个仍暂停，全部释放才恢复 ──
await page.evaluate(() => {
  window.__toastApi.pauseToasts();
  window.__toastApi.pauseToasts();
  window.__toastApi.pushToast('双暂停源', { duration: 100 });
});
await page.waitForTimeout(260);
const multiHeld = await read();
check(
  multiHeld.items.some((item) => item.text.includes('双暂停源')),
  'toast.pause.multi-source-held',
  JSON.stringify(multiHeld.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.resumeToasts());
await page.waitForTimeout(220);
const multiOneReleased = await read();
check(
  multiOneReleased.items.some((item) => item.text.includes('双暂停源')),
  'toast.pause.refcount-still-paused',
  JSON.stringify(multiOneReleased.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.resumeToasts());
// 剩余 100ms + 退场动画（约 150ms）后再断言，避免把 leave 中的节点误判为未关闭
await page.waitForTimeout(500);
const multiResumed = await read();
check(
  !multiResumed.items.some((item) => item.text.includes('双暂停源')),
  'toast.pause.refcount-resumes',
  JSON.stringify(multiResumed.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F7. 剩余时间语义：暂停→恢复按「剩余」倒计时，而非重置整段 ──
await page.evaluate(() => window.__toastApi.pushToast('剩余时间验证', { duration: 700 }));
await page.waitForTimeout(380);
await page.evaluate(() => window.__toastApi.pauseToasts());
await page.waitForTimeout(600);
const remainingHeld = await read();
check(
  remainingHeld.items.some((item) => item.text.includes('剩余时间验证')),
  'toast.pause.remaining-held',
  JSON.stringify(remainingHeld.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.resumeToasts());
await page.waitForTimeout(150);
const beforeRemaining = await read();
check(
  beforeRemaining.items.some((item) => item.text.includes('剩余时间验证')),
  'toast.pause.remaining-not-reset',
  JSON.stringify(beforeRemaining.items.map((item) => item.text)),
);
// 剩余约 320ms + 退场动画：等 500ms 再断言
await page.waitForTimeout(500);
const afterRemaining = await read();
check(
  !afterRemaining.items.some((item) => item.text.includes('剩余时间验证')),
  'toast.pause.remaining-expires',
  JSON.stringify(afterRemaining.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F8. 与浮层集成：overlayDepth>0 → 暂停 + 本体不拦截指针；归零 → 恢复倒计时 ──
await page.evaluate(async (webUi) => {
  const overlay = await import(`/@fs/${webUi}/composables/use-overlay.ts`);
  window.__overlayApi = overlay;
  overlay.overlayDepth.value = 1;
  window.__toastApi.pushToast('浮层集成提示', { duration: 100 });
}, WEB_UI);
await page.waitForTimeout(320);
const overlayHeld = await read();
check(
  overlayHeld.items.some((item) => item.text.includes('浮层集成提示')),
  'toast.overlay-depth-held',
  JSON.stringify(overlayHeld.items.map((item) => item.text)),
);
const pointerThrough = await page.evaluate(
  () =>
    document
      .querySelector('#ui-probe [data-toast-item]')
      ?.className.includes('pointer-events-none') ?? false,
);
check(pointerThrough, 'toast.overlay-depth-pointer-through', String(pointerThrough));
await page.evaluate(() => {
  window.__overlayApi.overlayDepth.value = 0;
});
await page.waitForTimeout(520);
const overlayResumed = await read();
check(
  !overlayResumed.items.some((item) => item.text.includes('浮层集成提示')),
  'toast.overlay-depth-resumes',
  JSON.stringify(overlayResumed.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── F9. 浮层关闭时鼠标恰在 toast 上：hover 边沿必须生效且可恢复 ──
await page.evaluate(() => {
  window.__overlayApi.overlayDepth.value = 1;
  window.__toastApi.pushToast('悬停边沿', { duration: 200 });
});
await page.waitForTimeout(300);
await page.mouse.move(600, 840); // 浮层期穿透：移动不触发 hover
await page.evaluate(() => {
  window.__overlayApi.overlayDepth.value = 0;
});
await page.mouse.move(610, 840); // 本体恢复 auto 后落在 toast 上 → mouseenter 暂停
await page.waitForTimeout(420);
const edgeHeld = await read();
check(
  edgeHeld.items.some((item) => item.text.includes('悬停边沿')),
  'toast.overlay-close-hover-edge-held',
  JSON.stringify(edgeHeld.items.map((item) => item.text)),
);
await page.mouse.move(5, 300);
await page.waitForTimeout(520);
const edgeResumed = await read();
check(
  !edgeResumed.items.some((item) => item.text.includes('悬停边沿')),
  'toast.overlay-close-hover-edge-resumes',
  JSON.stringify(edgeResumed.items.map((item) => item.text)),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── G3. 多条行动按钮堆叠：条目不越出视口、按钮不越出条目 ──
for (let index = 1; index <= 5; index += 1) {
  await page.evaluate((value) => {
    window.__toastApi.pushToast(`已删除标注：第 ${value} 个很长的标注名称`, {
      duration: 0,
      actionLabel: '撤销',
      onAction: () => {},
    });
  }, index);
}
await page.waitForTimeout(340);
const stacked = await read();
check(stacked.count === 5, 'toast.action.stack.count', String(stacked.count));
check(
  stacked.items.every((item) => item.itemRight <= item.viewportWidth + 1),
  'toast.action.stack.within-viewport',
  JSON.stringify(stacked.items.map((item) => Math.round(item.itemRight - item.viewportWidth))),
);
check(
  stacked.items.every(
    (item) => item.actionRight !== null && item.actionRight <= item.itemRight + 1,
  ),
  'toast.action.stack.button-inside',
  JSON.stringify(stacked.items.map((item) => [item.actionRight, item.itemRight])),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── G4. 320px 窄屏：长消息 + 行动按钮不横向溢出 ───────────
await page.setViewportSize({ width: 320, height: 700 });
await page.evaluate(() => {
  window.__toastApi.pushToast('已删除标注：这是一个非常非常长的标注名称，用来验证窄屏换行策略', {
    duration: 0,
    actionLabel: '撤销',
    onAction: () => {},
  });
});
await page.waitForTimeout(320);
const narrow = await read();
const narrowItem = narrow.items[0];
check(
  narrowItem !== undefined && narrowItem.itemRight <= 320 + 1,
  'toast.action.narrow.viewport',
  String(narrowItem?.itemRight),
);
check(
  (narrowItem?.docScrollWidth ?? 0) <= 320 + 1,
  'toast.action.narrow.no-page-overflow',
  String(narrowItem?.docScrollWidth),
);
await page.evaluate(() => window.__toastApi.clearToasts());
await page.setViewportSize({ width: 1200, height: 900 });
await page.waitForTimeout(200);

// ── H. 稳定性 ─────────────────────────────────────────────
checkNoConsoleErrors();
reporter.finish();
await browser.close();
process.exit(reporter.failures.length === 0 ? 0 : 1);
