/**
 * @umm/web-ui 的原语探针共享件：临时库/临时端口编排、焦点环扫描、主题切换与溢出断言。
 * 供 `web-ui-invariants.spec.ts`（行为不变式）与 `web-ui-contracts.spec.ts`（几何/契约）复用。
 * 非 `*.spec.ts`，Playwright 不会把它当测试收集。
 */
import os from 'node:os';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import {
  assertWebDistReady,
  cleanupDb,
  freePort,
  killTree,
  startServer,
  waitHttp,
} from './harness';
import type { ChildProcess } from 'node:child_process';

export interface Booted {
  server: ChildProcess;
  dbPath: string;
  base: string;
}

export interface FocusSample {
  tag: string;
  label: string;
  style: string;
  width: string;
  color: string;
  ringOn: 'self' | 'child' | 'ancestor';
  boxWidth: number;
  boxHeight: number;
}

export const BRAND = { light: 'rgb(0, 98, 204)', dark: 'rgb(74, 158, 255)' } as const;

async function post(base: string, url: string, body: unknown): Promise<void> {
  const response = await fetch(`${base}${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.status, `${url} -> ${response.status}`).toBeLessThan(300);
}

async function seedMovies(base: string): Promise<void> {
  await post(base, '/api/marks', { name: '诺兰导演', color: '#6d28d9' });
  await post(base, '/api/media', {
    kind: 'movie',
    title: '星际穿越',
    year: 2014,
    runtime: 169,
    status: 2,
    rating: 10,
    summary: '穿越虫洞寻找人类新家园。',
    links: [{ platform: 'tmdb', providerId: '157336', storeKey: 'movie::157336' }],
  });
  await post(base, '/api/media', {
    kind: 'movie',
    title: '奥本海默',
    year: 2023,
    status: 1,
    rating: 6,
    links: [{ platform: 'tmdb', providerId: '872585', storeKey: 'movie::872585' }],
  });
}

async function seedRecords(base: string): Promise<void> {
  const entries = [1292052, 1291546, 1292720].map((id, index) => ({
    key: `movie::${id}`,
    record: {
      url: `https://movie.douban.com/subject/${id}/`,
      status: index === 0 ? 2 : 1,
      rating: index === 0 ? 9 : 0,
      comment: '',
      updatedAt: `2026-10-0${index + 1}T00:00:00.000Z`,
      linkedIds: {},
    },
  }));
  await post(base, '/api/ingest/records', { store: 'douban_records', entries });
  // 第二个库：用于验证「换库时不展示上一个库的数据」
  await post(base, '/api/ingest/records', {
    store: 'neodb_records',
    entries: [881001, 881002].map((id, index) => ({
      key: `movie::${id}`,
      record: {
        url: `https://neodb.social/movie/${id}/`,
        status: index === 0 ? 2 : 2,
        rating: 8,
        comment: '',
        updatedAt: '2026-10-05T00:00:00.000Z',
        linkedIds: {},
      },
    })),
  });
}

/**
 * WCAG 1.4.12 / 1.4.4 的通用测量：页面里「非 sr-only 的可见文本」是否被容器裁掉，
 * 以及文档/浮层是否出现横向溢出。sr-only 是 1px 视觉隐藏（预期裁切），必须排除。
 *
 * 浮层（UiDrawer / UiDialog 是 Teleport 到 body 的）**不在 main 里**，必须单独纳入扫描——
 * 详情抽屉与对话框是文本最密的界面，漏测它们等于漏掉 1.4.12 的主战场。
 */
