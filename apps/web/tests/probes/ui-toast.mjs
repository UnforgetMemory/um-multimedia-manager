/**
 * UiToaster 实测（核心语义）：同屏上限（超限顶掉最旧）、容器不套 aria-live（避免嵌套 live region
 * 双重播报）、每条自带 role/aria-live 且 tone 对应 polite/assertive、几何与文案、悬停暂停、
 * 关闭按钮、深色/强制色主题。行动按钮与浮层集成在 `ui-toast-actions.mjs`（ADR-071 拆分）。
 */
import {
  page,
  browser,
  push,
  read,
  check,
  reporter,
  SHOTS,
  checkNoConsoleErrors,
} from './helpers/toast-lab.mjs';

// ── A. 上限：连推 7 条（duration=0 不自动关）────────────────
for (let index = 1; index <= 7; index += 1) await push(`提示 ${index}`, { duration: 0 });
await page.waitForTimeout(260);
const capped = await read();
check(capped.containerExists, 'toast.container', '容器存在');
check(capped.count === 5, 'toast.cap', `同屏 ${capped.count} 条`);
check(
  capped.items.map((item) => item.text).join('|') === '提示 3|提示 4|提示 5|提示 6|提示 7',
  'toast.cap.drops-oldest',
  capped.items.map((item) => item.text).join('|'),
);

// ── B. live region：容器不套，每条自带 ────────────────────
check(
  capped.containerAriaLive === null,
  'toast.container.no-live',
  String(capped.containerAriaLive),
);
check(capped.containerRole === null, 'toast.container.no-role', String(capped.containerRole));
check(
  capped.items.every((item) => item.role === 'status' && item.ariaLive === 'polite'),
  'toast.info.polite',
  JSON.stringify(capped.items.map((item) => `${item.role}/${item.ariaLive}`)),
);
check(
  capped.items.every((item) => item.nestedLive === false),
  'toast.no-nested-live',
  JSON.stringify(capped.items.map((item) => item.nestedLive)),
);

// ── C. warn/error：assertive + role=alert ──────────────────
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);
await push('失败提示', { tone: 'error', duration: 0 });
await push('警告提示', { tone: 'warn', duration: 0 });
await push('成功提示', { tone: 'success', duration: 0 });
await page.waitForTimeout(260);
const tones = await read();
const toneMap = Object.fromEntries(
  tones.items.map((item) => [item.text, `${item.role}/${item.ariaLive}`]),
);
check(tones.count === 3, 'toast.tones.count', String(tones.count));
check(toneMap['失败提示'] === 'alert/assertive', 'toast.error.assertive', toneMap['失败提示']);
check(toneMap['警告提示'] === 'alert/assertive', 'toast.warn.assertive', toneMap['警告提示']);
check(toneMap['成功提示'] === 'status/polite', 'toast.success.polite', toneMap['成功提示']);

// 与 UiAlert 同一套 tone 图标（强制色下唯一的严重度线索）
const TONE_SHAPES = { error: 2, warn: 3, success: 1, info: 3 };
check(
  tones.items.every((item) => {
    const sig = item.iconSig ?? '';
    return sig !== '' && sig.split('|').length === TONE_SHAPES[item.dataTone];
  }),
  'toast.tone-icons',
  JSON.stringify(tones.items.map((item) => [item.dataTone, item.iconSig?.split('|').length])),
);
check(
  new Set(tones.items.map((item) => item.iconSig)).size === tones.items.length,
  'toast.tone-icon-distinct',
  JSON.stringify(tones.items.map((item) => item.iconSig)),
);

// ── D. 几何与文案 ──────────────────────────────────────────
check(tones.fixed === 'fixed', 'toast.geometry.fixed', String(tones.fixed));
check(tones.bottom === '20px', 'toast.geometry.bottom', String(tones.bottom));
check(
  tones.items.every((item) => item.radius === '12px'),
  'toast.geometry.radius',
  tones.items[0]?.radius,
);
check(
  tones.items.every((item) => item.maxWidth === '448px'),
  'toast.geometry.max-width',
  tones.items[0]?.maxWidth,
);
check(
  tones.items.every((item) => item.closeLabel === '关闭提示'),
  'toast.close-label',
  tones.items[0]?.closeLabel,
);

