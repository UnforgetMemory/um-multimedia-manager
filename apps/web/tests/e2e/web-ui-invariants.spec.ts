/**
 * 原语级不变式（跨页面）：把 @umm/web-ui 的「无瑕疵」标准钉进 CI。
 *
 * 行为面：焦点环（含壳环/子节点环）、Rating slider 语义与 step、Checkbox Space、
 * 地标与跳转链接、系统偏好（增强对比/减弱动效）、强制色（Windows 高对比）。
 * 数据/端口编排见 `ui-probe-helpers.ts`。
 */
import { test, expect } from '@playwright/test';
import {
  boot,
  teardown,
  setTheme,
  tabTrail,
  expectBrandRings,
  expectNoOverflow,
  closeMediaFilters,
  openMediaFilters,
} from './ui-probe-helpers';

/** 控件字体检查：不得回落到 UA 默认（Arial/Times）——无 preflight 时必须显式 [font-family:inherit]。 */
async function expectNoUaFont(page: import('@playwright/test').Page): Promise<void> {
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll('button, input, select, textarea')]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 40),
        ff: getComputedStyle(el).fontFamily,
      }))
      .filter((row) => /^\s*(Arial|Times New Roman|Times)/i.test(row.ff)),
  );
  expect(offenders, `控件回落 UA 字体：${JSON.stringify(offenders.slice(0, 4))}`).toEqual([]);
}

