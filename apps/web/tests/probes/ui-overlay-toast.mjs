/**
 * @umm/web-ui 浮层与 Toast 实测（原 `ui-states.mjs` E–G 段；拆分见 ADR-067）。
 *
 * 覆盖：
 *  E. Dialog / Drawer 内部按钮环 + 焦点陷阱
 *  F. Toaster 关闭钮
 *  G. 新原语：Checkbox / Skeleton / Nav / Table
 */
import { page, check, reporter } from './helpers/lab.mjs';
import { setTheme } from './helpers/theme.mjs';

/* ------------------------------------------------------------------ */
/* E. Dialog / Drawer 内部按钮环 + 焦点陷阱                              */
/* ------------------------------------------------------------------ */
async function auditOverlay(label) {
  const brand = await page.evaluate(() => window.__token('--ui-brand'));
  const readActive = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 10),
        inDialog: !!el.closest('[role="dialog"]'),
        ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        offset: s.outlineOffset,
      };
    });

  // Dialog：插槽末尾追加原生 <button>，全程键盘 Tab 到达（覆盖焦点陷阱路径）
  await page.getByRole('button', { name: '打开对话框' }).click();
  await page.waitForTimeout(400);
  const dialog = page.locator('[role="dialog"]');
  check((await dialog.count()) === 1, `overlay.${label}.dialog-open`);
  await page.evaluate(() => {
    const panel = document.querySelector('[role="dialog"]');
    const btn = document.createElement('button');
    btn.id = '__native_probe';
    btn.textContent = '原生按钮';
    panel.appendChild(btn);
  });
  const rows = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    rows.push(await readActive());
  }
  const inDialog = rows.filter((r) => r.inDialog);
  check(inDialog.length === rows.length, `overlay.${label}.dialog-trapped`, JSON.stringify(rows));
  const dialogButtons = inDialog.filter((r) => r.tag === 'button');
  check(dialogButtons.length >= 3, `overlay.${label}.dialog-buttons`, JSON.stringify(inDialog));
  check(
    dialogButtons.every(
      (r) => r.style === 'solid' && parseFloat(r.width) === 2 && r.color === brand,
    ),
    `overlay.${label}.dialog-rings`,
    JSON.stringify(dialogButtons.filter((r) => r.color !== brand || r.width !== '2px')),
  );
  const native = rows.find((r) => r.id === '__native_probe');
  check(
    !!native &&
      native.style === 'solid' &&
      parseFloat(native.width) === 2 &&
      native.color === brand,
    `overlay.${label}.dialog-native-ring`,
    JSON.stringify(native),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await dialog.count()) === 0, `overlay.${label}.dialog-escape`);
  const focusBack = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check(focusBack === '打开对话框', `overlay.${label}.dialog-focus-return`, String(focusBack));

  // Drawer：同样用 Tab（上次失败正是 mouse 模态下 programmatic focus 不匹配 :focus-visible）
  await page.getByRole('button', { name: '打开抽屉' }).click();
  await page.waitForTimeout(400);
  const drawer = page.locator('aside[role="dialog"]');
  check((await drawer.count()) === 1, `overlay.${label}.drawer-open`);
  await page.evaluate(() => {
    const panel = document.querySelector('aside[role="dialog"]');
    const btn = document.createElement('button');
    btn.id = '__drawer_probe';
    btn.textContent = '抽屉按钮';
    panel.appendChild(btn);
  });
  await page.keyboard.press('Tab');
  const drawerRows = [];
  for (let i = 0; i < 4; i++) {
    drawerRows.push(await readActive());
    if (i < 3) await page.keyboard.press('Tab');
  }
  check(
    drawerRows.every((r) => r.inDialog),
    `overlay.${label}.drawer-trapped`,
    JSON.stringify(drawerRows),
  );
  const drawerButtons = drawerRows.filter((r) => r.tag === 'button');
  check(drawerButtons.length >= 2, `overlay.${label}.drawer-buttons`, JSON.stringify(drawerRows));
  check(
    drawerButtons.every(
      (r) => r.style === 'solid' && parseFloat(r.width) === 2 && r.color === brand,
    ),
    `overlay.${label}.drawer-rings`,
    JSON.stringify(drawerButtons.filter((r) => r.color !== brand || r.width !== '2px')),
  );
  const drawerNative = drawerRows.find((r) => r.id === '__drawer_probe');
  check(
    !!drawerNative &&
      drawerNative.style === 'solid' &&
      parseFloat(drawerNative.width) === 2 &&
      drawerNative.color === brand,
    `overlay.${label}.drawer-native-ring`,
    JSON.stringify(drawerNative),
  );
  check(
    drawerRows.some((r) => (r.label || '').includes('关闭抽屉')),
    `overlay.${label}.drawer-consumer-button`,
    JSON.stringify(drawerRows.map((r) => r.label)),
  );
  // 焦点陷阱：Tab 越过最后一个可聚焦元素后回到第一个
  check(
    drawerRows[0].id === drawerRows[2].id,
    `overlay.${label}.drawer-trap`,
    JSON.stringify(drawerRows.map((r) => r.id || r.text)),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await drawer.count()) === 0, `overlay.${label}.drawer-escape`);
  const drawerBack = await page.evaluate(() => document.activeElement?.textContent?.trim());
  check(drawerBack === '打开抽屉', `overlay.${label}.drawer-focus-return`, String(drawerBack));
}