// ── E. 悬停暂停：hover 越过截止时间仍不消失，移出后恢复 ────
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);
await push('暂停验证', { duration: 500 });
await page.waitForTimeout(120);
await page.locator('#ui-probe > div').hover();
await page.waitForTimeout(900); // 远超 500ms 截止时间
const paused = await read();
check(paused.count === 1, 'toast.pause.hover-holds', String(paused.count));
await page.mouse.move(5, 400);
await page.waitForTimeout(700);
const resumed = await read();
check(resumed.count === 0, 'toast.pause.resume-dismisses', String(resumed.count));

// ── F. 关闭按钮可点 ───────────────────────────────────────
await push('手动关闭', { duration: 0 });
await page.waitForTimeout(220);
await page.locator('#ui-probe > div').getByRole('button', { name: '关闭提示' }).first().click();
await page.waitForTimeout(260);
const dismissed = await read();
check(dismissed.count === 0, 'toast.close-button', String(dismissed.count));

// ── G. dark 主题：边框/文本可读 ───────────────────────────
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.classList.add('dark');
});
await push('深色提示', { duration: 0 });
await page.waitForTimeout(260);
const dark = await read();
check(dark.items.length === 1, 'toast.dark.count', String(dark.items.length));
check(
  dark.items[0]?.bg !== dark.items[0]?.color,
  'toast.dark.distinct',
  `${dark.items[0]?.bg}/${dark.items[0]?.color}`,
);
await page.screenshot({
  path: `${SHOTS}/ui-toast-dark.png`,
  clip: { x: 300, y: 600, width: 620, height: 280 },
});
// 行动按钮在暗色下：文本继承 toast 色（曾因 UA 默认色被 axe 判 serious），对比度必须 ≥4.5
await page.evaluate(() => {
  window.__toastApi.pushToast('已删除标注（暗色）', {
    duration: 0,
    actionLabel: '撤销',
    onAction: () => {},
  });
});
await page.waitForTimeout(240);
const darkAction = await read();
const darkActionItem = darkAction.items.find((item) => item.actionLabel === '撤销');
check(
  Boolean(darkActionItem),
  'toast.action.dark.exists',
  JSON.stringify(darkAction.items.map((item) => item.actionLabel)),
);
check(
  (darkActionItem?.actionContrast ?? 0) >= 4.5,
  'toast.action.dark.contrast',
  String(darkActionItem?.actionContrast),
);
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
  window.__toastApi.clearToasts();
});

// ── G2. 强制色：行动按钮仍有可辨边界 ─────────────────────
await page.emulateMedia({ forcedColors: 'active' });
await page.evaluate(() => {
  window.__toastApi.pushToast('已删除标注（强色）', {
    duration: 0,
    actionLabel: '撤销',
    onAction: () => {},
  });
});
await page.waitForTimeout(260);
const forcedAction = await read();
const forcedItem = forcedAction.items.find((item) => item.actionLabel === '撤销');
check(
  Boolean(forcedItem),
  'toast.action.forced.exists',
  JSON.stringify(forcedAction.items.map((item) => item.actionLabel)),
);
check(
  Number.parseFloat(forcedItem?.actionBorderWidth ?? '0') >= 1,
  'toast.action.forced.border',
  String(forcedItem?.actionBorderWidth),
);
await page.emulateMedia({ forcedColors: 'none' });
await page.evaluate(() => window.__toastApi.clearToasts());
await page.waitForTimeout(200);

// ── H. 稳定性 ─────────────────────────────────────────────
checkNoConsoleErrors();
reporter.finish();
await browser.close();
process.exit(reporter.failures.length === 0 ? 0 : 1);
