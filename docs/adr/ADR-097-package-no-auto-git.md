# ADR-097: 打包脚本不再自动提交/打 tag，且强制全新构建

- **日期**: 2026-12-02
- **状态**: Accepted（移除自动 git 操作；`package:*` 先写版本再 build 再 zip；+3 守卫测试）
- **前置**: ADR-090（umreview 治理项：`package:patch` 自动 commit/tag 且不重建）
- **范围**: `apps/extension/scripts/package.js`、`apps/extension/tests/unit/package-script.spec.ts`、`AGENTS.md`

## 问题

`npm run package:patch` 原行为：

1. 只检查 `dist/` 是否存在，**不重新构建** → 可能把旧产物当新版本发出；
2. 自动 `git add package.json wxt.config.ts`；
3. 自动 `git commit -m "chore: bump version …"`；
4. 自动 `git tag -a v…`。

这既违反 `um` 的人工确认禁令（commit/tag 必须逐次展示并确认），也与「构建产物必须对应当前源码」冲突。

## 决策

`package:*` 现在只做四件事：

1. 读取并写入新版本（`package.json` + `wxt.config.ts`）；
2. **执行 `npm run build`**（含 CSS publicDir 同步、WXT、fix-paths），实时显示输出；
3. 生成 changelog 与 ZIP；
4. 输出人工后续步骤（review diff → 人工 commit/tag/push）。

明确禁止：脚本内任何 `git add` / `git commit` / `git tag`。Git 状态检查仍保留，但只读。

顺带：产物检查从 `execCommand('ls dist')` 改成 `readdirSync(distDir)`，去掉 Windows 下对 shell `ls` 的依赖。

## 守卫测试（+3）

| 用例              | 断言                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------- |
| 禁止自动 git 操作 | 剥掉注释后的源码不得含 `git add/commit/tag`，不得有 `createGitTag`                    |
| 构建顺序          | `packageJson.version = newVersion` < `execSync('npm run build')` < `await createZip(` |
| 跨平台产物检查    | 使用 `readdirSync(distDir)`，不依赖 `ls dist`                                         |

**bite**：临时插回 `execCommand('git tag -a v-test …')` → **1 failed**；复原 **3 passed**。

## 真实验证

执行 `npm run package -- none`（不改版本号，只验证完整流程）：

```
Step 5: Building fresh artifacts...
✓ Found 5 entries in dist directory
✓ ZIP package created: …releases/umm-multimedia-manager-5.19.0-….zip
✅ Packaging completed successfully!
HEAD before = 3b6a9c7
HEAD after  = 3b6a9c7
```

产物 ZIP 由本次新构建生成；没有新增 commit 或 tag。

## 验证

| 项                                                                                  | 结果                     |
| ----------------------------------------------------------------------------------- | ------------------------ |
| `package-script.spec`                                                               | ✅ 3 passed              |
| `npm run package -- none`                                                           | ✅ exit 0（build + zip） |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §68               |

## 影响

- `package:patch/minor/major` 不再自动提交或打 tag；这是**预期的治理修复**；
- 打包耗时增加一次完整构建（数秒），但避免发出旧版本；
- 用户若想保留自动发布，必须显式走 `umrelease` 并完成人工确认协议。
