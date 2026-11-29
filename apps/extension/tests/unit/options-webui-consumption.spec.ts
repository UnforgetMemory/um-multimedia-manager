import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

/**
 * 迁移契约守卫：已迁移的扩展页面必须持续消费 @umm/web-ui 原语。
 * CASES 钉关键消费点；全 Vue 源扫描则允许原生控件只出现在 libraries/ui 的原语/适配层。
 */
const CASES = [
  {
    label: 'SettingsTab（NeoDB 表单）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'SettingsTab.vue'],
    mustHave: ['<UiField', '<UiInput', '<UiButton', '<UiSwitch', '<UiSelect'],
    mustNotImport: [
      "from '@/libraries/ui/button'",
      "from '@/libraries/ui/input'",
      "from '@/libraries/ui/form-field/FormField.vue'",
      "from '@/libraries/ui/switch'",
      "from '@/libraries/ui/select'",
    ],
  },
  {
    label: 'PlatformSearchForm（评分/关联查询表单壳）',
    file: ['src', 'libraries', 'ui', 'platform-search-form', 'PlatformSearchForm.vue'],
    mustHave: ['<UiField', '<UiInput', '<UiSelect'],
    mustNotImport: [
      "from '@/libraries/ui/select'",
      "from '@/libraries/ui/input'",
      "from '@/libraries/ui/form-field/FormField.vue'",
    ],
  },
  {
    label: 'LocalMirrorTab（server 地址 + 同步）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'sync', 'LocalMirrorTab.vue'],
    mustHave: ['<UiField', '<UiInput', '<UiButton', ':loading="syncing"'],
    mustNotImport: [
      "from '@/libraries/ui/button'",
      "from '@/libraries/ui/input'",
      "from '@/libraries/ui/form-field/FormField.vue'",
      "from '@/libraries/ui/loading-button/LoadingButton.vue'",
    ],
  },
  {
    label: 'AppearanceTab（主题 / 语言）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'AppearanceTab.vue'],
    mustHave: ['<UiSegmentedControl', 'setLocale'],
    mustNotImport: ["from '@/libraries/ui/option-picker'", "from '@/libraries/ui/button'"],
  },
  {
    label: 'SyncTab（WebDAV / 导入导出 / 本地镜像子页签）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'SyncTab.vue'],
    mustHave: ['<UiSegmentedControl', 'subTabs'],
    mustNotImport: ["from '@/libraries/ui/segmented-control/SegmentedControl.vue'"],
  },
  {
    label: 'RatingTab（评分表单）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'RatingTab.vue'],
    mustHave: ['<UiField', '<UiTextarea', '<UiButton', '<UiAlert', 'toast.error'],
    mustNotImport: [
      "from '@/libraries/ui/button'",
      "from '@/libraries/ui/form-field/FormField.vue'",
    ],
  },
  {
    label: 'WebDAVTab（配置 + 智能合并）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'sync', 'WebDAVTab.vue'],
    mustHave: ['<UiField', '<UiInput', '<UiButton', '<UiBadge', 'isConfigSaved'],
    mustNotImport: [
      "from '@/libraries/ui/button'",
      "from '@/libraries/ui/input'",
      "from '@/libraries/ui/form-field/FormField.vue'",
      "from '@/libraries/ui/loading-button/LoadingButton.vue'",
      "from '@/libraries/ui/badge'",
    ],
  },
  {
    label: 'LinkedTab（关联查询结果 + 角标）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'LinkedTab.vue'],
    mustHave: ['<UiBadge', '<UiSeparator', '<UiAlert', '<UiEmptyState', ':status='],
    mustNotImport: [
      "from '@/libraries/ui/badge'",
      "from '@/libraries/ui/separator'",
      'getStatusColor',
    ],
  },
  {
    label: 'ImportExportTab（导出 / 导入）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'sync', 'ImportExportTab.vue'],
    mustHave: ['<UiButton', 'isExporting', '<UiSwitch'],
    mustNotImport: [
      "from '@/libraries/ui/loading-button/LoadingButton.vue'",
      "from '@/libraries/ui/switch'",
    ],
  },
  {
    label: 'options/App.vue（顶栏壳）',
    file: ['src', 'entrypoints', 'options', 'App.vue'],
    mustHave: ['<UiNav', 'onNavChange'],
    mustNotImport: ["from '@/libraries/ui/nav-item/NavItem.vue'"],
  },
  {
    label: 'feature/ToastContainer（SPA 轻提示宿主）',
    file: ['src', 'feature', 'ToastContainer.vue'],
    mustHave: ['<UiToaster', 'close-label'],
    mustNotImport: ['toastAria', 'TransitionGroup'],
  },
  {
    label: 'feature/composables/use-toast（web-ui 队列适配）',
    file: ['src', 'feature', 'composables', 'use-toast.ts'],
    mustHave: ["from '@umm/web-ui/toast/use-toast'", 'toWebuiTone'],
    mustNotImport: ['const toasts = ref'],
  },
  {
    label: 'feature/ConfirmDialog（全局二次确认）',
    file: ['src', 'feature', 'ConfirmDialog.vue'],
    mustHave: ['<UiConfirmDialog', '<template #title>'],
    mustNotImport: ["from '@/libraries/ui/dialog'", "from '@/libraries/ui/button'"],
  },
  {
    label: 'OverviewTab（分析筛选与卡片）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'OverviewTab.vue'],
    mustHave: ['<UiSelect', '<UiCardHeader', '<UiButton', '<UiSkeleton'],
    mustNotImport: ['<select', '<details', '<summary'],
  },
  {
    label: 'PlatformPanel（平台分布折叠）',
    file: ['src', 'entrypoints', 'options', 'tabs', 'overview', 'PlatformPanel.vue'],
    mustHave: ['<UiDisclosure', '<UiEmptyState'],
    mustNotImport: ['<details', '<summary'],
  },
  {
    label: 'PlatformDistribution（平台/类型筛选动作）',
    file: ['src', 'feature', 'PlatformDistribution.vue'],
    mustHave: ['<UiButton', 'data-platform-title'],
    mustNotImport: ['<button'],
  },
  {
    label: 'DonutChart（可选交互图例）',
    file: ['src', 'feature', 'analytics', 'charts', 'DonutChart.vue'],
    mustHave: ['<UiButton', 'aria-pressed'],
    mustNotImport: ['<button'],
  },
] as const;