/* ------------------------------------------------------------------ */
/* F. Toaster 关闭钮                                                     */
/* ------------------------------------------------------------------ */
async function auditToaster(label) {
  await page.getByRole('button', { name: 'warn', exact: true }).click();
  await page.waitForTimeout(400);
  const close = page.locator('button[aria-label="关闭提示"]').first();
  check((await close.count()) === 1, `toaster.${label}.present`);
  // 先按一次 Tab 切到键盘模态，再聚焦关闭钮，确保 :focus-visible 成立
  await page.keyboard.press('Tab');
  const row = await close.evaluate((el) => {
    el.focus();
    const s = getComputedStyle(el);
    return {
      ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
      transition: s.transitionProperty,
      font: s.fontFamily,
      bodyFont: getComputedStyle(document.body).fontFamily,
      bg: s.backgroundColor,
      focusVisible: el.matches(':focus-visible'),
    };
  });
  check(row.focusVisible, `toaster.${label}.focus-visible`, String(row.focusVisible));
  check(/^solid 2px .+ (1|2)px$/.test(row.ring), `toaster.${label}.ring`, JSON.stringify(row));
  check(!/(outline|all)/.test(row.transition), `toaster.${label}.transition`, row.transition);
  check(row.font === row.bodyFont, `toaster.${label}.font`, row.font);
  await page.getByRole('button', { name: '关闭提示' }).first().click();
  await page.waitForTimeout(200);
}

