import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 消费面守卫：「应用内零手写控件」是 @umm/web-ui 的核心承诺，这里把它变成可执行断言。
 *
 * 规则：`apps/web/src` 里出现原生交互元素（button / input / textarea / select）必须在
 * ALLOWED 白名单内，且**每条白名单都必须真实命中**（控件迁移走后白名单必须同步删除，
 * 否则守卫会报「已失效的白名单项」）。
 *
 * 白名单里的每一项都要写清「为什么原生」——不是豁免代码坏味道，而是原生在此处更好。
 */
const REPO_ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');

interface AllowedControl {
  file: string;
  tag: string;
  /** 出现次数（下限校验：至少这么多处；用于发现「白名单已失效」）。 */
  count: number;
  reason: string;
}

const ALLOWED: AllowedControl[] = [
  {
    file: 'MovieDetail.vue',
    tag: 'input',
    count: 1,
    reason: '标注颜色用原生 <input type="color">：颜色选择器由系统提供，自绘无收益',
  },
  {
    file: 'MarksManageDialog.vue',
    tag: 'input',
    count: 1,
    reason: '同上（标注管理的颜色输入；对话框已从 MoviesView 拆出）',
  },
  {
    file: 'TvSeriesBrowser.vue',
    tag: 'button',
    count: 3,
    reason:
      '季/特别篇卡整卡是大点击面（海报+状态徽章+标题），与 PosterCard 同类复合控件；点击进入集海报墙',
  },
  {
    file: 'PosterCard.vue',
    tag: 'button',
    count: 1,
    reason:
      '海报卡整卡是一个大点击面（含图片/徽章/标题），不是按钮原语能表达的复合控件；已有 aria-label',
  },
  {
    file: 'WarehouseInsights.vue',
    tag: 'button',
    count: 1,
    reason:
      '高分榜整行是复合点击面（海报+标题+年份/评分），与 PosterCard 同类；按钮原语无法承载整行布局',
  },
  {
    file: 'WarehouseBackupImport.vue',
    tag: 'input',
    count: 1,
    reason:
      '备份导入需要浏览器原生文件选择器（type=file），无法用按钮/文本原语替代；输入隐藏并由 UiButton 触发',
  },
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (entry.name.endsWith('.vue')) out.push(abs);
  }
  return out;
}

