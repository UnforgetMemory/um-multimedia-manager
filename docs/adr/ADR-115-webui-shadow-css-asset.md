# ADR-115: web-ui 浮层 CSS 发为独立 asset（douban-main −44.7 KiB）

- **日期**: 2026-12-02
- **状态**: Accepted（`?inline` → `?url` + 运行时 fetch；douban-main 716.4 → 671.7 KiB）
- **前置**: ADR-086（Douban CSS 资产化）、ADR-114（early 叶片）、ADR-084（体积棘轮）
- **范围**: `scenario/douban/main.ts`、`wxt.config.ts`、`scripts/check-bundle-budget.mjs`

## 问题

`webui-shadow.css` 是 Tailwind 按白名单生成的 **44.7 KiB** 浮层样式，之前以 `?inline`
字符串打进 `douban-main.js`。每个豆瓣页面都要解析这 44.7 KiB 文本，即使页面用不到全部原语。

## 修法

- `import '…webui-shadow.css?url'`：让构建器把编译结果发成
  `content-scripts/douban-main.css`（44.7 KiB）；
- `mountDoubanMain` 在挂载页面 app 前 **fetch 一次**（模块级 Promise 缓存，失败清缓存可重试），
  `setWebuiShadowCss()` 后由 `mount-app` 注入每个 shadow root；
- CSS 失败时抛错 → 外层 catch，page app 不挂载（fail-closed，不出现无样式 overlay）。

### 为什么不用 `?url` 的返回值

内容脚本没有 `document.currentScript`；Vite 生成的 `new URL('douban-main.css', document.baseURI)`
会解析到宿主页（`https://movie.douban.com/douban-main.css`）。因此：

- 保留 `?url` import 触发 asset 发射（引用在错误信息里，避免被 tree-shake）；
- 运行时用稳定扩展路径 `chrome.runtime.getURL('content-scripts/douban-main.css')`；
- `bundle:check` 同时验证「文件存在且 ≥30 KiB」和「Chrome/Firefox manifest 放行
  `content-scripts/*.css`」——入口改名或 WAR 回退会立刻红。

WAR 仍只对豆瓣 5 个 host 放行；暴露的是非敏感 UI CSS。

## 体积

| 入口             | 改前         | 改后         | 变化                 |
| ---------------- | ------------ | ------------ | -------------------- |
| `douban-main.js` | 716.4 KiB    | **671.7**    | **−44.7**            |
| **8 入口合计**   | **1266 KiB** | **1221 KiB** | **−45 KiB（−3.6%）** |

douban-main 基线 720 → **675 KiB**。

## 验证

| 项                                                                 | 结果                                                                    |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Douban 语言/早期/详情 e2e                                          | ✅ 26 passed（39.8s）                                                   |
| 全量扩展 e2e                                                       | ✅ **321/321 passed（9.7m）**                                           |
| `bundle:check`                                                     | ✅ 1221 KiB + `content-scripts/douban-main.css` 44.7 KiB + 双浏览器 WAR |
| `type-check` / `test:unit` / 18 门禁 / `build` / `gates:self-test` | ✅ 全绿                                                                 |

## 边界

- asset 文件名与入口名绑定（`douban-main.css`）；WXT 改名会由 bundle guard 拦截；
- 首次挂载多一次本地 fetch（<10ms，document_idle，early 壳已覆盖首帧）；
- 若 fetch 失败，页面不进入无样式挂载；错误会打印 asset URL 便于排障。
