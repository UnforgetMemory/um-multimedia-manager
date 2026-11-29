/**
 * @umm/web —— 本地管理界面的 Vite SPA（ADR-028 D2：独立 Node API + 独立 Vite SPA）。
 *
 * 取数约定：客户端一律走**同源相对路径**（`/health`、`/api/*`）；dev/preview 经下方
 * proxy 打到本地 server（默认 127.0.0.1:8787，可用 UMM_SERVER_ORIGIN 覆盖），
 * 生产形态由部署方同源服务（server 无 CORS 头，跨源直连本就不被支持）。
 */
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';

const serverOrigin = process.env.UMM_SERVER_ORIGIN ?? 'http://127.0.0.1:8787';
const proxy = {
  '/api': { target: serverOrigin, changeOrigin: false },
  '/health': { target: serverOrigin, changeOrigin: false },
} as const;

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  base: './',
  server: {
    proxy,
    watch: {
      // 工具在目标文件旁建临时目录做原子写（`.<name>.<pid>.<uuid>.tmpdir/`）；
      // Vite 监视到这些临时文件会 EBUSY 崩溃（Windows），直接忽略。
      ignored: ['**/.*.tmpdir/**', '**/.*.tmp'],
      // workspace 包经 node_modules 的 **junction** 链接进依赖树；Windows 下 chokidar 默认
      // 不追符号链接，导致 packages/web-ui 的改动被漏掉、dev server 长期返回旧模块
      // （实测过三次：use-overlay 的 inert、Table 的 #empty 插槽都因此"看起来没生效"）。
      followSymlinks: true,
    },
    fs: {
      // 同上：允许经 junction 访问 workspace 源码（默认只在 root 内）。
      allow: ['..', '../..'],
    },
  },
  // workspace 源码直接参与 HMR：不要预打包（预打包产物不会随源码更新）。
  optimizeDeps: { exclude: ['@umm/web-ui'] },
  preview: { proxy },
  build: { outDir: 'dist', emptyOutDir: true },
});
