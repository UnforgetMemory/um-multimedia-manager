/**
 * @umm/web-ui 导出面与文档同步（原 `ui-states.mjs` 尾部 meta 检查；拆分见 ADR-067）。
 *
 * 只读文件系统，不启浏览器：index.ts 的 Ui* 导出数、README 的计数与 API 表行、画廊演示覆盖、
 * README 公开类型清单——四者必须与 index.ts 一致，否则文档就是假承诺。
 */
import { readFileSync } from 'node:fs';
import { createReporter } from './helpers/report.mjs';

const reporter = createReporter({ label: 'exports-sync' });
const { check } = reporter;

/* README「31 原语」与 index.ts 的 Ui* 导出一致性（静态） */
const indexSource = readFileSync(
  new URL('../../../../packages/web-ui/src/index.ts', import.meta.url),
  'utf8',
);
const readmeSource = readFileSync(
  new URL('../../../../packages/web-ui/README.md', import.meta.url),
  'utf8',
);
const exportCount = [...indexSource.matchAll(/export \{ default as Ui[A-Za-z]+ \}/g)].length;
check(exportCount === 32, 'meta.index.exports', String(exportCount));
check(/现有原语（32）/.test(readmeSource), 'meta.readme.count', 'README 未标注 31');
const exportedNames = [...indexSource.matchAll(/export \{ default as (Ui[A-Za-z]+) \}/g)].map(
  (match) => match[1],
);
const missingRows = exportedNames.filter(
  (name) => !readmeSource.includes('| \u0060' + name + '\u0060'),
);
check(missingRows.length === 0, 'meta.readme.rows', 'README API 表缺行：' + missingRows.join(', '));

// 画廊（组件可视化文档面）必须真的演示每个公共原语：import 了却没在模板用 = 假文档。
// 画廊按尺寸门禁拆成主文件 + 浮层演示子组件；覆盖率按两个文件的并集计算（拆分≠漏演示）。
const gallerySource = ['GalleryView.vue', 'GalleryOverlays.vue']
  .map((file) =>
    readFileSync(new URL(`../../../../apps/web/src/ui-gallery/${file}`, import.meta.url), 'utf8'),
  )
  .join('\n');
// UiToaster 由 App 挂载、画廊用 pushToast 演示 —— 唯一豁免。
const galleryMissing = exportedNames.filter(
  (name) => name !== 'UiToaster' && !new RegExp('<' + name + '[\\s>/]').test(gallerySource),
);
check(
  galleryMissing.length === 0,
  'meta.gallery.demoes',
  '画廊缺原语演示：' + galleryMissing.join(', '),
);

// 公开类型文档同步：index.ts 导出的每个类型都要在 README 里出现（漏写 = 消费方查不到）。
const exportedTypes = new Set();
for (const match of indexSource.matchAll(/export type \{([^}]*)\}/g)) {
  for (const part of (match[1] ?? '').split(',')) {
    const name = part
      .trim()
      .split(/\s+as\s+/)
      .pop()
      ?.trim();
    if (name) exportedTypes.add(name);
  }
}
const missingTypes = [...exportedTypes].filter(
  (name) => !readmeSource.includes('\u0060' + name + '\u0060'),
);
check(
  missingTypes.length === 0,
  'meta.readme.types',
  'README 公开类型缺：' + missingTypes.join(', '),
);
console.log(
  `\nmeta: index exports=${exportCount}, README=32 → ${reporter.failures.length === 0 ? 'PASS' : 'FAIL'}`,
);
reporter.finish();
process.exit(reporter.failures.length === 0 ? 0 : 1);
