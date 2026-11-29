# ADR-041: apps/web 以轻量 i18n 运行时替代 vue-i18n（首屏 −17.4 KB gzip）

- **日期**: 2026-11-25
- **状态**: Accepted（用户目标「性能优化」；度量输入 = 2026-11-25 只读性能审计：vue-i18n 是首屏最大单笔可移除依赖）
- **前置**: ADR-038（web 首屏性能：代码拆分/取数修正）、ADR-033（web 面 iOS 语言，与文案无关）
- **范围**: `apps/web`（运行时与 import 面）；**词典文件零改动**（`src/locales/{zh-CN,zh-TW,en}.ts` 仍是唯一事实源）

## 背景（实测）

2026-11-25 性能审计测得：把 `vue-i18n` 换成最小 shim，首屏初始 JS 可减 **−55.59 KiB raw / −17.76 KiB gzip（≈16%）**。
逐项核对本 SPA 的实际用法后确认只用到了极小的子集：

- 扁平点号键查表（`t('mv.wall.resultCount')`）；
- `{name}` 插值（`t('health.online', { version })`）；
- 英语 2 形态复数（4 个文案用 `单数 | 复数` 管道，如 `'{count} record | {count} records'`）；
- 响应式 locale（切换语言 → 组件重渲染；`Intl.DateTimeFormat` 直接读 `locale.value`）。

**未使用**：linked messages（`@:key`）、自定义 plural rule、number/datetime formats、`$t` 模板全局、
`<i18n-t>` 组件、`te/tm`。`vue-i18n.runtime.*` 别名也被实测证明无效（runtime 包与普通包体积相同，v11）。

## 决策

### D1 自研运行时 `apps/web/src/i18n.ts`（约 80 行）

```ts
resolveMessage(target, key, named?) // 纯函数：查表 → 复数选择 → {name} 插值 → 缺失回退
setLocale(locale) / getLocale()     // 模块级 ref（切换即触发渲染期 t() 重算）
t(key, named?)                      // 当前语言翻译
useI18n() => { t, locale }          // 与 vue-i18n 同形状，消费方只改 import 路径
```

语义与 vue-i18n 对齐：缺失键回落 **zh-CN**、再缺渲染键名本身；`t(key,{count})` 在 `en` 下
`count === 1` 取单数形态、其余取复数；`zh-CN/zh-TW` 无复数分支（只取第一形态）。

### D2 接线改动

- 23 个 SFC/TS 的 `import { useI18n } from 'vue-i18n'` → 本地 `./i18n` / `../i18n`（调用面零改动）；
- `main.ts` 删除 `createI18n` 插件安装，改在挂载前 `setLocale(loadStoredLocale() ?? detectLocale(navigator.language))`；
- 词典 `locales/index.ts` 零改动，只更新头注（运行时位置 + 唯一词典事实源）。

### D3 测试与守卫

- `web-locales.spec.ts` 的英语复数/插值/回退断言从「用 vue-i18n 测词典」改为「用**本项目运行时**测词典」
  （词典本身仍由它守：三语键集一致、en 纯 ASCII、首帧标题一致）；新增 3 例运行时语义
  （`{name}` 插值与缺参占位、缺失键回退、`setLocale` 响应式）。
- `web:e2e` 的三语布局/语言切换/首帧 lang 用例继续覆盖渲染面；`web-bundle-budget` 逼近上限时会被拦（阈值不动）。

### D4 依赖处置（刻意不动）

`vue-i18n` 仍保留在 `apps/web/package.json`（扩展 SPA 仍在用它，workspace 依赖是提升的）。
**删除 apps/web 的依赖声明需要改 package-lock 并走依赖治理**，不在本 ADR 自动执行；登记为清理批次候选。

## 影响与验证

| 项 | 结果 |
| --- | --- |
| 首屏静态入口 JS（index + src 两 chunk） | **93.3 → 75.9 KiB gzip（−17.4 KiB，−18.7%）**；raw 273.9 → 218.8 KiB |
| JS 全部 chunk 之和（预算口径） | 112.0 → **94.6 KiB gzip** / 277.4 KiB raw（预算 120/400，未动阈值） |
| CSS | 74.2 / 14.0 KiB（不变） |
| `npm run type-check`（6 workspace） | ✅ exit 0 |
| `web-locales.spec.ts` | ✅ 11 passed（含 3 例新运行时语义；bite：删英语复数选择 → count=2 用例红） |
| `npm run web:e2e` | ✅ **148 passed（7.0m）**（三语切换/布局/首帧 lang 全量） |
| `npm run web:probes` | ✅ **21/21、1045 断言、0 重试** |
| `test:unit` 全量 / 13 项静态门禁 / `build` | ✅ **3649 passed / 0 failed** / ALL PASS / exit 0 |

## 风险与剩余

1. **语义收窄**：不支持 linked messages / 自定义 plural rule / number·datetime formats。当前全仓零消费；
   若将来出现，需先补实现或重新评估引回 vue-i18n（ADR 修订）。
2. 复数规则只覆盖英 2 形态；若新增第三形态语言（如 ru/pl），需扩展 `selectPlural` 与词典校验。
3. `vue-i18n` 依赖声明仍在 apps/web（见 D4），清理需锁文件更新 + 依赖治理批次授权。
