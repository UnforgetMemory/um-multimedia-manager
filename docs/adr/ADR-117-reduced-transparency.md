# ADR-117: 支持 `prefers-reduced-transparency`（降低透明度）

- **日期**: 2026-12-02
- **状态**: Accepted（顶栏 vibrancy 在系统降低透明度时退化为不透明底）
- **范围**: `packages/web-ui/src/theme.css`

## 背景

Web 顶栏使用 iOS Vibrancy 材质：

```css
--ui-material-chrome: color-mix(in oklab, var(--ui-page) 78%, transparent);
--ui-blur-chrome: saturate(180%) blur(20px);
```

这是纯装饰层。iOS/macOS 的「降低透明度」辅助功能会通过
`prefers-reduced-transparency: reduce` 暴露给 Web；不处理会让需要该设置的用户
仍然面对半透明 + 模糊的文字底。

## 决策

在同一 `theme.css` 增加：

```css
@media (prefers-reduced-transparency: reduce) {
  :root {
    --ui-material-chrome: var(--ui-page);
    --ui-blur-chrome: none;
  }
}
```

- 覆盖已有令牌，不新增 token；
- 值引用 `--ui-page`，明暗主题自动跟随；
- 同步删除 `apps/web/src/styles.css` 的 `.topbar` 与 `movies.css` 的
  `.shell--wide .topbar` 两处旧局部覆盖（同一语义三份声明，未来新增 chrome 材质会漏）；
  令牌级是唯一事实源；抽屉底栏 `mv-drawer-actions` 有自己的材质令牌，保留独立覆盖；
- 不支持的浏览器会忽略整块，行为不变（渐进增强）。

## 验证

| 项                              | 结果                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ds:check`                      | ✅ token tiers aligned                                                                                                                                                                                                                                                                    |
| `web:build`                     | ✅ 通过                                                                                                                                                                                                                                                                                   |
| `web-bundle-budget.spec`        | ✅ 3 passed                                                                                                                                                                                                                                                                               |
| `web-reduced-transparency.spec` | ✅ 1 passed（CDP 模拟 reduce → `backdrop-filter: none`、背景不透明）                                                                                                                                                                                                                      |
| 支持                            | Chromium/Edge **118+**（[Chrome 博客](https://developer.chrome.com/blog/css-prefers-reduced-transparency)）；Firefox 113+ 需 flag；Safari/WebKit **尚未实现**（整块忽略，[MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-transparency)） |

## 边界

- 只影响顶栏材质；页面其余表面本来就是不透明令牌；
- 对比度只增不减（去掉透明与模糊）；
- iOS/macOS 系统开关存在，但 Safari 目前不发送该媒体查询；本块对未来实现生效，
  不支持的浏览器行为完全不变；
- 不做运行时 JS 检测，CSS 媒体查询是唯一开关。