function walkVue(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkVue(file);
    return entry.isFile() && entry.name.endsWith('.vue') ? [file] : [];
  });
}

test.describe('extension UI · web-ui consumption contract', () => {
  for (const item of CASES) {
    test(`${item.label} 消费 @umm/web-ui 原语且不 import 旧控件`, () => {
      const file = path.join(process.cwd(), ...item.file);
      const source = fs.readFileSync(file, 'utf8');
      expect(source).toContain('@umm/web-ui');
      for (const marker of item.mustHave)
        expect(source, `${item.label} 缺少 ${marker}`).toContain(marker);
      for (const marker of item.mustNotImport) {
        expect(source, `${item.label} 仍引用旧控件 ${marker}`).not.toContain(marker);
      }
    });
  }

  test('shared component primitives contain the only raw controls and Vue business UI uses semantic actions', () => {
    const sourceRoot = path.join(process.cwd(), 'src');
    const rawControl =
      /<(?:button|input|select|textarea|details|summary|dialog)\b|<a\b[^>]*\brole\s*=\s*["']button["']/i;
    const clickableNonControl =
      /<(?:div|span|li|label)\b(?:(?!>).)*(?:@click|v-on:click)(?:(?!>).)*>/is;
    const offenders: string[] = [];

    for (const file of walkVue(sourceRoot)) {
      const relative = path.relative(sourceRoot, file).replaceAll('\\', '/');
      if (relative.startsWith('libraries/ui/')) continue;
      const source = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      const line = (index: number) => source.slice(0, index).split(/\r?\n/).length;
      for (const pattern of [rawControl, clickableNonControl]) {
        for (const match of source.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))) {
          offenders.push(`${relative}:${line(match.index ?? 0)} ${match[0].replace(/\s+/g, ' ')}`);
        }
      }
    }

    expect(
      offenders,
      `业务 Vue SFC 绕过共享原语或使用非语义点击元素:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });
});
