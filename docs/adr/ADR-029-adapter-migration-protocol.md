# ADR-029 适配器迁移协议与共享类型下沉（Phase 7 执行决策）

- 状态：accepted
- 日期：2026-10-09
- 决策者：计划书（用户批准）规定迁移目标；**迁移技法与归属细化为本工作流的执行决策**（本篇即记录）
- 依据：`implementation-plan.md` §7/§11.4（迁移技法有要求、归属未定）；AGENTS「适配器层」节；`risks-and-deferred.md` §8（冻结壳债登记）
- 前置：ADR-028（workspace/边界基线）

## 背景

计划 §7 要求把平台适配器增量迁入 `packages/platform-adapters`，但**迁移技法**（如何做到增量且可回退）与**共享概念归属**（包侧需要 app 内类型时怎么办）未定。六个平台 22 个模块与各平台既有 spec 需要「迁移期间零行为漂移」。

## 决策

### D1 迁移协议 = 逐字搬移 → 冻结薄再导出 → spec 留原路径 → 仓库级收口

- 选择：每批 = ①实现逐字搬移到包（仅 import 改包内相对路径）；②app 侧原路径改为**冻结薄再导出**（`export { … } from '@umm/platform-adapters/…'`，消费面零改动）；③规格留在原路径（同时钉死冻结链）；④全量 battery 收口（unit/e2e 全绿才收）。
- 未采纳：直改所有消费点指向新路径（16+ 处 × 40+ spec 的机械大 diff，回退成本高、评审噪声大）。
- 代价：app 侧留 22 条冻结路径壳（含 `handlers/imdb.ts` 一类混装文件）——登记为技术债（risks §8），去壳属独立整理波次。

### D2 共享类型/概念下沉优先于复制

- 选择：包侧需要 app 概念时**先下沉概念到其归属包**，再迁模块。已下沉四件：`extractImdbIdFromText`（→ domain）、`clampRating10`（→ domain，单实现）、`Domain` 联合（→ `domain/record/record-domain`）、`UrlIdentity`（→ `contracts/url-identity`）。
- 细则：**字面联合不派生**——`Domain` 刻意不写作 `MediaTypeId | 'video'`（'video' 属存储域概念、非媒体类型；两侧未来可分叉）；下沉件在 app 旧路径一律冻结再导出。
- 未采纳：包内复制等形类型（编译期虽能抓漂移，但制造第二事实源）。

### D3 迁移边界判定 = 只迁「平台识别 / ID 提取 / DOM 提取 / 平台归一」纯件

- 选择：编排 / 展示格式化（依赖 content i18n）/ 数据装载（依赖 Store）留 app。经复核撤出候选池：`format-count`、`collect-title-label`、`record-cache-core`。
- 理由：计划 §4.4 的适配器职责清单逐条对照；避免为「搬而搬」制造注入式怪 API（如给展示格式化注入 locale/词典）。

## 影响

- 六平台 + `common/` 共 **22 文件**入包（含跨平台纯件 `status-label-key`）；`arch:check` D2 白名单（platform-adapters→{domain,contracts}）与真树扫描全程为门。
- 计划 §7「各自适配器增量迁移」至此**收口**；剩余开口为 application 层路由（§7 原文，待真实编排需求，见 risks §5）。

## 证据与约束（复核用）

- 批次台账：run25–run42 连续干净收口（`.um.agents/tmp/p52b-run*-ledger.txt`）；每批含 TC=0 + 定向 spec + 六门禁 + LF + 全量 battery。
- 别名链教训（增量八）：冻结层转发名必须按**上一层的转出名**而非原始名（TC 当场拦截）。
- 重访条件：application 层立项（编排外移）时重评冻结壳的去留；或出现第二消费端（web/server）需要某适配器时的按需解冻。
