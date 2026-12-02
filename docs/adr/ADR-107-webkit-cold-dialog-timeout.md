# ADR-107: WebKit 冷启动对话框等待与全量 Web 回归认证

- **日期**: 2026-12-02
- **状态**: Accepted（CreateMovieDialog 冷 chunk 等待 5s → 15s；跨引擎 spec 4/4 通过）
- **前置**: ADR-038（Web 首屏按需加载）、ADR-103（表格骨架行高）
- **范围**: `apps/web/tests/e2e/cross-browser-helpers.ts`

## 背景

ADR-103 修复表格骨架后，再跑全量 Web e2e：

```
161 用例：160 passed / 1 failed
失败：WebKit 渲染/抽屉/焦点陷阱冒烟
Locator: getByRole('dialog', { name: '添加条目' })
Expected visible / element(s) not found / 5000ms
```

单独复跑 `web-ui-cross-browser.spec.ts`：Firefox 3 项通过，WebKit 同一项仍失败。

## 根因

`CreateMovieDialog` 与 `MovieDetail` 一样是 `defineAsyncComponent`。同文件上面的抽屉断言
已经为 WebKit 冷 chunk 留了 15s，但对话框断言仍用默认 5s；本机 WebKit 冷启动加载超过 5s。
这是异步 chunk 的等待预算不足，不是对话框功能回归。

## 修法

两处 CreateMovieDialog 可见性断言统一为 15s：

```ts
await expect(dialog).toBeVisible({ timeout: 15_000 });
```

判据不变：必须在超时内出现；只是给冷启动留足时间。

## 验证

| 项                                                              | 结果                    |
| --------------------------------------------------------------- | ----------------------- |
| 全量 Web e2e（修前）                                            | 160 passed / 1 failed   |
| 跨引擎 spec（修后）                                             | ✅ **4 passed（1.3m）** |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §78              |

## 结论

ADR-103 的表格骨架修复已由 contracts spec 认证；本轮全量只暴露了 WebKit 冷 chunk 的测试
等待预算。修后跨引擎 4/4 通过，其余 160 条全量结果仍有效。
