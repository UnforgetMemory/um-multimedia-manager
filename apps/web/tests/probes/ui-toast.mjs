/**
 * UiToaster 实测：同屏上限 MAX_TOASTS（超限顶掉最旧）、容器**不套** aria-live（避免嵌套 live region
 * 双重播报）、每条自带 role/aria-live 且 tone 对应 polite/assertive、悬停暂停自动关闭、
 * 关闭按钮可点、几何（fixed 底部居中 / 圆角 popover / max-w-md）、多主题配色、console 0。
 *
 * 运行：npm run web:probes（或 node apps/web/tests/probes/ui-toast.mjs）
 * 前置：dev server 在 http://127.0.0.1:5173（UMM_WEB_URL 可覆盖）
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB_UI = fileURLToPath(new URL('../../../../packages/web-ui/src', import.meta.url));
/** 截图输出目录（test-results 已 gitignore）。 */
const SHOTS = fileURLToPath(new URL('../../test-results/probes/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });
const APP_URL = process.env.UMM_WEB_URL ?? 'http://127.0.0.1:5173/';

const failures = [];
const passes = [];
function check(ok, id, detail = '') {
  if (ok) passes.push(id);
  else {
    failures.push({ id, detail });
    console.log(`  FAIL  ${id}${detail ? ' — ' + detail : ''}`);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const mounted = await page.evaluate(async (webUi) => {
  const vueUrl = performance
    .getEntriesByType('resource')
    .map((e) => e.name)
    .find((n) => n.includes('/node_modules/.vite/deps/vue.js'));
  const vue = await import(vueUrl);
  const Toaster = (await import(`/@fs/${webUi}/toast/Toaster.vue`)).default;
  const toastApi = await import(`/@fs/${webUi}/toast/use-toast.ts`);

  const root = document.createElement('div');
  root.id = 'ui-probe';
  document.body.appendChild(root);
  vue.createApp({ render: () => vue.h(Toaster, { closeLabel: '关闭提示' }) }).mount(root);

  window.__toastApi = toastApi;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { max: toastApi.MAX_TOASTS };
}, WEB_UI);

check(mounted.max === 5, 'toast.max-export', String(mounted.max));

const push = (message, options) =>
  page.evaluate(({ text, opts }) => window.__toastApi.pushToast(text, opts), {
    text: message,
    opts: options,
  });

const read = () =>
  page.evaluate(() => {
    // 应用自身也挂了 UiToaster（同一全局队列 ⇒ DOM 里会有两份）：只读探针根内的那一份
    const container = document.querySelector('#ui-probe > div');
    const items = container ? [...container.children].filter((el) => el.tagName === 'DIV') : [];
    const style = (el) => getComputedStyle(el);
    /** 颜色对比度（WCAG 相对亮度；alpha 先合成到白底——toast 表面为不透明令牌）。 */
    const parseColor = (value) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    };
    const composite = (fg) => {
      if (!fg) return null;
      if (fg.a >= 1) return fg;
      return {
        r: fg.r * fg.a + 255 * (1 - fg.a),
        g: fg.g * fg.a + 255 * (1 - fg.a),
        b: fg.b * fg.a + 255 * (1 - fg.a),
        a: 1,
      };
    };
    const luminance = (color) => {
      if (!color) return 0;
      const channel = (value) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const contrastOf = (fgValue, bgValue) => {
      const fg = composite(parseColor(fgValue ?? ''));
      const bg = composite(parseColor(bgValue ?? ''));
      if (!fg || !bg) return null;
      const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
      return Number(((light + 0.05) / (dark + 0.05)).toFixed(2));
    };
    return {
      containerExists: container !== null,
      containerAriaLive: container?.getAttribute('aria-live') ?? null,
      containerRole: container?.getAttribute('role') ?? null,
      count: items.length,
      items: items.map((item) => {
        const action = item.querySelector('[data-toast-action]');
        return {
          text: item.textContent
            .replace('×', '')
            .replace(/[✕⚠ℹ✓]/g, '')
            .trim(),
          iconSig: (() => {
            const svg = item.querySelector('svg');
            if (!svg) return null;
            return [...svg.children]
              .map((c) => c.getAttribute('d') ?? c.getAttribute('cx') ?? '')
              .join('|');
          })(),
          dataTone: item.getAttribute('data-tone'),
          role: item.getAttribute('role'),
          ariaLive: item.getAttribute('aria-live'),
          nestedLive: item.closest('[aria-live]') !== item,
          radius: style(item).borderTopLeftRadius,
          maxWidth: style(item).maxWidth,
          closeLabel: item.querySelector('button')?.getAttribute('aria-label') ?? null,
          actionLabel: item.querySelector('[data-toast-action]')?.textContent?.trim() ?? null,
          bg: style(item).backgroundColor,
          color: style(item).color,
          actionColor: action ? style(action).color : null,
          actionBorderWidth: action ? style(action).borderTopWidth : null,
          actionContrast: action
            ? contrastOf(style(action).color, style(item).backgroundColor)
            : null,
          itemRight: Math.round(item.getBoundingClientRect().right),
          actionRight: action ? Math.round(action.getBoundingClientRect().right) : null,
          viewportWidth: window.innerWidth,
          docScrollWidth: document.documentElement.scrollWidth,
        };
      }),
      fixed: container ? style(container).position : null,
      bottom: container ? style(container).bottom : null,
    };
  });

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
check(consoleErrors.length === 0, 'toast.console', JSON.stringify(consoleErrors.slice(0, 3)));

console.log(JSON.stringify({ passes: passes.length, failures: failures.length }, null, 1));
if (failures.length) console.log('failures:', JSON.stringify(failures.slice(0, 8), null, 1));
await browser.close();
process.exit(failures.length === 0 ? 0 : 1);
