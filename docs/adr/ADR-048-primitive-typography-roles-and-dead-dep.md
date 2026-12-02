# ADR-048: 原语内部的排版令牌化（含星形字形）与 apps/web 死依赖清理

- **日期**: 2026-12-01
- **状态**: Accepted（补 ADR-046 D2 的可见性缺口：CSS 守卫看不到 Vue 模板里的 Tailwind 任意值）
- **前置**: ADR-033（角色刻度）、ADR-041（web 轻量 i18n 运行时）、ADR-046（密度档 + web 排版令牌化）
- **范围**: `packages/web-ui/src/rating/Rating.vue`、`apps/extension/scripts/check-design-tokens.cjs`、`apps/web/tests/probes/ui-rating.mjs`、`apps/web/package.json`、`package-lock.json`、README/QUALITY/AGENTS/ci 计数

## 背景

ADR-046 D2 立了「web 面字号必须走角色令牌」的规矩，但它的实现只扫 **CSS 文件的 `font-size` 声明**。
Vue 单文件组件里的字号是 **Tailwind 任意值**（`text-[15px]`），既不是 `font-size:` 声明、也不在 `.css`
文件里——于是整类漂移对守卫不可见。

实测到的实例：`Rating.vue` 的星形字形。

```js
props.size === 'sm' ? 'text-[15px]' : 'text-[17px]',
```

- 15 / 17 都不在 iOS 刻度上（刻度是 11/12/13/14/15/16/20/24/28/32/36）；
- 这两个值在 1080p 以上**不随密度档上移**：4K 下正文 20px、星形仍是 17px，视觉上"缩水"；
- 探针 `ui-rating` 把 17px 钉死成断言，于是"错的值"被守住了——比没有守卫更糟。

另外发现 `apps/web/package.json` 仍声明 `vue-i18n`（ADR-041 已把运行时换成自研 shim，`apps/web/src`
零 import）。它不影响产物体积（未 import 就不会打包），但会误导读者、扩大依赖面与审计面。

## 决策

### D1 原语字号走角色工具类，星形随密度档缩放

```js
// sm → body 角色（基准 14 → 1080p 16 → 1440p 18 → 4K 20）
// md → title 角色（基准 16 → 18 → 20 → 24）
props.size === 'sm' ? 'text-ui-body' : 'text-ui-title',
```

- md 从 17 → 16（title 基准），sm 从 15 → 14（body 基准）：两者各 −1px，**差值仍是 2px**
  （旧 17−15 / 新 16−14），观感层级不变。
- 刻度实际值（`theme.css`）：display 24 / title-lg 20 / **title 16** / subtitle 14 / **body 14** /
  body-sm 13 / small 12 / caption 11。首版我以为 body 是 15，探针的基准断言（14px）当场把这个
  误判打成红——这正是「基准 pin + 角色 pin」两段式断言的价值。
- 更大的收益是大屏：星形现在与正文同阶梯增长。
- 探针相应改为**两段式**：`rating.size.md.role` / `rating.size.sm.role` 断言「字号 == 解析后的角色值」，
  `rating.size.md` 仍钉具体基准值 16。前者保证「跟随角色」，后者保证「基准不悄悄变」——
  只钉 px 会在刻度调整时假红，只钉角色会在基准漂移时假绿。

### D2 新增 SFC 层守卫 `checkVueTypography`

`ds:check` §5 增加一条：扫描 `packages/web-ui/src/**/*.vue` 与 `apps/web/src/**/*.vue` 原文，
禁止 `text-[<数字>px]` / `text-[<数字>rem]`；字号必须写 `text-ui-*` 角色类或
`text-[var(--ui-font-size-*)]`。

- 只守**字号**，不碰 `max-w-[560px]` / `h-[2px]` 这类几何值——抽屉宽度、指示条厚度不是排版刻度，
  一锅端会把合法写法也禁掉（实测：误报会让守卫被绕过而不是被遵守）。
- 自检语料三象限：角色类/var()/非字号任意值通过、`text-[15px]` 变红、（与 CSS 守卫共用）空语料红。
- 当前基线：**52 个 SFC / 0 处任意字号**。

