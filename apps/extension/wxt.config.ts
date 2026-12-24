import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { devVersionSegment } from './src/libraries/utils/dev-version';

/**
 * Extension version — single source inside this config; kept in sync with
 * package.json (npm run package:* updates both).
 */
const VERSION = '5.20.1';

const PROD_NAME = 'UMManager - 多媒体管理器';
const DEV_NAME = `${PROD_NAME} (DEV)`;

/**
 * Opt-in "isolated dev build" flag: when UMM_DEV is set (e.g. a manual
 * `UMM_DEV=1 npx wxt build`), the build goes to dist-dev/ instead of dist/
 * so it can't clobber the production artifact. The canonical dev build is
 * `npm run dev:build` (no watch/HMR) and does NOT need this flag — it is
 * distinguished by `--mode development` alone.
 * The env var is checked here because defineConfig only accepts a static
 * object — manifest alone can be a function, but the outDir and other
 * top-level fields cannot.
 */
const isDevBuild = !!process.env.UMM_DEV;
const EXTENSION_ROOT = fileURLToPath(new URL('.', import.meta.url));

/** Full human-readable dev version, e.g. "5.12.0-dev.20260819.1425". */
function devVersionName(): string {
  const now = new Date();
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${VERSION}-dev.${y}${mo}${d}.${hh}${mm}`;
}

export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  hooks: {
    // Every WXT build path (npm scripts, CI matrix, release workflow) must
    // materialize the static CSS assets before publicDir is copied. Keeping
    // this here prevents a caller from building a ZIP without overlay.css.
    'build:before': () => {
      for (const script of ['scripts/copy-douban-css.mjs', 'scripts/copy-sehuatang-css.mjs']) {
        execFileSync(process.execPath, [script], { cwd: EXTENSION_ROOT, stdio: 'inherit' });
      }
    },
  },
  alias: {
    '@': './src',
  },
  publicDir: 'icons',
  // WXT 会整体覆盖 vite 的 config.server.watch（core/builders/vite/index.mjs
  // 只读取自身的 watchOptions 配置面），因此监视忽略必须声明在这里，函数
  // 形式跨 chokidar 版本稳健。.um.agents 是 agent 运行时/记忆区（编辑工具
  // 以临时文件原子写入）——Vite 监视其中的 .tmp 会 EBUSY 崩溃 dev 进程；
  // tmp-fixture 是视觉探针产物，只会 spam chokidar。
  watchOptions: {
    ignored: [(path: string) => path.includes('.um.agents') || path.includes('tmp-fixture')],
  },
  // WXT appends the browser-mv suffix: 'dist' → dist/chrome-mv3,
  // 'dist-dev' → dist-dev/chrome-mv3.
  outDir: isDevBuild ? 'dist-dev' : 'dist',
  // 发布物命名：W3（2026-10-09）起包名为 @umm/extension，WXT 会按包名派生
  // "ummextension-*.zip"；显式钉回产品名，保持商店/发布流程的既有工件名。
  zip: {
    name: 'um-multimedia-manager',
  },
  manifest: (env) => {
    // Dev-flavored = serve(HMR) / UMM_DEV build / 传统 dev 构建
    // (--mode development)：统一带 (DEV) 名 + 基版本.HHMM 时分段，
    // 见 src/libraries/utils/dev-version.ts）+ 完整时间戳 version_name。
    const devFlavored = isDevBuild || env.command === 'serve' || env.mode === 'development';
    return {
      /*
       * ADR-086：注入层 CSS 已从 bundle 迁到 douban-css/*.css（构建前由
       * scripts/copy-douban-css.mjs 同步到 publicDir），content script 要 fetch 它们必须在这里放行。
       * 只放行 CSS 与豆瓣 5 个 host，不扩大可探测面。
       */
      web_accessible_resources: [
        {
          // `content-scripts/*.css` = Vite `?url` 发出的 web-ui 浮层样式（ADR-115）；
          // 仍只对豆瓣 5 个 host 放行，不扩大第三方可探测面。
          resources: ['douban-css/*.css', 'content-scripts/*.css'],
          matches: [
            '*://movie.douban.com/*',
            '*://music.douban.com/*',
            '*://book.douban.com/*',
            '*://search.douban.com/*',
            '*://www.douban.com/*',
          ],
        },
        {
          // 色花堂 overlay CSS 由 copy-sehuatang-css.mjs 生成（ADR-116），只对 4 个站点 host 放行。
          resources: ['sehuatang-css/*.css'],
          matches: [
            '*://www.sehuatang.net/*',
            '*://www.sehuatang.org/*',
            '*://sehuatang.net/*',
            '*://sehuatang.org/*',
          ],
        },
      ],
      name: devFlavored ? DEV_NAME : PROD_NAME,
      version: devFlavored ? `${VERSION}.${devVersionSegment(new Date())}` : VERSION,
      // chrome://extensions displays version_name instead of version when
      // present — carry the full timestamp there for dev builds only.
      ...(devFlavored ? { version_name: devVersionName() } : {}),
      // Runtime floor: Promise.withResolvers (request-queue.ts) is Chrome 119+.
      // Declaring it prevents a broken install on older Chrome instead of
      // failing at runtime (ADR-009 / optimization-blueprint E3).
      minimum_chrome_version: '119',
      description:
        '常见影视音乐平台的观看/收听记录管理工具，支持数据导入、清洗、合并和导出，提供 WebDAV 备份和第三方平台数据抓取功能。',
      permissions: [
        'storage',
        'notifications',
        'alarms',
        'contextMenus',
        'scripting',
        'activeTab',
        // 数据是用户的唯一副本：不加 unlimitedStorage 会被 Chrome 磁盘压力按 LRU 驱逐
        // 整个源的 IndexedDB（真机清零事故的候选成因之一，2026-10-06 排查）。
        'unlimitedStorage',
      ],
      host_permissions: [
        '*://movie.douban.com/*',
        '*://music.douban.com/*',
        '*://book.douban.com/*',
        '*://search.douban.com/*',
        '*://www.douban.com/*',
        '*://*.doubanio.com/*',
        '*://www.imdb.com/*',
        '*://neodb.social/*',
        '*://audiences.me/*',
        '*://*.m-team.cc/*',
        '*://ourbits.club/*',
        '*://hdhome.org/*',
        '*://hdarea.club/*',
        '*://pterclub.net/*',
        '*://www.pthome.net/*',
        '*://www.haidan.cc/*',
        '*://web5.mukaku.com/*',
        '*://www.sehuatang.net/*',
        '*://www.sehuatang.org/*',
        '*://sehuatang.net/*',
        '*://sehuatang.org/*',
        '*://javdb.com/*',
        '*://ptsbao.club/*',
        '*://pt.btschool.club/*',
        '*://discfan.net/*',
        '*://hhanclub.net/*',
        '*://hddolby.com/*',
        '*://hdfans.org/*',
        '*://pt.soulvoice.club/*',
        '*://hdtime.org/*',
        '*://piggo.me/*',
        '*://www.bilibili.com/*',
        '*://search.bilibili.com/*',
        '*://space.bilibili.com/*',
        '*://www.themoviedb.org/*',
        '*://bgm.tv/*',
        '*://bangumi.tv/*',
        '*://chii.in/*',
        '*://www.youtube.com/*',
        '*://m.youtube.com/*',
        // WebDAV sync - common providers (background fetch requires explicit host_permissions)
        'https://dav.jianguoyun.com/*',
        'https://webdav.jianguoyun.com/*',
        'https://dav.smzdm.com/*',
        'https://dav.sourceforge.net/*',
        // 本地镜像（P5-3；形态 A 手动通道）。match pattern 不含端口 ⇒ 覆盖任意端口。
        // 暂定=静态权限（推荐项；optional 备选的请求流待裁——改回仅删此两行 + 加请求 UI）。
        'http://127.0.0.1/*',
        'http://localhost/*',
      ],
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'self';",
        sandbox:
          "sandbox allow-scripts allow-forms allow-popups allow-modals; script-src 'self' 'unsafe-inline' 'unsafe-eval'; child-src 'self';",
      },
      options_page: 'options.html',
      options_ui: {
        page: 'options.html',
        open_in_tab: true,
      },
    };
  },
  entrypointsDir: 'entrypoints',
  srcDir: 'src',
  vite: () => ({
    plugins: [tailwindcss()],
    base: '',
    build: {
      // 与 tsconfig target 对齐（单一事实源）：ES2024 语法糖（如 using）由
      // esbuild 转译而非直出，故不会产出 Chrome 119 基线无法解析的代码。
      target: 'es2024',
      // Disable Vite's modulepreload tags in popup.html/options.html — Chrome's
      // preload scanner flags extension-page preloads of non-web-accessible
      // chunks as "cross-world extension resource mismatch" noise. Extension
      // pages load chunks locally, so preloading gains nothing.
      modulePreload: false,
      rolldownOptions: {
        output: {
          assetFileNames: 'assets/[name]-[hash][extname]',
          chunkFileNames: 'chunks/[name]-[hash].js',
          entryFileNames: '[name].js',
        },
      },
    },
  }),
});
