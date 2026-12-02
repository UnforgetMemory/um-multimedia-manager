# ADR-110: 状态浮层白墨统一走 `--umm-ink-on-fill`

- **日期**: 2026-12-02
- **状态**: Accepted（FAB/状态按钮/评分按钮/推荐徽章 5 处 `#fff` → on-fill 令牌；+1 单测）
- **前置**: ADR-037（iOS 语义层）、ADR-040（状态浮层）、ADR-109（列表徽章同款）
- **范围**: `apps/extension/src/entrypoints/content/ui/video-overlay-styles.ts`、
  `apps/extension/src/entrypoints/content/ui/video-overlay-recommendations.ts`、
  `apps/extension/tests/unit/{video-overlay-ios,status-ink-tokens}.spec.ts`

## 问题

上一轮把列表徽章并入状态令牌后，详情浮层仍有多处裸白墨：

| 位置                    | 旧值                            |
| ----------------------- | ------------------------------- |
| `sBtnFloat`（状态 FAB） | `color:#fff`                    |
| `sStatusBtn` active     | `active ? '#fff' : accent`      |
| `sRatingBtn` active     | `active ? '#fff' : ratingBtnFg` |
| 确认按钮 active         | `color:#fff`                    |
| 推荐卡徽章              | `;color:#fff;`                  |

`#fff` 与 `--umm-ink-on-fill` 当前同值，但令牌是**双主题同值的语义决定**；写死会绕开未来
墨色调整，也让「on-fill」只在部分控件生效。

## 修法

5 处统一为：

```css
color: var(--umm-ink-on-fill, #fff);
```

动态分支改为 `active ? 'var(--umm-ink-on-fill,#fff)' : accent`。
fallback 保留 `#fff`：无 UMM 注入的宿主页仍可读。

## 测试

- `video-overlay-ios.spec` 的 active 断言从 `color:#fff` 更新为
  `color:var(--umm-ink-on-fill,#fff)`；
- 新增 `status-ink-tokens.spec`：两个文件必须含 on-fill 令牌，且不得再出现
  `color:#fff` 或 `active ? '#fff'`。

**bite**：把 FAB 的令牌改回 `color:#fff` → **1 failed**；复原 **1 passed**。
相关 video-overlay 单测合计 **32 passed**。

## 验证

| 项                                                                                  | 结果         |
| ----------------------------------------------------------------------------------- | ------------ |
| `status-ink-tokens.spec`                                                            | ✅ 1 passed  |
| video-overlay 相关                                                                  | ✅ 32 passed |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` / `gates:self-test` | 见审计 §81   |

## 边界

- 只改 CSS 值来源，视觉值不变（白墨）；
- token 字符串比 `#fff` 长约 17 B/处：`bilibili.js` 52.1 KiB / `youtube-homepage.js` 57.0 KiB，
  超出原 52/57 KiB 基线 0.1/0.0 KiB；按 ADR-084 的「说明代价后上调」把两条基线各 +1 KiB
  （53/58），换取单一墨色来源；
- `sBadge` 的状态色仍由 `STATUS_COLORS` 决定，不在本轮范围；
- 推荐卡徽章是 host 页 light DOM，fallback 必须保留。