test.describe('原语不变式（电影模块）', () => {
  test('焦点环 / Rating slider / Checkbox Space / 390 溢出 / console', async ({ page }) => {
    const booted = await boot('movies');
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      expectBrandRings(await tabTrail(page), 'light');
      await setTheme(page, 'dark');
      expectBrandRings(await tabTrail(page), 'dark');
      await setTheme(page, 'light');

      // UiSelect：自绘 combobox——展开态/活动项成立，Esc 只关弹层（不误伤页面）
      await openMediaFilters(page);
      const kindSelect = page.locator('.mv-filter-dialog [role="combobox"]').first();
      await kindSelect.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await expect(kindSelect).toHaveAttribute('aria-expanded', 'true');
      await expect(kindSelect).toHaveAttribute('aria-activedescendant', /.+/);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(kindSelect).toHaveAttribute('aria-expanded', 'false');
      await closeMediaFilters(page);

      // 文本块不得"只写 margin-top、把 UA 的 1em 下边距留在页面上"
      const summaryMargin = await page.evaluate(() => {
        const el = document.querySelector('.mv-summary');
        if (!el) return null;
        const s = getComputedStyle(el);
        return { top: s.marginTop, bottom: s.marginBottom };
      });
      if (summaryMargin) {
        expect(summaryMargin.bottom, '详情摘要下边距（无 UA 泄漏）').toBe('0px');
        expect(summaryMargin.top, '详情摘要上边距（设计 12px）').toBe('12px');
      }

      // 详情 → 编辑：Rating 是唯一 role=slider，星按钮不参与 Tab
      await page.locator('.mv-card', { hasText: '奥本海默' }).click();
      await page.getByRole('button', { name: '编辑' }).click();
      const rating = page.locator('.mv-drawer [role="slider"]');
      await expect(rating).toHaveCount(1);
      await expect(rating).toHaveAttribute('aria-label', '我的评分');
      await expect(rating).toHaveAttribute('aria-valuemin', '0');
      await expect(rating).toHaveAttribute('aria-valuemax', '10');
      await expect(rating).toHaveAttribute('aria-valuenow', '6');
      expect(await rating.locator('[data-star]').count(), '5 星 × 2 分').toBe(5);
      // 回归：slider 内**不得**再有交互元素（此前包 <button> 触发 axe nested-interactive）
      expect(await rating.locator('button').count(), 'slider 内无嵌套按钮').toBe(0);

      // step=2：Home → 0，两次 → = 4
      await rating.focus();
      await page.keyboard.press('Home');
      await expect(rating).toHaveAttribute('aria-valuenow', '0');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(rating).toHaveAttribute('aria-valuenow', '4');

      // UiField：hint 文案必须通过 aria-describedby 关联到控件（自动接线）
      const titleDescribedBy = await page.locator('#mv-title').getAttribute('aria-describedby');
      expect(titleDescribedBy, '#mv-title 的 aria-describedby').toBeTruthy();
      const describedText = await page.locator(`#${(titleDescribedBy ?? '').trim()}`).textContent();
      expect(describedText?.trim(), 'hint 文案').toBe('支持中英文');

      // UiField hint 与控件的间距必须是 gap-1.5=6px（UA 的 <p> 外边距会把它撑到 18px）
      const hintGap = await page.evaluate(() => {
        const input = document.querySelector('#mv-title');
        const shell = input?.parentElement;
        const id = input?.getAttribute('aria-describedby');
        const hint = id ? document.getElementById(id.trim()) : null;
        if (!shell || !hint) return null;
        return Math.round(hint.getBoundingClientRect().top - shell.getBoundingClientRect().bottom);
      });
      expect(hintGap, 'Field 提示与控件间距（无 UA 外边距）').toBe(6);

      // type=number：原生步进器已隐藏（深色下会带一块浅色底），但 ↑/↓ 键盘步进必须保留
      const yearInput = page.locator('#mv-year');
      expect(
        await yearInput.evaluate((el) => getComputedStyle(el).appearance),
        '数字输入隐藏原生步进器',
      ).toBe('textfield');
      const yearBefore = await yearInput.inputValue();
      await yearInput.focus();
      await page.keyboard.press('ArrowUp');
      expect(Number(await yearInput.inputValue()), '↑ 仍可步进').toBe(Number(yearBefore) + 1);

      // Checkbox：原生 input 承载 Space
      const lock = page.locator('#mv-lock');
      await expect(lock).toHaveCount(1);
      const before = await lock.isChecked();
      await lock.focus();
      await page.keyboard.press('Space');
      expect(await lock.isChecked()).toBe(!before);

      // 浮层内深色焦点环：模态期间 #app 是 inert（顶栏 UiSelect 不可点）→ 直接切根主题属性；
      // 顶栏 UI 切换/深色环已在用例开头（非模态）覆盖。
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.classList.add('dark');
      });
      await page.waitForTimeout(250);
      expectBrandRings(await tabTrail(page), 'dark');
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light';
        document.documentElement.classList.remove('dark');
      });
      await page.waitForTimeout(200);

      // 空态必须有可执行的出路：无匹配时给出「清除筛选条件」并能一键恢复
      // 上面在编辑态改过 checkbox ⇒ 现在关抽屉会先确认（未保存修改守卫）
      await page.keyboard.press('Escape');
      const discardDialog = page.getByRole('dialog', { name: '放弃未保存的修改？' });
      await expect(discardDialog, '编辑态关闭先确认').toBeVisible();
      await discardDialog.getByRole('button', { name: '放弃修改' }).click();
      await expect(page.locator('.mv-drawer'), '放弃后抽屉关闭').toBeHidden();
      await openMediaFilters(page);
      const filterSearch = page.locator('.mv-filter-dialog input').first();
      await filterSearch.fill('zzzz-no-match');
      await closeMediaFilters(page);
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(0);
      // 结果数通过 sr-only live region 播报（读屏在筛选后能听到条数变化）
      await expect(page.locator('[aria-live="polite"].sr-only')).toContainText('当前显示 0 个条目');
      const clearFilters = page.getByRole('button', { name: '清除筛选条件' });
      await expect(clearFilters, '空态给出清除筛选动作').toBeVisible();
      await clearFilters.click();
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await openMediaFilters(page);
      await expect(page.locator('.mv-filter-dialog input').first()).toHaveValue('');
      await closeMediaFilters(page);
      await expect(page.locator('[aria-live="polite"].sr-only')).toContainText('当前显示 2 个条目');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(300);
      await expectNoOverflow(page);
      // 每视图：document.title 含视图名（WCAG 2.4.2），且 main 内自带标题（4.1.2/1.3.1）
      const readViewChrome = () =>
        page.evaluate(() => {
          const main = document.querySelector('main');
          const heading = main?.querySelector('h1,h2,h3');
          return {
            title: document.title,
            heading: heading?.textContent?.trim() ?? null,
            headingLevel: heading ? Number(heading.tagName[1]) : null,
          };
        });
      const moviesChrome = await readViewChrome();
      expect(moviesChrome.title, '电影视图标题').toBe('我的媒体库 · UMM 本地库');
      expect(moviesChrome.heading, 'main 内有视图标题').toBe('我的媒体库');
      expect(moviesChrome.headingLevel, '视图标题是 h2（h1 归应用名）').toBe(2);

      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible();
      const recordsChrome = await readViewChrome();
      expect(recordsChrome.title, '记录视图标题').toBe('记录镜像 · UMM 本地库');
      expect(recordsChrome.heading, '记录视图 main 内有标题').toBe('记录镜像');
      expect(recordsChrome.headingLevel).toBe(2);
      expect(errors, `console: ${errors.join(' | ')}`).toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('地标与跳转链接', () => {
  test('每视图唯一 main；首次 Tab 是跳转链接并直达主内容', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      await expectNoUaFont(page);

      // 每视图唯一 <main id="main-content">
      expect(await page.locator('main').count(), '电影视图 main 数量').toBe(1);
      await expect(page.locator('main')).toHaveId('main-content');

      // 首次 Tab 落在跳转链接，且聚焦时可见 + 品牌焦点环（入场只动 transform 且走令牌）
      await page.keyboard.press('Tab');
      await page.waitForTimeout(250); // 跳转链接以 transform 滑入，等落位再测
      const first = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement)) return null;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          isSkip: el.classList.contains('skip-link'),
          top: Math.round(rect.top),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          transitionProperty: style.transitionProperty,
        };
      });
      expect(first?.isSkip, '首个 Tab 位是跳转链接').toBe(true);
      expect(first?.top ?? -1, '聚焦后可见（非视觉隐藏）').toBeGreaterThanOrEqual(0);
      expect(first?.outlineStyle).not.toBe('none');
      expect(Number.parseFloat(first?.outlineWidth ?? '0')).toBeGreaterThanOrEqual(2);
      expect(first?.transitionProperty, '入场只过渡 transform（不动布局属性）').toContain(
        'transform',
      );
      expect(first?.transitionProperty, '不再过渡 top').not.toContain('top');

      // 回车后焦点直接落到主内容
      await page.keyboard.press('Enter');
      const focused = await page.evaluate(() => ({
        tag: document.activeElement?.tagName.toLowerCase(),
        id: (document.activeElement as HTMLElement | null)?.id ?? '',
      }));

      expect(focused.tag, '焦点落到 landmark').toBe('main');
      expect(focused.id).toBe('main-content');

      // 落点焦点环：UA 的 auto 1px 黑框会把整页框住 ⇒ 必须是内嵌 2px 品牌环
      const mainRing = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) return null;
        const style = getComputedStyle(main);
        return {
          style: style.outlineStyle,
          width: style.outlineWidth,
          color: style.outlineColor,
          offset: style.outlineOffset,
        };
      });
      expect(mainRing, 'main 存在').not.toBeNull();
      expect(mainRing?.style, '落点焦点环为实线').toBe('solid');
      expect(Number.parseFloat(mainRing?.width ?? '0'), '落点品牌环 2px').toBeGreaterThanOrEqual(2);
      expect(mainRing?.color, '落点环用品牌色').toBe('rgb(0, 98, 204)');
      expect(mainRing?.offset, '内嵌避免被视口裁掉').toBe('-2px');

      // 记录视图同样是单一 main
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table')).toBeVisible({ timeout: 15_000 });
      expect(await page.locator('main').count(), '记录视图 main 数量').toBe(1);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('环境适配（prefers-contrast / reduced-motion）', () => {
  test('增强对比与减弱动效按令牌生效', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      const readTokens = () =>
        page.evaluate(() => {
          const style = getComputedStyle(document.documentElement);
          const btn = document.querySelector('.mv-toolbar button');
          const toHex = (value: string) => value.trim();
          // 生产构建会把 #ffffff 压成 #fff（3 位简写）：先展开再算亮度，否则 NaN
          const normalizeHex = (hex: string): string => {
            const raw = hex.replace('#', '');
            if (raw.length === 3)
              return raw
                .split('')
                .map((c) => c + c)
                .join('');
            return raw;
          };
          const luminance = (hex: string): number => {
            const raw = normalizeHex(hex);
            const channels = [0, 2, 4]
              .map((index) => Number.parseInt(raw.slice(index, index + 2), 16) / 255)
              .map((channel) =>
                channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
              );
            return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          };
          const ratio = (foreground: string, background: string): number => {
            const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
            return (values[0] + 0.05) / (values[1] + 0.05);
          };
          const muted = toHex(style.getPropertyValue('--ui-muted'));
          const pageColor = toHex(style.getPropertyValue('--ui-page'));
          const lineStrong = toHex(style.getPropertyValue('--ui-line-strong'));
          const surface = toHex(style.getPropertyValue('--ui-surface'));
          return {
            muted,
            line: toHex(style.getPropertyValue('--ui-line')),
            mutedContrast: Number(ratio(muted, pageColor).toFixed(2)),
            boundaryContrast: Number(ratio(lineStrong, surface).toFixed(2)),
            transition: btn ? getComputedStyle(btn).transitionDuration : '',
          };
        });

      const baseline = await readTokens();
      expect(baseline.mutedContrast, '默认 muted 对比度').toBeGreaterThanOrEqual(4.5);

      // prefers-contrast: more → 分隔线更实、muted 更深，对比度明显提升
      await page.emulateMedia({ contrast: 'more' });
      await page.waitForTimeout(200);
      const more = await readTokens();
      expect(more.muted, 'muted 令牌变化').not.toBe(baseline.muted);
      expect(more.line, '分隔线令牌变化').not.toBe(baseline.line);
      expect(more.mutedContrast, '增强对比后 muted 对比度').toBeGreaterThanOrEqual(6.5);
      expect(more.mutedContrast, '较默认提升').toBeGreaterThan(baseline.mutedContrast);
      // WCAG 1.4.11：控件边界（--ui-line-strong）在增强对比下必须 ≥3:1
      expect(more.boundaryContrast, '增强对比下控件边界 ≥3:1（浅色）').toBeGreaterThanOrEqual(3);

      // 深色主题同样生效
      await setTheme(page, 'dark');
      await page.waitForTimeout(250);
      const darkMore = await readTokens();
      expect(darkMore.mutedContrast, '深色增强对比 muted 对比度').toBeGreaterThanOrEqual(10);
      expect(darkMore.boundaryContrast, '增强对比下控件边界 ≥3:1（深色）').toBeGreaterThanOrEqual(
        3,
      );
      await setTheme(page, 'light');

      // prefers-reduced-motion: reduce → 过渡时长收敛（保留 transitionend 语义）
      await page.emulateMedia({ contrast: 'no-preference', reducedMotion: 'reduce' });
      await page.waitForTimeout(200);
      const reduced = await readTokens();
      expect(Number.parseFloat(reduced.transition), '过渡时长收敛').toBeLessThanOrEqual(0.01);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('原语不变式（强制色 / 高对比）', () => {
  test('选中态与焦点环在 forced-colors 下仍可辨', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);
      await page.emulateMedia({ forcedColors: 'active' });
      await page.waitForTimeout(200);
      expect(
        await page.evaluate(() => matchMedia('(forced-colors: active)').matches),
        'emulateMedia 生效',
      ).toBe(true);

      // 选中态：背景被系统色覆盖后必须靠 outline 保留可辨性
      const selected = await page.evaluate(() => {
        const el = document.querySelector('nav[aria-label] button[aria-current="page"]');
        if (!el) return null;
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, width: style.outlineWidth };
      });
      expect(selected, '选中项存在').not.toBeNull();
      expect(selected?.style, '选中态 outline').not.toBe('none');
      expect(
        Number.parseFloat(selected?.width ?? '0'),
        '选中态 outline 宽度',
      ).toBeGreaterThanOrEqual(2);

      // 焦点环：强制色下仍为 ≥2px 的 outline（系统 Highlight 色）
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement)) return null;
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, width: style.outlineWidth };
      });
      expect(ring?.style, '焦点环 outline').not.toBe('none');
      expect(Number.parseFloat(ring?.width ?? '0'), '焦点环 outline 宽度').toBeGreaterThanOrEqual(
        2,
      );
      // 浮层遮罩：强制色会把背景色强制成 Canvas（白），黑色遮罩会退化成"白色薄纱"；
      // 遮罩承载"背景不可交互"的语义，必须保留字面色（forced-color-adjust: none）。
      await page.getByRole('button', { name: '＋ 添加条目' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(300);
      const overlay = await page.evaluate(() => {
        const scrim = document.querySelector('.ui-overlay-scrim');
        const panel = document.querySelector('[role="dialog"]');
        if (!scrim || !panel) return null;
        const scrimStyle = getComputedStyle(scrim);
        const panelStyle = getComputedStyle(panel);
        return {
          scrimAdjust: scrimStyle.forcedColorAdjust,
          scrimBg: scrimStyle.backgroundColor,
          panelBorder: panelStyle.borderTopColor,
          panelBorderWidth: panelStyle.borderTopWidth,
        };
      });
      expect(overlay, '浮层存在').not.toBeNull();
      expect(overlay?.scrimAdjust, '遮罩保留字面色值').toBe('none');
      // rgba(28, 25, 23, 0.32) 之类：alpha < 1 且非纯白，说明仍是「压暗」而不是被强制成白
      expect(overlay?.scrimBg, '遮罩仍是半透明深色').toMatch(/rgba\(.*0\.\d+\)/);
      expect(overlay?.panelBorder, '面板边界走系统色（CanvasText）').toBe('rgb(0, 0, 0)');
      expect(overlay?.panelBorderWidth, '面板边界可见').not.toBe('0px');
    } finally {
      teardown(booted);
    }
  });
});