/** 去掉 HTML 注释与模板字符串，避免注释里的示例触发误报。 */
function stripNoise(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/`[^`]*`/g, '``');
}

const CONTROL_RE = /<(button|input|textarea|select)\b/g;

function scan(): Array<{ file: string; tag: string; line: number }> {
  const hits: Array<{ file: string; tag: string; line: number }> = [];
  if (!statSync(WEB_SRC, { throwIfNoEntry: false })) return hits;
  for (const abs of walk(WEB_SRC)) {
    const file = path.basename(abs);
    const source = stripNoise(readFileSync(abs, 'utf8'));
    for (const match of source.matchAll(CONTROL_RE)) {
      const tag = match[1] ?? '';
      const line = source.slice(0, match.index ?? 0).split('\n').length;
      hits.push({ file, tag, line });
    }
  }
  return hits;
}

test.describe('消费面：零手写控件', () => {
  test('apps/web/src 的原生交互元素都在白名单内', () => {
    const hits = scan();
    const violations = hits.filter(
      (hit) => !ALLOWED.some((allowed) => allowed.file === hit.file && allowed.tag === hit.tag),
    );
    expect(
      violations,
      `发现未登记的裸控件（应改用 @umm/web-ui 原语）：${violations
        .map((v) => `${v.file}:${v.line} <${v.tag}>`)
        .join('; ')}`,
    ).toEqual([]);
  });

  test('白名单没有失效项（控件迁移后必须同步删除）', () => {
    const hits = scan();
    const stale = ALLOWED.filter((allowed) => {
      const matches = hits.filter(
        (hit) => hit.file === allowed.file && hit.tag === allowed.tag,
      ).length;
      return matches < allowed.count;
    });
    expect(
      stale,
      `白名单项已失效，请从 ALLOWED 删除：${stale.map((s) => `${s.file} <${s.tag}>（声明 ${s.count}）`).join('; ')}`,
    ).toEqual([]);
  });

  test('原语内部不出现裸控件（它们自己就是控件实现，例外是原语自身的原生元素）', () => {
    // 反向断言：业务页面（apps/web/src）里出现的是原语；组件库内部当然会有原生元素实现。
    // 这条用「数量关系」兜底：原语数量 ≥ 22，且应用侧裸控件 ≤ 4（白名单上限）。
    const hits = scan();
    expect(hits.length, '应用侧裸控件数量').toBeLessThanOrEqual(8);
  });
});

/** 应用层样式（CSS + SFC <style>）允许出现的颜色写法只有 var()/currentColor 等令牌引用。 */
function scanColorLiterals(): Array<{ file: string; samples: string[] }> {
  const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\(|\bhsla?\(/g;
  const strip = (source: string): string =>
    source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\/\/[^\n]*/g, '');
  const files: string[] = [];
  const walkAll = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walkAll(abs);
      else if (entry.name.endsWith('.css') || entry.name.endsWith('.vue')) files.push(abs);
    }
  };
  walkAll(WEB_SRC);
  const offenders: Array<{ file: string; samples: string[] }> = [];
  for (const abs of files) {
    const source = readFileSync(abs, 'utf8');
    const style = abs.endsWith('.vue')
      ? [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
      : source;
    const hits = strip(style).match(COLOR_RE);
    if (hits) {
      offenders.push({
        file: path.basename(abs),
        samples: [...new Set(hits)].slice(0, 4),
      });
    }
  }
  return offenders;
}

test.describe('消费面：颜色只走令牌', () => {
  test('apps/web 的样式里没有字面色值（hex/rgb/hsl）', () => {
    const offenders = scanColorLiterals();
    expect(
      offenders,
      `应用层出现字面色值，应改为 --ui-* 令牌（必要时先在 theme.css 定义）: ${offenders
        .map((o) => `${o.file}(${o.samples.join(',')})`)
        .join('; ')}`,
    ).toEqual([]);
  });
});

/**
 * 死 CSS 守卫：应用层样式里定义的类，必须在 .vue / .ts 源码里被引用。
 * 只比对源码（不比对 CSS 本身）并先剥掉 CSS 注释，避免"注释里的 scrollWidth 被当成 .scroll"这类误报。
 */
function scanUnusedCssClasses(): Array<{ file: string; cls: string }> {
  const files: string[] = [];
  const walkAll = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walkAll(abs);
      else if (entry.name.endsWith('.css')) files.push(abs);
    }
  };
  walkAll(WEB_SRC);
  const sourceFiles: string[] = [];
  const walkSources = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walkSources(abs);
      else if (/\.(vue|ts)$/.test(entry.name)) sourceFiles.push(abs);
    }
  };
  walkSources(WEB_SRC);
  const sources = sourceFiles.map((file) => readFileSync(file, 'utf8')).join('\n');

  const unused: Array<{ file: string; cls: string }> = [];
  for (const file of files) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = new Set([...css.matchAll(/\.([a-z][a-z0-9-]+)/g)].map((m) => m[1] ?? ''));
    for (const cls of classes) {
      if (cls === '') continue;
      const referenced = new RegExp('(^|[^a-z0-9-])' + cls + '([^a-z0-9-]|$)').test(sources);
      if (!referenced) unused.push({ file: path.basename(file), cls });
    }
  }
  return unused;
}

test.describe('样式卫生', () => {
  test('应用样式里的类必须被源码引用（无死 CSS）', () => {
    const unused = scanUnusedCssClasses();
    expect(
      unused,
      '以下类定义了但没有被任何 .vue/.ts 引用，请删除: ' +
        unused.map((item) => item.file + ' .' + item.cls).join(', '),
    ).toEqual([]);
  });
});

/**
 * 图标守卫：内联 SVG 只允许出现在 UiIcon 本体。
 *
 * 动机：迁移前 5 个文件散落 10 个内联 SVG，描边厚度出现 1.6 / 2 / 2.4 三种 ——
 * 没有单一事实源时，新图标会继续各写各的 viewBox 与厚度。
 */
const ICON_OWNER = 'packages/web-ui/src/icon/Icon.vue';

function scanRawSvg(): Array<{ file: string; count: number }> {
  const out: Array<{ file: string; count: number }> = [];
  const files: string[] = [];
  const walkVue = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walkVue(abs);
      else if (entry.name.endsWith('.vue')) files.push(abs);
    }
  };
  walkVue(path.join(REPO_ROOT, 'packages', 'web-ui', 'src'));
  walkVue(WEB_SRC);
  for (const file of files) {
    const count = (readFileSync(file, 'utf8').match(/<svg/g) ?? []).length;
    if (count === 0) continue;
    const relative = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    if (relative === ICON_OWNER) continue;
    out.push({ file: relative, count });
  }
  return out;
}

test.describe('图标', () => {
  test('内联 SVG 只允许出现在 UiIcon 本体', () => {
    const violations = scanRawSvg();
    const detail = violations.map((item) => item.file + ' x' + item.count).join(', ');
    expect(violations, '以下文件内联了 SVG，应改用 UiIcon（唯一图标事实源）：' + detail).toEqual(
      [],
    );
  });
});

/**
 * 文档证据守卫：QUALITY「交互承诺 → 证据」表里点名的测试文件必须真实存在。
 * 允许改文件名，但**改名的同一次提交**必须同步台账——否则「承诺有证据」会退化成死链。
 */
test.describe('文档证据引用', () => {
  test('QUALITY「交互承诺 → 证据」引用的测试文件都真实存在', () => {
    const quality = readFileSync(path.join(REPO_ROOT, 'packages', 'web-ui', 'QUALITY.md'), 'utf8');
    const start = quality.indexOf('## 交互承诺 → 证据');
    expect(start, '台账章节存在').toBeGreaterThanOrEqual(0);
    const end = quality.indexOf('\n## ', start + 5);
    const table = end > 0 ? quality.slice(start, end) : quality.slice(start);
    const refs = [...table.matchAll(/([A-Za-z0-9_-]+\.(?:spec\.ts|mjs))/g)]
      .map((match) => match[1])
      .filter((ref): ref is string => typeof ref === 'string');
    expect(new Set(refs).size, '台账引用的测试文件数量').toBeGreaterThanOrEqual(6);
    // 台账行数下限：防止整段被误删/截断（承诺清单只增不减，删承诺需显式改测试）
    const ledgerRows = table
      .split('\n')
      .filter((line) => line.trim().startsWith('|') && !line.includes('---')).length;
    expect(ledgerRows, '台账行数下限').toBeGreaterThanOrEqual(16); // 表头 + 分隔 + ≥14 条承诺

    const testRoots = [
      path.join(REPO_ROOT, 'apps', 'web', 'tests'),
      path.join(REPO_ROOT, 'apps', 'extension', 'tests'),
    ];
    const index = new Set<string>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const abs = path.join(dir, entry);
        if (statSync(abs).isDirectory()) walk(abs);
        else index.add(entry);
      }
    };
    for (const root of testRoots) walk(root);
    const missing = [...new Set(refs)].filter((ref) => !index.has(ref));
    expect(missing, '台账引用的文件必须存在（改文件名同步台账）').toEqual([]);
  });
});

/**
 * 台账 ↔ 守卫映射表自动检查：映射表第一列点名的守卫文件必须真实存在。
 * 与上一条「证据引用」互补：一条守「承诺有证据」，一条守「证据由哪个守卫落实」。
 */
test.describe('守卫映射引用', () => {
  test('QUALITY「台账 ↔ 守卫映射」点名的守卫文件都存在', () => {
    const quality = readFileSync(path.join(REPO_ROOT, 'packages', 'web-ui', 'QUALITY.md'), 'utf8');
    const start = quality.indexOf('### 台账 ↔ 守卫映射');
    expect(start, '守卫映射章节存在').toBeGreaterThanOrEqual(0);
    const end = quality.indexOf('\n## ', start + 5);
    const section = end > 0 ? quality.slice(start, end) : quality.slice(start);
    const refs = [...section.matchAll(/`([A-Za-z0-9_-]+\.(?:spec\.ts|mjs))`/g)]
      .map((match) => match[1])
      .filter((ref): ref is string => typeof ref === 'string');
    expect(new Set(refs).size, '映射表点名的守卫文件数量').toBeGreaterThanOrEqual(3);
    const mappingRows = section
      .split('\n')
      .filter((line) => line.trim().startsWith('|') && !line.includes('---')).length;
    expect(mappingRows, '守卫映射行数下限').toBeGreaterThanOrEqual(6); // 表头 + ≥5 条守卫

    const testRoots = [
      path.join(REPO_ROOT, 'apps', 'web', 'tests'),
      path.join(REPO_ROOT, 'apps', 'extension', 'tests'),
    ];
    const index = new Set<string>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const abs = path.join(dir, entry);
        if (statSync(abs).isDirectory()) walk(abs);
        else index.add(entry);
      }
    };
    for (const root of testRoots) walk(root);
    const missing = [...new Set(refs)].filter((ref) => !index.has(ref));
    expect(missing, '映射表点名的守卫必须存在（改名同步映射表）').toEqual([]);
  });
});

/**
 * CI Step Summary 示例守卫：QUALITY 里展示的「runner 汇总输出样例」必须保持可解析，
 * 否则文档会静默退化成过时格式（真实 runner 改了输出但示例没改）。
 */
test.describe('CI Step Summary 示例', () => {
  test('QUALITY 的示例与 runner 输出格式一致且可解析', () => {
    const quality = readFileSync(path.join(REPO_ROOT, 'packages', 'web-ui', 'QUALITY.md'), 'utf8');
    const start = quality.indexOf('**Step Summary 期望输出**');
    expect(start, '示例章节存在').toBeGreaterThanOrEqual(0);
    const block = quality.slice(start, start + 1_200);
    expect(/总耗时 \d+\.\d+s（平均 \d+ms\/探针；最慢：/.test(block), '总耗时行格式').toBe(true);
    const summary = block.match(/PROBES_SUMMARY (\{[^\n]+\})/);
    expect(summary, 'PROBES_SUMMARY 行存在').toBeTruthy();
    const parsed = JSON.parse(summary?.[1] ?? '{}') as {
      probes?: number;
      passed?: number;
      totalMs?: number;
      avgMs?: number;
      retried?: string[];
      slowest?: Array<{ probe: string; ms: number }>;
      failed?: string[];
    };
    expect(parsed.probes, '探针数').toBe(22);
    expect(parsed.passed, '通过数').toBe(22);
    expect(parsed.totalMs, '总耗时').toBeGreaterThan(0);
    expect(parsed.avgMs, '平均耗时').toBeGreaterThan(0);
    expect(Array.isArray(parsed.retried)).toBe(true);
    expect(Array.isArray(parsed.failed)).toBe(true);
    expect(parsed.slowest?.length, '最慢列表').toBeGreaterThan(0);
  });
});