export async function measureTextClipping(page: Page): Promise<{
  overflow: number;
  clipped: Array<{ tag: string; cls: string; text: string }>;
}> {
  return page.evaluate(() => {
    const overlayRoots = [...document.querySelectorAll('[role="dialog"], .mv-drawer')];
    const scopes = [document.querySelector('main'), ...overlayRoots].filter(
      (scope): scope is HTMLElement => scope !== null,
    );
    const clipped = scopes
      .flatMap((scope) => [...scope.querySelectorAll('*')])
      .filter((el) => {
        if (el.closest('.sr-only')) return false;
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const clipY = el.scrollHeight > el.clientHeight + 1 && style.overflowY !== 'visible';
        const clipX = el.scrollWidth > el.clientWidth + 1 && style.overflowX !== 'visible';
        return clipY || clipX;
      })
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        cls: (el.className || '').toString().slice(0, 40),
        text: el.textContent.trim().slice(0, 16),
      }));
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      // 浮层自身横向溢出（fixed 定位不影响文档宽度，必须单独量）
      overlayOverflow: overlayRoots
        .filter((root) => root.scrollWidth > root.clientWidth + 1)
        .map((root) => ({
          tag: root.tagName.toLowerCase(),
          cls: (root.className || '').toString().slice(0, 32),
          scrollWidth: root.scrollWidth,
          clientWidth: root.clientWidth,
        })),
      clipped: clipped.slice(0, 5),
    };
  });
}

/** 注入 WCAG 1.4.12 的四个用户级文本间距覆盖。 */
export async function applyUserTextSpacing(page: Page): Promise<void> {
  await page.addStyleTag({
    content:
      '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }',
  });
  await page.waitForTimeout(300);
}

export async function boot(kind: 'movies' | 'records'): Promise<Booted> {
  // 页面由 server 托管 dist：没有产物就别等到「元素找不到」才发现
  assertWebDistReady();
  const serverPort = await freePort();
  const dbPath = path.join(os.tmpdir(), `umm-web-ui-${kind}-${Date.now()}-${serverPort}.sqlite`);
  const server = startServer(serverPort, dbPath);
  const base = `http://127.0.0.1:${serverPort}`;
  await waitHttp(`${base}/health`, 30_000);
  if (kind === 'movies') await seedMovies(base);
  else await seedRecords(base);
  return { server, dbPath, base };
}

/** 打开搜索/筛选 Modal（页面内不再有内联筛选面板）。 */
export async function openMediaFilters(page: Page): Promise<void> {
  const dialog = page.locator('.mv-filter-dialog');
  if (await dialog.isVisible().catch(() => false)) return;
  await page.locator('[data-filter-trigger]').click();
  await expect(dialog).toBeVisible();
}

/** 关闭筛选 Modal（Esc 与「完成」等价；调用前允许已关闭）。 */
export async function closeMediaFilters(page: Page): Promise<void> {
  const dialog = page.locator('.mv-filter-dialog');
  if (!(await dialog.isVisible().catch(() => false))) return;
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

export function teardown(booted: Booted): void {
  killTree(booted.server);
  cleanupDb(booted.dbPath);
}

const THEME_ORDER = ['auto', 'light', 'dark'] as const;
const LOCALE_ORDER = ['zh-CN', 'zh-TW', 'en'] as const;

/**
 * 顶栏偏好用 UiSelect（设计系统控件，不再是原生 <select>）：点开 listbox 再按序号选。
 * 按序号而不是文案：三语界面下文案会变，序号是稳定的。
 */
export async function choosePickerOption(
  page: Page,
  picker: 'theme' | 'locale',
  optionIndex: number,
): Promise<void> {
  await page.locator(`[data-picker="${picker}"] [role="combobox"]`).click();
  const listbox = page.locator('[role="listbox"]');
  await expect(listbox).toBeVisible();
  await listbox.locator('[role="option"]').nth(optionIndex).click();
  await expect(listbox).toBeHidden();
}

export async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await choosePickerOption(page, 'theme', THEME_ORDER.indexOf(theme));
  await page.waitForTimeout(250);
}

export async function setLocale(page: Page, locale: 'zh-CN' | 'zh-TW' | 'en'): Promise<void> {
  await choosePickerOption(page, 'locale', LOCALE_ORDER.indexOf(locale));
  await page.waitForTimeout(300);
}