test.describe('动效令牌化', () => {
  test('过渡时长全部来自 --ui-dur-* 令牌，且无 transition-all', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await expect(page.locator('.mv-wall .mv-card')).toHaveCount(2);

      // 打开详情抽屉，把浮层内的控件也纳入采样
      await page.locator('.mv-wall .mv-card').first().click();
      await expect(page.locator('.mv-drawer')).toBeVisible();
      await page.waitForTimeout(400);

      const audit = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        /** 令牌毫秒值（computed 可能是 0.12s 或 120ms）。 */
        const tokenMs = (name) => {
          const raw = root.getPropertyValue(name).trim();
          if (!raw) return null;
          const value = Number.parseFloat(raw);
          if (!Number.isFinite(value)) return null;
          return Math.round(raw.endsWith('ms') ? value : value * 1000);
        };
        const allowed = ['--ui-dur-fast', '--ui-dur-base', '--ui-dur-slow']
          .map(tokenMs)
          .filter((value) => value !== null);
        const scopes = [document.querySelector('main'), document.querySelector('.mv-drawer')];
        const offenders = [];
        let sampled = 0;
        for (const scope of scopes) {
          if (!scope) continue;
          for (const element of scope.querySelectorAll('*')) {
            const style = getComputedStyle(element);
            const property = style.transitionProperty;
            if (!property || property === 'none') continue;
            const durations = style.transitionDuration
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean)
              .map((value) =>
                Math.round(Number.parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)),
              );
            // transition-property 的初始值就是 all（duration 为 0 时并无动画）：
            // 只有「真的在过渡」的元素才纳入检查，否则满页假阳性。
            if (durations.every((duration) => duration === 0)) continue;
            if (property.trim() === 'all') {
              offenders.push({
                kind: 'transition-all',
                tag: element.tagName.toLowerCase(),
                cls: (element.className || '').toString().slice(0, 40),
              });
              continue;
            }
            for (const duration of durations) {
              if (duration === 0) continue;
              sampled += 1;
              if (!allowed.includes(duration)) {
                offenders.push({
                  kind: 'duration',
                  value: duration,
                  tag: element.tagName.toLowerCase(),
                  cls: (element.className || '').toString().slice(0, 40),
                });
              }
            }
          }
        }
        return { allowed, sampled, offenders: offenders.slice(0, 6) };
      });

      expect(audit.allowed.length, '读到三个动效时长令牌').toBe(3);
      expect(audit.sampled, '采样到的过渡数量').toBeGreaterThan(5);
      expect(audit.offenders, '所有非零过渡时长都在令牌集合内，且无 transition-all').toEqual([]);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('请求竞态', () => {
  test('慢的旧响应不得覆盖新库的数据（切库竞态）', async ({ page }) => {
    const booted = await boot('records');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      await page.locator('button[data-view="records"]').click();
      await expect(page.locator('.records table tbody tr')).toHaveCount(3);

      // neodb 的请求故意慢 800ms；douban 立即返回
      await page.route('**/api/records**', async (route) => {
        if (route.request().url().includes('store=neodb_movie')) {
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
        try {
          await route.continue();
        } catch {
          /* 请求可能已被取消 */
        }
      });

      const stores = page.locator('nav.stores ul li button');
      await stores.filter({ hasText: 'neodb_movie' }).first().click();
      await page.waitForTimeout(120);
      await stores.filter({ hasText: 'douban_movie' }).first().click();
      // 等慢响应也回来
      await page.waitForTimeout(1600);
      await page.unroute('**/api/records**');

      const state = await page.evaluate(() => ({
        active: document
          .querySelector('nav.stores button[aria-current="page"]')
          ?.textContent?.trim()
          .slice(0, 24),
        rows: document.querySelectorAll('.records table tbody tr').length,
        keys: [...document.querySelectorAll('.records table tbody th')].map(
          (th) => th.textContent?.trim() ?? '',
        ),
      }));
      expect(state.active, '侧栏选中 douban').toContain('douban_movie');
      expect(state.rows, '表格是 douban 的 3 行（不是 neodb 的 2 行）').toBe(3);
      // douban 种子键 movie::1292052/1291546/1292720；neodb 是 movie::881001/881002
      expect(state.keys.length).toBe(3);
      expect(
        state.keys.every((key) => !key.startsWith('movie::881')),
        `表格不得混入 neodb 的行：${state.keys.join(',')}`,
      ).toBe(true);
    } finally {
      teardown(booted);
    }
  });
});

