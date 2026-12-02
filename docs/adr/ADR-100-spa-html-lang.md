# ADR-100: SPA 语言切换同步 `<html lang>`（WCAG 3.1.1）

- **日期**: 2026-12-02
- **状态**: Accepted（`useLocaleSync` 挂载与跨标签页切换时同步 `document.documentElement.lang`）
- **前置**: ADR-069（popup 诚实态）、ADR-090（umreview 可选 a11y 项）
- **范围**: `apps/extension/src/feature/composables/use-locale-sync.ts`、`apps/extension/tests/unit/use-locale-sync.spec.ts`

## 问题

`popup/index.html` 与 `options/index.html` 都写死 `lang="zh-CN"`。`useLocaleSync` 只更新
vue-i18n 的 locale，不更新 `<html lang>`。切到英文或繁体后：

- 界面文案是新语言；
- 屏幕阅读器仍按简体中文发音；
- 违反 **WCAG 3.1.1 Language of Page**。

Web SPA 已在 `main.ts`/语言切换时同步 `lang`（有 e2e），扩展 SPA 是漏掉的那一半。

## 修法

`useLocaleSync` 增加 `applyDocumentLang()`：

```ts
const applyDocumentLang = (): void => {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale.value;
  }
};
```

- `onMounted`：先同步当前语言，再注册 storage 监听；
- `onChange`：解析并写入新 locale 后，立即同步 `<html lang>`；
- 保留原有 zh-HK → zh-TW 降级规则与未知值透传行为。

## 测试

扩展现有 `use-locale-sync.spec.ts`：

- 挂载后 `document.documentElement.lang === 'zh-CN'`；
- `language: zh-CN → en` 后 `lang === 'en'`；
- 再切回 `zh-CN` 后 `lang === 'zh-CN'`。

**bite**：注释掉切换路径的 `applyDocumentLang()` → **1 failed**（切换英文后 html lang 必须跟随）；
复原 **5 passed**。

## 验证

| 项                                                              | 结果        |
| --------------------------------------------------------------- | ----------- |
| `use-locale-sync.spec`                                          | ✅ 5 passed |
| `type-check` / `test:unit` / 18 门禁 / `build` / `bundle:check` | 见审计 §71  |
| popup/options e2e                                               | 见审计 §71  |

## 备注

- 初始 HTML 的静态 `lang="zh-CN"` 在 Vue 挂载前仍存在，但窗口只有一帧且已有预涂主题机制；
  挂载后立即纠正；
- 此改动不影响 content script（它们不用 vue-i18n，也不挂载 popup/options SPA）。
