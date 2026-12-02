/**
 * @umm/web-ui 原语交互态实测（上午 A–C 段；拆分见 ADR-067）。
 *
 * 覆盖：
 *  A. UA 默认样式（不引 preflight 的消费方）：buttonface / Arial / 2px 黑边
 *  B. focus-visible 环：2px solid 品牌色、offset 1–2px、不参与 transition（含 Dialog/Drawer 插槽内原生按钮）
 *  C. 状态矩阵：hover / active / disabled（无残留 hover）/ loading / invalid，四个 Button variant 全覆盖
 *  F. UiKbd：画廊内两种尺寸、等宽字体、边框可辨
 *
 * 页面 setup（浏览器/画廊/挂载/页内工具）在 `helpers/lab.mjs`；对比度与浮层各在独立探针。
 */
import { page, check, reporter, SHOTS } from './helpers/lab.mjs';

async function auditUa(label) {
  const rows = await page.evaluate(() => {
    const gallery = [...document.querySelectorAll('h2')].find(
      (h) => h.textContent.trim() === '组件画廊',
    )?.parentElement;
    const nodes = [
      ...document.querySelectorAll(
        '#ui-probe button, #ui-probe input, #ui-probe select, #ui-probe textarea',
      ),
      ...(gallery ? gallery.querySelectorAll('button, input, select, textarea') : []),
    ].filter((el) => !el.closest('[data-probe]') || true);
    const bodyFont = getComputedStyle(document.body).fontFamily;
    return nodes.map((el) => {
      const s = getComputedStyle(el);
      const classes = [...el.classList];
      return {
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 12),
        font: s.fontFamily,
        bodyFont,
        bg: s.backgroundColor,
        border: `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,
        borderStyle: s.borderTopStyle,
        borderWidth: s.borderTopWidth,
        borderColor: s.borderTopColor,
        hasBgClass: classes.some((c) => /^bg-/.test(c)),
        hasBorderClass: classes.some((c) => /^border/.test(c)),
        hasFontClass: classes.some((c) => c.includes('font-family:inherit')),
      };
    });
  });
  const bad = rows.filter(
    (r) =>
      r.font !== r.bodyFont ||
      /Arial/i.test(r.font) ||
      r.borderStyle === 'outset' ||
      (r.borderWidth === '2px' && r.borderColor === 'rgb(0, 0, 0)') ||
      (r.tag === 'button' && (!r.hasBgClass || !r.hasBorderClass)) ||
      !r.hasFontClass,
  );
  check(rows.length > 0, `ua.${label}.nonempty`, `rows=${rows.length}`);
  check(bad.length === 0, `ua.${label}`, JSON.stringify(bad.slice(0, 4)));
  return { total: rows.length, bad: bad.length };
}

/* ------------------------------------------------------------------ */
/* B. focus-visible 环（键盘 Tab）                                      */

const RING = {
  style: 'solid',
  width: '2px',
  offsetMin: 1,
  offsetMax: 2,
};

async function auditTabRings(label) {
  await page.mouse.move(5, 5);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Home');
  const rows = [];
  let firstKey = '';
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const row = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const ringOf = (node) => {
        const s = getComputedStyle(node);
        return {
          style: s.outlineStyle,
          width: s.outlineWidth,
          color: s.outlineColor,
          offset: s.outlineOffset,
          transition: s.transitionProperty,
          duration: s.transitionDuration,
        };
      };
      const visible = (ring) => ring && ring.style !== 'none' && parseFloat(ring.width) > 0;
      const self = ringOf(el);
      const parent = el.parentElement ? ringOf(el.parentElement) : null;
      // Checkbox 等「input + 自绘方框」结构：环在同级视觉层上
      const sibling = el.parentElement
        ? [...el.parentElement.children]
            .filter((node) => node !== el)
            .map(ringOf)
            .find(visible)
        : null;
      const which = visible(self)
        ? 'self'
        : visible(parent)
          ? 'parent'
          : visible(sibling)
            ? 'sibling'
            : 'none';
      const ring =
        which === 'self'
          ? self
          : which === 'parent'
            ? parent
            : which === 'sibling'
              ? sibling
              : null;
      if (ring) ring.via = which;
      return {
        tag: el.tagName.toLowerCase(),
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 14),
        which,
        ring,
        inTable: el.tagName.toLowerCase() === 'tr' || !!el.closest('[data-probe^="table"]'),
      };
    });
    if (!row) continue;
    rows.push(row);
    const key = `${row.tag}:${row.label}`;
    if (i > 0 && key === firstKey) break;
    if (!firstKey) firstKey = key;
  }
  const missing = rows.filter((r) => !r.ring);
  const bad = rows
    .filter((r) => r.ring)
    .filter((r) => {
      if (r.ring.style !== RING.style || parseFloat(r.ring.width) !== 2) return true;
      const offset = parseFloat(r.ring.offset);
      // 表格行用内嵌环（-2px）避免被 overflow-x-auto 容器裁切；其余控件要求 1–2px 外环
      const offsetOk = r.inTable
        ? offset <= -1 && offset >= -2
        : offset >= RING.offsetMin && offset <= RING.offsetMax;
      if (!offsetOk) return true;
      return /(outline|all)/.test(r.ring.transition) && r.ring.duration !== '0s';
    });
  check(rows.length >= 30, `focus.${label}.visited`, `visited=${rows.length}`);
  check(missing.length === 0, `focus.${label}.missing`, JSON.stringify(missing.slice(0, 4)));
  check(bad.length === 0, `focus.${label}.ring-spec`, JSON.stringify(bad.slice(0, 4)));
  return { visited: rows.length, missing: missing.length, bad: bad.length };
}

/* ------------------------------------------------------------------ */
/* C. 状态矩阵                                                          */

/* ------------------------------------------------------------------ */
const STATE_IDS = [
  'button-primary',
  'button-secondary',
  'button-ghost',
  'button-danger',
  'chip',
  'chip-pressed',
  'segmented',
  'input',
  'input-invalid',
  'textarea',
  'textarea-invalid',
  'select',
  'select-invalid',
];

async function center(id, selectorOverride) {
  const loc = selectorOverride
    ? page.locator(`[data-probe="${id}"] ${selectorOverride}`).first()
    : page
        .locator(
          `[data-probe="${id}"] button, [data-probe="${id}"] input, [data-probe="${id}"] textarea, [data-probe="${id}"] select`,
        )
        .first();
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const box = await loc.boundingBox();
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
}

function diff(a, b, keys) {
  return keys.filter((k) => a[k] !== b[k]).map((k) => `${k}:${a[k]}→${b[k]}`);
}

async function auditStates(label) {
  // hover：每个**未选中**的可交互控件必须有可见变化。
  // 已选中项（aria-pressed/aria-current/aria-selected）不需要 hover 反馈——状态已由选中态表达，
  // 否则会把"滑动指示器选中项没有 hover 样式"误报成缺陷。
  for (const id of STATE_IDS) {
    if (id === 'segmented') continue; // 见下方 segmented 专用断言
    const selected = await page.evaluate((i) => {
      const ids = [
        'button',
        'input',
        'textarea',
        'select',
        '[role="slider"]',
        '[role="combobox"]',
        '[role="tab"]',
      ];
      const el = document.querySelector(`[data-probe="${i}"]` + ' ' + ids.join(', '));
      if (!el) return false;
      return (
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-current') === 'page' ||
        el.getAttribute('aria-selected') === 'true'
      );
    }, id);
    if (selected) continue;
    const before = await page.evaluate((i) => window.__read(i), id);
    // 分段控件用「未选中项」验证 hover（选中项状态已由选中态表达，不需要 hover 反馈）
    const c = await center(id, id === 'segmented' ? 'button[aria-pressed="false"]' : undefined);
    if (!c) continue;
    await page.mouse.move(c.x, c.y);
    await page.waitForTimeout(260);
    const after = await page.evaluate((i) => window.__read(i), id);
    const changed = diff(before.self, after.self, [
      'bg',
      'borderColor',
      'color',
      'filter',
      'shadow',
    ]);
    const wrapperChanged = diff(before.parent, after.parent, [
      'bg',
      'borderColor',
      'color',
      'filter',
      'shadow',
    ]);
    check(
      changed.length + wrapperChanged.length > 0,
      `state.${label}.hover.${id}`,
      `no visible change`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(200);
  }

  // segmented 专用：未选中项 hover 必须变成 --ui-ink（滑动指示器样式下按钮透明，通用 diff 不可靠）
  {
    const target = page.locator('[data-probe="segmented"] button[aria-pressed="false"]').first();
    await target.scrollIntoViewIfNeeded();
    const box2 = await target.boundingBox();
    const ink = await page.evaluate(() => window.__token('--ui-ink'));
    await page.mouse.move(5, 5);
    await page.waitForTimeout(180);
    const baseColor = await target.evaluate((el) => getComputedStyle(el).color);
    if (box2) {
      await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
      await page.waitForTimeout(280);
    }
    const hoverColor = await target.evaluate((el) => getComputedStyle(el).color);
    check(
      baseColor !== hoverColor && hoverColor === ink,
      `state.${label}.hover.segmented`,
      `${baseColor} -> ${hoverColor}（期望 ${ink}）`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(150);
  }

  // loading：同一按钮在 loading 前后几何不得变化（spinner 覆盖、文案只隐藏不塌陷）
  {
    const loadingButton = await page.evaluate(() => {
      const el = document.querySelector('[data-probe="button-loading"] button');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    const normalButton = await page.evaluate(() => {
      const el = document.querySelector('[data-probe="button-primary"] button');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    if (loadingButton && normalButton) {
      const loadingBox = await page.evaluate(() => {
        const el = document.querySelector('[data-probe="button-loading"] button');
        const rect = el.getBoundingClientRect();
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      check(
        loadingBox.height === normalButton.height,
        'button.loading.same-height',
        `${loadingBox.height} vs ${normalButton.height}`,
      );
      check(loadingBox.width > 0, 'button.loading.width', String(loadingBox.width));
    }
  }

  // active：hover 态 → 按下态必须再变化（Tailwind v4 的 translate-y 走 `translate` 属性）
  for (const id of [
    'button-primary',
    'button-secondary',
    'button-ghost',
    'button-danger',
    'chip',
    'segmented',
  ]) {
    const c = await center(id);
    if (!c) continue;
    await page.mouse.move(c.x, c.y);
    await page.waitForTimeout(260);
    const hover = await page.evaluate((i) => window.__read(i), id);
    await page.mouse.down();
    await page.waitForTimeout(220);
    const after = await page.evaluate((i) => window.__read(i), id);
    await page.mouse.up();
    const changed = diff(hover.self, after.self, [
      'translate',
      'transform',
      'bg',
      'borderColor',
      'filter',
      'shadow',
      'opacity',
    ]);
    check(changed.length > 0, `state.${label}.active.${id}`, 'no press feedback');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(150);
  }

  // disabled：整组 variant 均无 hover 残留 + 指针禁用
  const disabledIds = [
    'button-disabled-primary',
    'button-disabled-secondary',
    'button-disabled-ghost',
    'button-disabled-danger',
    'chip-disabled',
    'segmented-disabled',
    'input-disabled',
    'textarea-disabled',
    'select-disabled',
  ];
  for (const id of disabledIds) {
    const before = await page.evaluate((i) => window.__read(i), id);
    const c = await center(id);
    if (c) {
      await page.mouse.move(c.x, c.y);
      await page.waitForTimeout(260);
    }
    const after = await page.evaluate((i) => window.__read(i), id);
    const changed = [
      ...diff(before.self, after.self, [
        'bg',
        'borderColor',
        'color',
        'filter',
        'shadow',
        'transform',
        'translate',
      ]),
      ...diff(before.parent, after.parent, [
        'bg',
        'borderColor',
        'color',
        'filter',
        'shadow',
        'transform',
        'translate',
      ]),
    ];
    check(changed.length === 0, `state.${label}.disabled-hover.${id}`, changed.join('; '));
    const pe = after.self.pointerEvents;
    const isForm = ['input', 'textarea', 'select'].includes(id.split('-')[0]);
    if (!isForm)
      check(pe === 'none', `state.${label}.disabled-pointer.${id}`, `pointer-events=${pe}`);
    check(
      Number(after.self.opacity) < 1 || Number(after.parent?.opacity) < 1,
      `state.${label}.disabled-opacity.${id}`,
      `opacity=${after.self.opacity}/${after.parent?.opacity}`,
    );
    await page.mouse.move(5, 5);
    await page.waitForTimeout(120);
  }

  // loading：disabled + aria-busy + 转圈
  const loading = await page.evaluate(() => {
    const item = document.querySelector('[data-probe="button-loading"]');
    const btn = item.querySelector('button');
    return {
      disabled: btn.disabled,
      busy: btn.getAttribute('aria-busy'),
      spinner: !!btn.querySelector('.animate-spin'),
      label: btn.textContent.trim(),
    };
  });
  check(
    loading.disabled === true &&
      loading.busy === 'true' &&
      loading.spinner &&
      loading.label.length > 0,
    `state.${label}.loading`,
    JSON.stringify(loading),
  );

  // invalid：border 走 danger 令牌 + aria-invalid
  for (const id of ['input-invalid', 'textarea-invalid', 'select-invalid']) {
    const row = await page.evaluate((i) => window.__read(i), id);
    const danger = await page.evaluate(() => window.__token('--ui-danger'));
    const target = id.startsWith('input') ? row.parent : row.self;
    check(
      target.borderColor === danger,
      `state.${label}.invalid-border.${id}`,
      `${target.borderColor} != ${danger}`,
    );
    check(
      row.self.ariaInvalid === 'true',
      `state.${label}.invalid-aria.${id}`,
      String(row.self.ariaInvalid),
    );
  }
}

/* ------------------------------------------------------------------ */
/* D. 对比度                                                            */

/* ------------------------------------------------------------------ */
/* 执行：light / dark 各跑一遍 A–C，再查画廊里的 UiKbd                    */
/* ------------------------------------------------------------------ */
const summary = {};
for (const theme of ['light', 'dark']) {
  await page.evaluate((t) => {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await page.waitForTimeout(250);
  console.log(`\n== ${theme} ==`);
  const ua = await auditUa(theme);
  const focus = await auditTabRings(theme);
  await auditStates(theme);
  summary[theme] = { ...ua, ...focus };
  await page.screenshot({ path: `${SHOTS}/ui-states-${theme}.png`, fullPage: false });
}

/* F. UiKbd（键帽）：画廊内两种尺寸、等宽字体、边框可辨                  */
/* ------------------------------------------------------------------ */
const kbdRows = await page.evaluate(() => {
  const gallery = [...document.querySelectorAll('h2')].find(
    (h) => h.textContent.trim() === '组件画廊',
  )?.parentElement;
  if (!gallery) return null;
  return [...gallery.querySelectorAll('kbd')].map((el) => {
    const s = getComputedStyle(el);
    return {
      height: Math.round(el.getBoundingClientRect().height),
      font: s.fontFamily,
      borderWidth: Number.parseFloat(s.borderTopWidth),
      radius: Number.parseFloat(s.borderTopLeftRadius),
    };
  });
});
check(Boolean(kbdRows && kbdRows.length >= 3), 'kbd.gallery.count', JSON.stringify(kbdRows));
check(
  (kbdRows ?? []).every((row) => /mono|Menlo|Consolas/i.test(row.font)),
  'kbd.font.mono',
  JSON.stringify((kbdRows ?? []).map((row) => row.font)),
);
check(
  (kbdRows ?? []).filter((row) => row.height === 20).length >= 2 &&
    (kbdRows ?? []).some((row) => row.height === 28),
  'kbd.size.scale',
  JSON.stringify((kbdRows ?? []).map((row) => row.height)),
);
check(
  (kbdRows ?? []).every((row) => row.borderWidth >= 1 && row.radius >= 6),
  'kbd.surface.bordered',
  JSON.stringify((kbdRows ?? []).map((row) => [row.borderWidth, row.radius])),
);

reporter.finish({ summary });
process.exit(reporter.failures.length === 0 ? 0 : 1);