test.describe('打包体积预算', () => {
  test('首屏 JS/CSS 不超过预算（防无意引入重依赖）', async ({ page }) => {
    const booted = await boot('movies');
    try {
      await page.goto(`${booted.base}/`, { waitUntil: 'networkidle' });
      const assets = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter(
            (entry) =>
              /\/assets\/.+\.(js|css)$/.test(entry.name) ||
              /\/assets\/.+\.(js|css)\?/.test(entry.name),
          )
          .map((entry) => ({
            name: entry.name.split('/').pop() ?? '',
            bytes: (entry as PerformanceResourceTiming).encodedBodySize ?? 0,
          }))
          .filter((item) => item.bytes > 0),
      );
      const js = assets.filter((item) => item.name.endsWith('.js'));
      const css = assets.filter((item) => item.name.endsWith('.css'));
      const jsTotal = js.reduce((sum, item) => sum + item.bytes, 0);
      const cssTotal = css.reduce((sum, item) => sum + item.bytes, 0);
      // 2026-10 基线：JS 267KB / CSS 59KB（未压缩）；留 ~20-30% 余量，只拦「重依赖/重复打包」。
      expect(
        jsTotal,
        `首屏 JS ${Math.round(jsTotal / 1024)}KB 超预算（${js.map((i) => i.name).join(', ')}）`,
      ).toBeLessThanOrEqual(340 * 1024);
      expect(
        cssTotal,
        `首屏 CSS ${Math.round(cssTotal / 1024)}KB 超预算（${css.map((i) => i.name).join(', ')}）`,
      ).toBeLessThanOrEqual(90 * 1024);
      expect(js.length + css.length, '至少加载到 2 个资源').toBeGreaterThanOrEqual(2);
    } finally {
      teardown(booted);
    }
  });
});