### D3 抽屉与大海报的密度档：断言锁定位置（不改实现）

盘查时怀疑「文档说抽屉/大海报随档加宽，但代码没有」——实测**已实现**，只是位置在应用层：
`.mv-drawer { max-width: 640/720/800 }` 与 `.mv-drawer .big-poster { 148/168/192 }` 写在
`apps/web/src/movies/movies.css` 的三个 `@media (min-width: …)` 里，而 dialog / toast 的档位在
`packages/web-ui/src/component-styles.css`。

- 之所以要实测：`.mv-drawer`（0,1,0）与 primitive 的 `max-w-[560px]`（0,1,0）**同特异性**，
  谁生效取决于样式注入顺序——这类问题不能靠读代码下结论。
- 结论：`web-ui-density` 在 4K 档新增断言 **抽屉 800 / 大海报 192**（连同已有 dialog/toast 断言），
  把这件"文档声称的事实"变成可执行证据。
- 位置分散（原语档位 vs 应用档位）刻意保留：宽度是**产品决策**，不该由原语替应用决定。

### D4 `apps/web` 去掉未使用的 `vue-i18n` 声明

- `package.json` 与 `package-lock.json` 的 `packages['apps/web'].dependencies` 同步移除；
  `node_modules/vue-i18n` **保留**（`@umm/extension` 仍依赖它）。
- 验证：`npm ls vue-i18n` 只剩 `@umm/extension`；`npm install --package-lock-only --offline`
  报 `up to date, audited 357 packages`（锁与清单一致）；`web:build` + 体积预算用例仍绿。

### D5 刻意不做

- **不**把 `vue-i18n` 从仓库移除：扩展 SPA 的 options/popup 仍用它（ADR-041 只换了 apps/web）。
- **不**在原语里内置密度档宽度变量（`--ui-drawer-w`）：宽度是产品决策，见 D3。
- **不**给 `text-[...]` 加白名单逃生门：字号没有"合理字面量"的场景，需要新字号时加刻度角色。

## 守卫与验证

| 项                                                     | 结果                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `ds:check --self-test`                                 | ✅ **11 cases**（新增 2：SFC 角色类通过 / `text-[15px]` 变红）                                |
| `ds:check`                                             | ✅ 新增行 `primitive/app SFC typography on roles (52 files, 0 arbitrary text-[..px])`         |
| bite：把 `text-[15px]`/`text-[17px]` 放回 `Rating.vue` | ✅ 红 2 处（`class text-[15px] — 字号必须走 text-ui-* 角色类`）                               |
| `ui-rating` 探针                                       | ✅ 38 → **40** 断言（新增 `size.md.role` / `size.sm.role`）                                   |
| 探针计数四源                                           | ✅ 22 探针 / **1070 → 1072** 断言（README/QUALITY/AGENTS/ci + `template-consistency` 守卫绿） |
| `web-ui-density`（4K）                                 | ✅ 新增抽屉 800 / 大海报 192 断言，5 个用例全绿                                               |
| `web-bundle-budget`                                    | ✅ 体积未变（`index` 27.45 KiB gzip / `src` 52.56 KiB gzip，预算内）                          |
| `npm ls vue-i18n`                                      | ✅ 只剩 `@umm/extension`；锁一致性 `up to date`                                               |

## 风险与剩余

1. md 星形 17 → 16px 是可见的 −1px 变化；若产品希望更大，应把 md 映射到 `text-ui-title-lg`（20/24/28/32）
   而不是回退字面量（回退会被 D2 守卫拦下）。
2. SFC 守卫按**类名字面量**匹配：`['text-[' + size + 'px]']` 这类拼接不会被抓（当前仓内零此类写法）。
   同理 `style="font-size:15px"` 内联样式不在范围（Vue 模板里也零此类写法）。
3. `apps/web` 仍有 `@umm/contracts` / `@umm/web-ui` 两个 workspace 依赖用 `*` 版本范围——那是
   monorepo 惯例，不属于死依赖。