/* ------------------------------------------------------------------ */
/* G. 新原语：Checkbox / Skeleton / Nav / Table                          */
/* ------------------------------------------------------------------ */
async function auditNewPrimitives(label) {
  const tokens = await page.evaluate(() => ({
    brand: window.__token('--ui-brand'),
    brandSolid: window.__token('--ui-brand-solid'),
    brandSolidInk: window.__token('--ui-brand-solid-ink'),
    ink: window.__token('--ui-ink'),
    inkSoft: window.__token('--ui-ink-soft'),
    muted: window.__token('--ui-muted'),
    page: window.__token('--ui-page'),
    surface2: window.__token('--ui-surface-2'),
  }));
  const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);

  /* Checkbox：三态 + hint/aria-describedby */
  const cb = await page.evaluate(() => {
    const read = (id) => {
      const item = document.querySelector(`[data-probe="${id}"]`);
      const input = item.querySelector('input[type="checkbox"]');
      const box = input.parentElement.querySelector('span');
      const icon = input.parentElement.querySelector('svg');
      const hint = item.querySelector('span[id]');
      const s = (el) => getComputedStyle(el);
      return {
        checked: input.checked,
        disabled: input.disabled,
        boxW: s(box).width,
        boxH: s(box).height,
        radius: s(box).borderTopLeftRadius,
        bg: s(box).backgroundColor,
        border: s(box).borderTopColor,
        opacity: s(box).opacity,
        iconOpacity: s(icon).opacity,
        iconColor: s(icon).color,
        hintId: hint?.id ?? '',
        describedBy: input.getAttribute('aria-describedby'),
        font: s(input).fontFamily,
      };
    };
    return {
      unchecked: read('checkbox'),
      checked: read('checkbox-checked'),
      disabled: read('checkbox-disabled'),
      hint: read('checkbox-hint'),
    };
  });
  check(
    cb.unchecked.boxW === '16px' && cb.unchecked.boxH === '16px',
    `new.${label}.checkbox.size`,
    `${cb.unchecked.boxW}x${cb.unchecked.boxH}`,
  );
  check(cb.unchecked.radius === '4px', `new.${label}.checkbox.radius`, cb.unchecked.radius);
  check(
    cb.unchecked.iconOpacity === '0',
    `new.${label}.checkbox.unchecked.icon`,
    cb.unchecked.iconOpacity,
  );
  check(
    cb.checked.bg === tokens.brandSolid,
    `new.${label}.checkbox.checked.bg`,
    `${cb.checked.bg} != ${tokens.brandSolid}`,
  );
  check(
    cb.checked.iconOpacity === '1',
    `new.${label}.checkbox.checked.icon`,
    cb.checked.iconOpacity,
  );
  check(
    cb.checked.iconColor === tokens.brandSolidInk,
    `new.${label}.checkbox.checked.icon-color`,
    cb.checked.iconColor,
  );
  check(
    cb.disabled.disabled === true && Number(cb.disabled.opacity) === 0.5,
    `new.${label}.checkbox.disabled`,
    JSON.stringify({ disabled: cb.disabled.disabled, opacity: cb.disabled.opacity }),
  );
  check(
    cb.unchecked.hintId !== '' && cb.unchecked.describedBy === cb.unchecked.hintId,
    `new.${label}.checkbox.describedby`,
    JSON.stringify({ id: cb.unchecked.hintId, describedBy: cb.unchecked.describedBy }),
  );
  check(
    cb.hint.hintId !== '' && cb.hint.describedBy === cb.hint.hintId,
    `new.${label}.checkbox.hint`,
    JSON.stringify({ id: cb.hint.hintId, describedBy: cb.hint.describedBy }),
  );
  check(
    cb.unchecked.font === bodyFont && !/Arial/i.test(cb.unchecked.font),
    `new.${label}.checkbox.font`,
    cb.unchecked.font,
  );

  // 焦点环 + Space 切换（键盘模态）
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('[data-probe="checkbox"] input').focus());
  await page.waitForTimeout(220);
  const cbFocus = await page.evaluate(() => {
    const input = document.querySelector('[data-probe="checkbox"] input');
    const box = input.parentElement.querySelector('span');
    const s = getComputedStyle(box);
    return {
      ring: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`,
      transition: s.transitionProperty,
    };
  });
  check(
    cbFocus.ring === `solid 2px ${tokens.brand} 2px`,
    `new.${label}.checkbox.focus-ring`,
    cbFocus.ring,
  );
  check(
    !/(outline|all)/.test(cbFocus.transition),
    `new.${label}.checkbox.focus-transition`,
    cbFocus.transition,
  );
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  const afterSpace = await page.evaluate(() => {
    const input = document.querySelector('[data-probe="checkbox"] input');
    const box = input.parentElement.querySelector('span');
    return {
      checked: input.checked,
      model: window.__checkboxModel,
      bg: getComputedStyle(box).backgroundColor,
    };
  });
  check(
    afterSpace.checked === true && afterSpace.model === true,
    `new.${label}.checkbox.space`,
    JSON.stringify(afterSpace),
  );
  check(afterSpace.bg === tokens.brandSolid, `new.${label}.checkbox.space.bg`, afterSpace.bg);
  await page.keyboard.press('Space');
  await page.waitForTimeout(180);
  check(
    (await page.evaluate(() => document.querySelector('[data-probe="checkbox"] input').checked)) ===
      false,
    `new.${label}.checkbox.space-back`,
  );

  /* Skeleton：单行/多行 + 动效 + reduced-motion */
  const sk = await page.evaluate(() => {
    const read = (id) => {
      const root = document.querySelector(`[data-probe="${id}"]`).firstElementChild;
      const bars = [...root.querySelectorAll(':scope > span')];
      const s = (el) => getComputedStyle(el);
      return {
        count: bars.length,
        heights: bars.map((b) => s(b).height),
        widths: bars.map((b) => s(b).width),
        anim: bars.map((b) => s(b).animationName),
        ariaHidden: root.getAttribute('aria-hidden'),
        role: root.getAttribute('role'),
        bg: s(bars[0]).backgroundColor,
      };
    };
    return { single: read('skeleton'), multi: read('skeleton-lines') };
  });
  check(sk.single.count === 1, `new.${label}.skeleton.single-count`, String(sk.single.count));
  check(sk.single.bg === tokens.surface2, `new.${label}.skeleton.bg`, sk.single.bg);
  check(sk.multi.count === 3, `new.${label}.skeleton.lines-count`, String(sk.multi.count));
  check(
    sk.multi.heights.every((h) => h === '16px'),
    `new.${label}.skeleton.line-height`,
    JSON.stringify(sk.multi.heights),
  );
  check(sk.multi.widths[2] === '120px', `new.${label}.skeleton.last-60`, sk.multi.widths[2]);
  check(
    sk.multi.anim.every((a) => a === 'pulse'),
    `new.${label}.skeleton.pulse`,
    JSON.stringify(sk.multi.anim),
  );
  check(
    sk.multi.ariaHidden === 'true' && sk.multi.role === 'presentation',
    `new.${label}.skeleton.a11y`,
    JSON.stringify({ ariaHidden: sk.multi.ariaHidden, role: sk.multi.role }),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(180);
  const reduced = await page.evaluate(() =>
    [...document.querySelectorAll('[data-probe="skeleton-lines"] > div > span')].map(
      (b) => getComputedStyle(b).animationName,
    ),
  );
  check(
    reduced.length === 3 && reduced.every((n) => n === 'none'),
    `new.${label}.skeleton.reduced`,
    JSON.stringify(reduced),
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* Nav：aria-current / tabindex / data-* / 配色 / 焦点环 */
  const nav = await page.evaluate(() => {
    const read = (id) => {
      const root = document.querySelector(`[data-probe="${id}"] nav`);
      const buttons = [...root.querySelectorAll('button')];
      const s = (el) => getComputedStyle(el);
      return {
        ariaCurrent: buttons.map((b) => b.getAttribute('aria-current')),
        tabIndex: buttons.map((b) => b.tabIndex),
        dataView: buttons.map((b) => b.getAttribute('data-view')),
        bg: buttons.map((b) => s(b).backgroundColor),
        color: buttons.map((b) => s(b).color),
        fontSize: buttons.map((b) => s(b).fontSize),
        label: root.getAttribute('aria-label'),
      };
    };
    return { nav: read('nav'), sm: read('nav-sm') };
  });
  check(
    nav.nav.ariaCurrent.filter((v) => v === 'page').length === 1 &&
      nav.nav.ariaCurrent[1] === 'page',
    `new.${label}.nav.aria-current`,
    JSON.stringify(nav.nav.ariaCurrent),
  );
  check(
    nav.nav.tabIndex.filter((v) => v === 0).length === 1 && nav.nav.tabIndex[1] === 0,
    `new.${label}.nav.tabindex`,
    JSON.stringify(nav.nav.tabIndex),
  );
  check(
    nav.nav.dataView.join(',') === 'wall,records,options',
    `new.${label}.nav.data-view`,
    JSON.stringify(nav.nav.dataView),
  );
  check(nav.nav.label === '视图切换', `new.${label}.nav.label`, String(nav.nav.label));
  check(
    nav.nav.bg[1] === tokens.ink && nav.nav.color[1] === tokens.page,
    `new.${label}.nav.selected`,
    JSON.stringify({ bg: nav.nav.bg[1], color: nav.nav.color[1] }),
  );
  check(nav.nav.color[0] === tokens.inkSoft, `new.${label}.nav.unselected`, nav.nav.color[0]);
  check(
    nav.nav.fontSize[0] === '13px' && nav.sm.fontSize[0] === '12px',
    `new.${label}.nav.size`,
    JSON.stringify({ md: nav.nav.fontSize[0], sm: nav.sm.fontSize[0] }),
  );
  await page.keyboard.press('Tab');
  await page.evaluate(() =>
    document.querySelector('[data-probe="nav"] nav button[aria-current="page"]').focus(),
  );
  await page.waitForTimeout(220);
  const navRing = await page.evaluate(() => {
    const b = document.querySelector('[data-probe="nav"] nav button[aria-current="page"]');
    const s = getComputedStyle(b);
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
  });
  check(navRing === `solid 2px ${tokens.brand} 2px`, `new.${label}.nav.focus-ring`, navRing);

  /* Table：结构 / 选中 / 空态 / loading / 末行边框 / 横向滚动 / Enter */
  const table = await page.evaluate(() => {
    const read = (id) => {
      // 结构：外层 relative（渐隐提示层）> 滚动容器（data-ui-table-scroll）> table
      const wrap = document.querySelector(`[data-probe="${id}"] [data-ui-table-scroll]`);
      const el = wrap.querySelector('table');
      const th = [...el.querySelectorAll('thead th')];
      const rows = [...el.querySelectorAll('tbody tr')];
      const s = (node) => getComputedStyle(node);
      return {
        scope: th.map((t) => t.getAttribute('scope')),
        caption: el.querySelector('caption')?.textContent?.trim() ?? '',
        ariaSelected: rows.map((r) => r.getAttribute('aria-selected')).filter((v) => v !== null),
        rowCount: rows.length,
        firstColspan: el.querySelector('tbody td')?.getAttribute('colspan') ?? '',
        busy: el.querySelector('tbody')?.getAttribute('aria-busy'),
        lastBorder: rows.length
          ? s(rows[rows.length - 1].querySelector('td')).borderBottomWidth
          : '',
        overflowX: s(wrap).overflowX,
      };
    };
    return { table: read('table'), empty: read('table-empty'), loading: read('table-loading') };
  });
  check(
    table.table.scope.join(',') === 'col,col,col',
    `new.${label}.table.th-scope`,
    JSON.stringify(table.table.scope),
  );
  check(table.table.caption === '记录表', `new.${label}.table.caption`, table.table.caption);
  check(
    table.table.rowCount === 2 &&
      table.table.ariaSelected.filter((v) => v === 'true').length === 1 &&
      table.table.ariaSelected[1] === 'true',
    `new.${label}.table.aria-selected`,
    JSON.stringify(table.table.ariaSelected),
  );
  check(table.table.lastBorder === '0px', `new.${label}.table.last-border`, table.table.lastBorder);
  check(table.table.overflowX === 'auto', `new.${label}.table.overflow-x`, table.table.overflowX);
  check(
    table.empty.rowCount === 1 && table.empty.firstColspan === '3',
    `new.${label}.table.empty`,
    JSON.stringify({ rows: table.empty.rowCount, colspan: table.empty.firstColspan }),
  );
  check(
    table.loading.busy === 'true',
    `new.${label}.table.loading-busy`,
    String(table.loading.busy),
  );
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('[data-probe="table"] tbody tr').focus());
  await page.waitForTimeout(220);
  const tableRing = await page.evaluate(() => {
    const tr = document.querySelector('[data-probe="table"] tbody tr');
    const s = getComputedStyle(tr);
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
  });
  check(tableRing === `solid 2px ${tokens.brand} -2px`, `new.${label}.table.row-ring`, tableRing);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const tableEvents = await page.evaluate(() => [...(window.__tableEvents ?? [])]);
  check(tableEvents.includes('r1'), `new.${label}.table.enter`, JSON.stringify(tableEvents));

  return {
    checkbox: cb.unchecked.boxW,
    skeleton: `${sk.multi.count}x${sk.multi.heights[0]}`,
    nav: nav.nav.ariaCurrent.join('|'),
    table: table.table.caption,
  };
}

console.log('\n== overlay ==');
await setTheme(page, null, () => null);
await auditOverlay('light');
await auditToaster('light');

for (const theme of ['light', 'dark']) {
  await page.evaluate((t) => {
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await page.waitForTimeout(250);
  await auditNewPrimitives(theme);
}
reporter.finish();
process.exit(reporter.failures.length === 0 ? 0 : 1);
