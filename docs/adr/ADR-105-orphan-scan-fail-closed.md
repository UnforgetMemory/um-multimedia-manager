# ADR-105: orphan 守卫扫描根缺失/为空时 fail-closed

- **日期**: 2026-12-02
- **状态**: Accepted（缺失或空的 scope root 不再静默跳过；bite 已证明）
- **前置**: ADR-090（审查指出 orphan guard 的 zero-scan root fail-open）
- **范围**: `apps/extension/scripts/check-orphan-tests.cjs`

## 问题

`collectScope()` 原先对每个 scope root：

```js
if (!fs.existsSync(abs)) continue;
```

因此 `packages/application/src` 被误删、改名或路径写错时，守卫只是少扫一个目录；
其余目录仍可能 PASS，baseline 也保持「未新增孤儿」。这是典型的 zero-scan fail-open。

## 修法

`collectScope()` 收集 `scanFailures`：

- root 不存在 → `<dir> (missing)`；
- root 存在但 `walk()` 返回 0 文件 → `<dir> (empty)`；
- 任一失败立即输出明确列表并 `process.exit(1)`，不再进入 baseline 比较。

正常 scope 的 10 个 root 全部有源码，此改动不改变正常结果。

## 验证

正常：

```
✅ orphan-tests ratchet: PASS (335 covered, 34/369 uncovered, baseline holds)
```

**bite**：临时把 `packages/application/src` 改名为 `src.__bite__`：

```
❌ orphan-tests: scope scan failed closed (missing/empty roots):
- packages/application/src (missing)
```

恢复后重新 PASS。

## 回归

| 项                                                                                  | 结果                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------- |
| `orphan:check`                                                                      | ✅ PASS（335 covered / 34 baselined） |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §76                            |

## 边界

- 这是守卫脚本变更，不改变生产代码；
- 如果未来某个 scope root 合法变为空目录，必须显式从 `SCOPE_ROOTS` 移除并补 ADR，
  不能靠静默跳过；