/** 逐个 Tab 收集焦点位 computed 焦点环（禁用元素会被浏览器跳过）。 */
export async function tabTrail(page: Page, limit = 90): Promise<FocusSample[]> {
  const samples: FocusSample[] = [];
  // 起点可能落在 body（例如刚点击了一个随后被移除的按钮）：跳过并继续 Tab，
  // 连续 3 次都拿不到焦点位才认为已经绕完一圈。
  let misses = 0;
  for (let attempt = 0; attempt < limit * 2 && samples.length < limit; attempt += 1) {
    await page.keyboard.press('Tab');
    const sample = await page.evaluate(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || el === document.body) return null;
      const style = getComputedStyle(el);
      const text = (el.getAttribute('aria-label') ?? el.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      const rect = el.getBoundingClientRect();
      // 组合型原语（UiInput/UiSelect/UiField）把环画在壳上（focus-within），因此向上找 3 层
      let ringEl: HTMLElement = el;
      let ringStyle = style;
      for (let depth = 0; depth < 3; depth += 1) {
        if (ringStyle.outlineStyle !== 'none' && Number.parseFloat(ringStyle.outlineWidth) >= 2)
          break;
        const parent = ringEl.parentElement;
        if (!parent) break;
        ringEl = parent;
        ringStyle = getComputedStyle(parent);
      }
      if (ringStyle.outlineStyle === 'none' || Number.parseFloat(ringStyle.outlineWidth) < 2) {
        // 少数控件把环画在子节点（如 .mv-card 的海报位）
        const child = [...el.querySelectorAll('*')].find((node) => {
          const childStyle = getComputedStyle(node);
          return (
            childStyle.outlineStyle !== 'none' && Number.parseFloat(childStyle.outlineWidth) >= 2
          );
        });
        if (child) {
          ringEl = child;
          ringStyle = getComputedStyle(child);
        }
      }
      return {
        tag: el.tagName.toLowerCase(),
        label: text.slice(0, 24),
        style: ringStyle.outlineStyle,
        width: ringStyle.outlineWidth,
        color: ringStyle.outlineColor,
        ringOn: ringEl === el ? 'self' : ringEl.parentElement === el ? 'child' : 'ancestor',
        boxWidth: Math.round(rect.width),
        boxHeight: Math.round(rect.height),
      };
    });
    if (!sample) {
      misses += 1;
      if (misses >= 3) break;
      continue;
    }
    misses = 0;
    samples.push(sample);
  }
  return samples;
}

export function expectBrandRings(samples: FocusSample[], theme: 'light' | 'dark'): void {
  expect(samples.length, '焦点位数量').toBeGreaterThan(5);
  // 视觉隐藏控件（如 UiCheckbox 的 sr-only input）把焦点环画在兄弟节点上，不参与本断言
  const visible = samples.filter((sample) => sample.boxWidth >= 8 && sample.boxHeight >= 8);
  expect(visible.length, '可见焦点位数量').toBeGreaterThan(5);
  const offenders = visible.filter(
    (sample) =>
      sample.style === 'none' ||
      Number.parseFloat(sample.width) < 2 ||
      sample.color !== BRAND[theme],
  );
  expect(
    offenders,
    `${theme} 主题下焦点环不合格：${JSON.stringify(offenders.slice(0, 6))}`,
  ).toEqual([]);
}

export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, '横向溢出').toBe(0);
}

/** 详情保存的二次确认（2026-11 加入）：确认框出现后点「确认保存」。 */
export async function confirmSave(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: '保存修改？' });
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  await dialog.getByRole('button', { name: '确认保存' }).click();
  await expect(dialog).toBeHidden();
}

/** 删除标注的二次确认：点行内「删除」后，在确认框里点「删除」。 */
export async function confirmDeleteMark(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: /删除标注/ });
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  await dialog.getByRole('button', { name: '删除', exact: true }).click();
  await expect(dialog).toBeHidden();
}
